"""Bước làm giàu nội dung giữa Dàn ý và bài giảng: lọc ý mới, ranh giới lỗi, log lỗi, pin model (ADR 0014)."""
import logging
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from lessonai.llm.gateway import (
    GEMINI_BUILD_FALLBACK_MODEL,
    GEMINI_BUILD_MODEL,
    GEMINI_CALL_TIMEOUT_SEC,
    GEMINI_DEEPEN_FALLBACK_MODEL,
    GEMINI_DEEPEN_MODEL,
    DailyQuotaExhaustedError,
    LLMGateway,
    classify_generation_error,
    describe_llm_error,
    llm_gateway,
)
from lessonai.main import app
from lessonai.schemas.enriched_outline import EnrichedOutline
from lessonai.schemas.workbench_slides import WorkbenchApprovedOutlineItem
from lessonai.services.generation import content_deepen

NEW_SIN = "Đạo hàm của hàm số y = sin x là y' = cos x."
NEW_COS = "Đạo hàm của hàm số y = cos x là y' = -sin x."


def make_items():
    return [
        WorkbenchApprovedOutlineItem(
            item_id="m1", activity="Khởi động", kind="Mở đầu", title="Mở đầu",
            points=["Nhắc lại đạo hàm"], slide_count=1, minutes=5,
        ),
        WorkbenchApprovedOutlineItem(
            item_id="m2", activity="Hình thành kiến thức", kind="Kiến thức trọng tâm", title="Công thức",
            points=["Đạo hàm sin, cos"], slide_count=2, minutes=15,
        ),
    ]


def enriched(**points_by_item):
    return EnrichedOutline.model_validate({"items": [
        {"item_id": item_id, "new_points": points} for item_id, points in points_by_item.items()
    ]})


# ---------------------------------------------------------------- bộ lọc

def test_filter_keeps_original_points_and_appends_new_ones_for_offered_items_only():
    items, dropped = content_deepen.filter_enriched_outline(enriched(m2=[NEW_SIN]), make_items(), ["m2"])

    assert dropped == 0
    assert items[0].points == ["Nhắc lại đạo hàm"]
    assert items[1].points == ["Đạo hàm sin, cos", NEW_SIN]


def test_filter_drops_duplicate_and_extra_points_and_truncates_long_ones():
    long_point = "x" * (content_deepen.MAX_NEW_POINT_CHARS + 50)
    new_points = ["Đạo hàm sin, cos", NEW_SIN, NEW_SIN, NEW_COS, long_point, "Ý thừa"]
    items, dropped = content_deepen.filter_enriched_outline(enriched(m2=new_points), make_items(), ["m2"])

    assert items[1].points == ["Đạo hàm sin, cos", NEW_SIN, NEW_COS, "x" * content_deepen.MAX_NEW_POINT_CHARS]
    assert dropped == 3  # trùng ý gốc, lặp lại, vượt giới hạn


def test_model_cannot_return_blank_points():
    with pytest.raises(ValueError):
        enriched(m2=["   "])


@pytest.mark.parametrize("problem", ["missing", "extra", "duplicate"])
def test_filter_rejects_outline_that_does_not_match_the_items_that_were_offered(problem):
    entries = [{"item_id": "m1", "new_points": []}, {"item_id": "m2", "new_points": []}]
    if problem == "missing":
        entries.pop()
    elif problem == "extra":
        entries.append({"item_id": "m9", "new_points": []})
    else:
        entries.append({"item_id": "m1", "new_points": []})
    with pytest.raises(ValueError, match="không khớp Dàn ý"):
        content_deepen.filter_enriched_outline(
            EnrichedOutline.model_validate({"items": entries}), make_items(), ["m1", "m2"])


def test_model_cannot_supply_urls_or_other_fields():
    with pytest.raises(ValueError):
        EnrichedOutline.model_validate({"items": [{"item_id": "m1", "new_points": [], "source_url": "https://x.example"}]})
    with pytest.raises(ValueError):
        EnrichedOutline.model_validate({"items": [], "sources_used": []})


# ---------------------------------------------------------------- gateway không còn tìm kiếm web

def test_gateway_has_no_web_search_or_grounding_api():
    import lessonai.llm.gateway as gateway_module

    for name in ("research_grounded", "research_sources", "research_sources_best_effort"):
        assert not hasattr(LLMGateway, name)
    for name in ("GroundedResearch", "GroundedClaim", "GroundingQuotaExhaustedError", "format_research_block"):
        assert not hasattr(gateway_module, name)


# ---------------------------------------------------------------- route model

def test_two_step_models_put_hydrogen_on_the_build_step_and_flash_lite_on_deepening():
    # Đo thật 2026-11-29: gemini-4-hydrogen chỉ có 20 lượt/ngày trên free-tier, nên dành cho bước dựng;
    # hai bước dùng hai model khác nhau đúng luật của ADR 0010.
    assert (GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_FALLBACK_MODEL) == ("gemini-3.1-flash-lite", "gemini-4-hydrogen")
    assert (GEMINI_BUILD_MODEL, GEMINI_BUILD_FALLBACK_MODEL) == ("gemini-4-hydrogen", "gemini-3.1-flash-lite")
    assert GEMINI_DEEPEN_MODEL != GEMINI_BUILD_MODEL


@pytest.mark.parametrize("task_type, main, fallback", [
    ("content_deepen", GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_FALLBACK_MODEL),
    ("content_build", GEMINI_BUILD_MODEL, GEMINI_BUILD_FALLBACK_MODEL),
])
def test_two_step_routes_are_gemini_only_main_model_first(monkeypatch, task_type, main, fallback):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    gateway = LLMGateway()

    routes = gateway.get_active_routes(task_type)
    assert [(r.provider_id, r.model_name) for r in routes] == [("google", main), ("google", fallback)]

    gateway._dead_models.add(f"google:{main}")
    assert [r.model_name for r in gateway.get_active_routes(task_type)] == [fallback]
    gateway._dead_models.add(f"google:{fallback}")
    assert gateway.get_active_routes(task_type) == []


class FakeGoogleModels:
    """Trả lần lượt từng kết quả theo model: Exception thì ném, còn lại thì là văn bản JSON."""

    def __init__(self, outcomes):
        self.outcomes = {model: list(queue) for model, queue in outcomes.items()}
        self.calls = []
        self.timeouts = []

    def generate_content(self, *, model, config, **_kwargs):
        self.calls.append(model)
        self.timeouts.append(config.http_options.timeout)
        outcome = self.outcomes[model].pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return SimpleNamespace(text=outcome, usage_metadata=None)


def deepen_gateway(monkeypatch, outcomes):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GROQ_API_KEY", "")
    gateway = LLMGateway()
    models = FakeGoogleModels(outcomes)
    gateway.google_client = SimpleNamespace(models=models)
    sleeps = []
    monkeypatch.setattr("lessonai.llm.gateway.time.sleep", sleeps.append)
    return gateway, models, sleeps


UNAVAILABLE = RuntimeError("503 UNAVAILABLE. This model is currently experiencing high demand.")
GOOD = '{"items": [{"item_id": "m2", "new_points": []}]}'


def call_deepen(gateway):
    return gateway.generate_structured(
        prompt="p", system_prompt="s", response_schema=EnrichedOutline, task_type="content_deepen", model_provider="google")


def test_a_transient_503_is_retried_on_the_same_model_after_a_backoff(monkeypatch):
    gateway, models, sleeps = deepen_gateway(monkeypatch, {GEMINI_DEEPEN_MODEL: [UNAVAILABLE, GOOD]})

    assert call_deepen(gateway).items[0].item_id == "m2"
    assert models.calls == [GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_MODEL]
    assert sleeps == [4.0]


def test_gemini_calls_get_enough_time_for_a_slow_thinking_answer(monkeypatch):
    gateway, models, _ = deepen_gateway(monkeypatch, {GEMINI_DEEPEN_MODEL: [GOOD]})
    call_deepen(gateway)
    # Đo thật 2026-11-29: gemini-4-hydrogen có lượt thành công sau ~37 giây, giới hạn 20 giây cũ tự hủy lượt đó.
    assert GEMINI_CALL_TIMEOUT_SEC >= 40
    assert 40_000 <= models.timeouts[0] <= GEMINI_CALL_TIMEOUT_SEC * 1000


def test_a_model_that_stays_unavailable_falls_back_to_the_other_gemini_model(monkeypatch):
    gateway, models, _ = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [UNAVAILABLE, UNAVAILABLE], GEMINI_DEEPEN_FALLBACK_MODEL: [GOOD]})

    assert call_deepen(gateway).items[0].item_id == "m2"
    assert models.calls == [GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_FALLBACK_MODEL]


def test_all_gemini_models_unavailable_still_raises_the_real_error(monkeypatch):
    gateway, models, _ = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [UNAVAILABLE, UNAVAILABLE], GEMINI_DEEPEN_FALLBACK_MODEL: [UNAVAILABLE, UNAVAILABLE]})

    with pytest.raises(RuntimeError, match="503 UNAVAILABLE"):
        call_deepen(gateway)
    assert len(models.calls) == 4


DAILY_QUOTA = RuntimeError(
    "429 RESOURCE_EXHAUSTED. {'error': {'code': 429, 'message': 'Quota exceeded for metric: "
    "generate_content_free_tier_requests, limit: 20', 'status': 'RESOURCE_EXHAUSTED', 'details': ["
    "{'quotaId': 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', 'quotaValue': '20'}, "
    "{'@type': 'type.googleapis.com/google.rpc.RetryInfo', 'retryDelay': '9336s'}]}}"
)
PER_MINUTE = RuntimeError(
    "429 RESOURCE_EXHAUSTED. {'details': [{'quotaId': 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier'}, "
    "{'retryDelay': '12s'}]}"
)


def test_daily_quota_skips_the_backoff_and_goes_straight_to_the_fallback(monkeypatch):
    gateway, models, sleeps = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [DAILY_QUOTA], GEMINI_DEEPEN_FALLBACK_MODEL: [GOOD, GOOD]})

    assert call_deepen(gateway).items[0].item_id == "m2"
    assert models.calls == [GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_FALLBACK_MODEL]
    assert sleeps == []

    # Lượt sau không gọi lại model đã hết hạn mức ngày.
    call_deepen(gateway)
    assert models.calls == [GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_FALLBACK_MODEL, GEMINI_DEEPEN_FALLBACK_MODEL]


def test_a_per_minute_rate_limit_is_still_retried_after_a_backoff(monkeypatch):
    gateway, models, sleeps = deepen_gateway(monkeypatch, {GEMINI_DEEPEN_MODEL: [PER_MINUTE, GOOD]})

    call_deepen(gateway)
    assert models.calls == [GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_MODEL]
    assert sleeps == [4.0]


# ---------------------------------------------------------------- thời gian cho model dự phòng

# Đo thật 2027-01-02 (Langfuse): ở chế độ Tự động, gemini-4-hydrogen trả 504 DEADLINE_EXCEEDED sau đúng 45 giây,
# lượt thử lại hết giờ đọc sau 41 giây, thế là hết 90 giây trước khi flash-lite được gọi, dù flash-lite dựng
# xong trong 3,5–4,6 giây. Cả 8 lượt hydrogen hôm đó đều lỗi.
DEADLINE_EXCEEDED = RuntimeError(
    "504 DEADLINE_EXCEEDED. {'error': {'code': 504, 'message': 'Deadline expired before operation could complete.', "
    "'status': 'DEADLINE_EXCEEDED'}}"
)
WHOLE_CALL = None  # lượt chạy hết đúng số giây gateway cho phép


class ClockedGoogleModels(FakeGoogleModels):
    """Như FakeGoogleModels, nhưng mỗi lượt là (số giây, kết quả) và tiêu đúng số giây đó trên đồng hồ giả."""

    def __init__(self, outcomes, clock):
        super().__init__({model: [outcome for _, outcome in queue] for model, queue in outcomes.items()})
        self.seconds = {model: [seconds for seconds, _ in queue] for model, queue in outcomes.items()}
        self.clock = clock

    def generate_content(self, *, model, config, **kwargs):
        seconds = self.seconds[model].pop(0)
        self.clock[0] += config.http_options.timeout / 1000 if seconds is WHOLE_CALL else seconds
        return super().generate_content(model=model, config=config, **kwargs)


def clocked_gateway(monkeypatch, outcomes):
    gateway, _, sleeps = deepen_gateway(monkeypatch, {})
    clock = [1000.0]
    models = ClockedGoogleModels(outcomes, clock)
    gateway.google_client = SimpleNamespace(models=models)

    def sleep(seconds):
        sleeps.append(seconds)
        clock[0] += seconds

    monkeypatch.setattr("lessonai.llm.gateway.time.monotonic", lambda: clock[0])
    monkeypatch.setattr("lessonai.llm.gateway.time.sleep", sleep)
    return gateway, models, sleeps


def call_build_automatic(gateway, route_used=None):
    # Chế độ Tự động: đúng tham số build_call_options(None, None, ...) trả về.
    return gateway.generate_structured(
        prompt="p", system_prompt="s", response_schema=EnrichedOutline, route_used=route_used,
        **content_deepen.build_call_options(None, None, task_type="lesson_plan"))


def test_a_main_model_that_runs_out_of_time_leaves_the_fallback_time_to_answer(monkeypatch):
    gateway, models, sleeps = clocked_gateway(monkeypatch, {
        GEMINI_BUILD_MODEL: [(WHOLE_CALL, DEADLINE_EXCEEDED), (WHOLE_CALL, DEADLINE_EXCEEDED)],
        GEMINI_BUILD_FALLBACK_MODEL: [(4.6, GOOD)],
    })
    route_used = []

    assert call_build_automatic(gateway, route_used).items[0].item_id == "m2"
    assert route_used == [{"provider": "google", "model": GEMINI_BUILD_FALLBACK_MODEL, "fallback": True}]
    # Thử lại hydrogen chỉ còn 41 giây cho một lượt vừa hết 45 giây: bỏ, đỡ tốn một trong 20 lượt/ngày của nó.
    assert models.calls == [GEMINI_BUILD_MODEL, GEMINI_BUILD_FALLBACK_MODEL]
    assert sleeps == []
    assert models.timeouts == [GEMINI_CALL_TIMEOUT_SEC * 1000, GEMINI_CALL_TIMEOUT_SEC * 1000]


def test_a_fast_503_is_still_retried_and_the_fallback_keeps_its_time(monkeypatch):
    gateway, models, sleeps = clocked_gateway(monkeypatch, {
        GEMINI_BUILD_MODEL: [(7.7, UNAVAILABLE), (WHOLE_CALL, DEADLINE_EXCEEDED)],
        GEMINI_BUILD_FALLBACK_MODEL: [(4.6, GOOD)],
    })

    assert call_build_automatic(gateway).items[0].item_id == "m2"
    assert models.calls == [GEMINI_BUILD_MODEL, GEMINI_BUILD_MODEL, GEMINI_BUILD_FALLBACK_MODEL]
    assert sleeps == [4.0]
    assert models.timeouts[:2] == [GEMINI_CALL_TIMEOUT_SEC * 1000] * 2
    assert models.timeouts[2] >= 30_000  # 90 - 7,7 - 4 - 45 = 33,3 giây


def test_a_retry_of_the_main_model_is_never_cut_short(monkeypatch):
    # Lượt hydrogen thành công có thể mất ~37 giây (ADR 0014): thử lại với ít giờ hơn thì tự hủy đúng lượt đó.
    # 503 sau 20 giây: một lượt thử lại trọn 45 giây sẽ ăn vào phần giờ của model dự phòng, nên chuyển luôn.
    gateway, models, sleeps = clocked_gateway(monkeypatch, {
        GEMINI_BUILD_MODEL: [(20, UNAVAILABLE), (WHOLE_CALL, DEADLINE_EXCEEDED)],
        GEMINI_BUILD_FALLBACK_MODEL: [(4.6, GOOD)],
    })

    assert call_build_automatic(gateway).items[0].item_id == "m2"
    assert models.calls == [GEMINI_BUILD_MODEL, GEMINI_BUILD_FALLBACK_MODEL]
    assert sleeps == []
    assert models.timeouts == [GEMINI_CALL_TIMEOUT_SEC * 1000, GEMINI_CALL_TIMEOUT_SEC * 1000]


def test_an_exhausted_model_comes_back_when_its_quota_reopens(monkeypatch):
    gateway, models, _ = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [DAILY_QUOTA, GOOD], GEMINI_DEEPEN_FALLBACK_MODEL: [GOOD]})
    clock = [1000.0]
    monkeypatch.setattr("lessonai.llm.gateway.time.monotonic", lambda: clock[0])

    call_deepen(gateway)
    clock[0] += 9336 + 1
    call_deepen(gateway)
    assert models.calls == [GEMINI_DEEPEN_MODEL, GEMINI_DEEPEN_FALLBACK_MODEL, GEMINI_DEEPEN_MODEL]


def test_when_every_model_is_out_of_daily_quota_the_next_call_fails_fast_with_a_quota_error(monkeypatch):
    gateway, models, _ = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [DAILY_QUOTA], GEMINI_DEEPEN_FALLBACK_MODEL: [DAILY_QUOTA]})

    with pytest.raises(DailyQuotaExhaustedError, match="429"):
        call_deepen(gateway)
    with pytest.raises(DailyQuotaExhaustedError) as caught:
        call_deepen(gateway)
    assert len(models.calls) == 2
    assert 9000 < caught.value.retry_after_sec <= 9336


def test_one_exhausted_model_and_one_overloaded_model_is_not_reported_as_a_quota_problem(monkeypatch):
    gateway, _, _ = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [UNAVAILABLE, UNAVAILABLE], GEMINI_DEEPEN_FALLBACK_MODEL: [DAILY_QUOTA]})

    with pytest.raises(RuntimeError) as caught:
        call_deepen(gateway)
    assert not isinstance(caught.value, DailyQuotaExhaustedError)
    assert classify_generation_error(caught.value, "Bộ slide")["code"] == "generation_unavailable"


def test_a_teacher_chosen_model_out_of_daily_quota_is_not_silently_swapped(monkeypatch):
    gateway, models, _ = deepen_gateway(monkeypatch, {GEMINI_BUILD_MODEL: [DAILY_QUOTA]})

    def build():
        return gateway.generate_structured(
            prompt="p", system_prompt="s", response_schema=EnrichedOutline, task_type="slide",
            model_provider="google", model_id=GEMINI_BUILD_MODEL, single_attempt=True)

    with pytest.raises(DailyQuotaExhaustedError):
        build()
    with pytest.raises(DailyQuotaExhaustedError):
        build()
    assert models.calls == [GEMINI_BUILD_MODEL]


def test_daily_quota_errors_tell_the_teacher_when_the_quota_reopens(caplog):
    error = DailyQuotaExhaustedError("Mọi model đều đã hết hạn mức ngày. Lỗi cuối cùng: 429 ... 9336s", 600.0)
    error.__cause__ = DAILY_QUOTA
    detail = classify_generation_error(error, "Bộ slide")
    assert detail["code"] == "generation_quota_exhausted"
    assert "hết hạn mức AI miễn phí trong ngày" in detail["message"]
    assert "mở lại vào khoảng" in detail["message"]
    assert "9336" not in detail["message"]

    assert classify_generation_error(PER_MINUTE, "Bộ slide")["code"] == "generation_unavailable"
    assert classify_generation_error(UNAVAILABLE, "Bộ slide")["code"] == "generation_unavailable"


def test_a_successful_fallback_is_logged_with_the_failed_route(monkeypatch, caplog):
    gateway, _, _ = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [DAILY_QUOTA], GEMINI_DEEPEN_FALLBACK_MODEL: [GOOD]})

    with caplog.at_level(logging.WARNING, logger="lessonai.llm"):
        call_deepen(gateway)
    assert any(
        f"tuyến dự phòng google:{GEMINI_DEEPEN_FALLBACK_MODEL} vì google:{GEMINI_DEEPEN_MODEL} lỗi" in r.getMessage()
        for r in caplog.records
    )


def google_server_error(code, status):
    from google.genai import errors

    return errors.ServerError(code, {"error": {"code": code, "message": "high demand", "status": status}})


def test_describe_llm_error_names_the_http_code_of_each_sdk():
    import httpx
    import openai
    from google.genai import errors

    assert describe_llm_error(google_server_error(503, "UNAVAILABLE")) == "ServerError 503 UNAVAILABLE"
    assert describe_llm_error(google_server_error(504, "DEADLINE_EXCEEDED")) == "ServerError 504 DEADLINE_EXCEEDED"
    daily = errors.ClientError(429, {"error": {
        "code": 429, "status": "RESOURCE_EXHAUSTED", "message": "Quota exceeded",
        "details": [{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}, {"retryDelay": "9336s"}]}})
    assert describe_llm_error(daily) == "ClientError 429 RESOURCE_EXHAUSTED (hết hạn mức ngày)"
    groq_limit = openai.RateLimitError(
        "rate limited", response=httpx.Response(429, request=httpx.Request("POST", "https://api.groq.com")), body=None)
    assert describe_llm_error(groq_limit) == "RateLimitError 429"
    assert describe_llm_error(TimeoutError("hết giờ")) == "TimeoutError"


def test_a_fallback_log_names_the_http_code_that_failed_the_main_model(monkeypatch, caplog):
    overloaded = google_server_error(503, "UNAVAILABLE")
    gateway, _, _ = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [overloaded, overloaded], GEMINI_DEEPEN_FALLBACK_MODEL: [GOOD]})

    with caplog.at_level(logging.WARNING, logger="lessonai.llm"):
        call_deepen(gateway)
    assert any(
        f"vì google:{GEMINI_DEEPEN_MODEL} lỗi (ServerError 503 UNAVAILABLE)" in r.getMessage()
        for r in caplog.records
    )


def test_route_used_reports_the_model_that_answered_and_whether_it_was_a_fallback(monkeypatch):
    gateway, _, _ = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [GOOD], GEMINI_DEEPEN_FALLBACK_MODEL: [GOOD]})
    first, second = [], []

    gateway.generate_structured(
        prompt="p", system_prompt="s", response_schema=EnrichedOutline, task_type="content_deepen", route_used=first)
    gateway._dead_models.add(f"google:{GEMINI_DEEPEN_MODEL}")
    gateway.generate_structured(
        prompt="p", system_prompt="s", response_schema=EnrichedOutline, task_type="content_deepen", route_used=second)

    assert first == [{"provider": "google", "model": GEMINI_DEEPEN_MODEL, "fallback": False}]
    # Model chính bị loại trước khi gọi: tuyến dự phòng đứng đầu danh sách nên không tính là "fallback".
    assert second == [{"provider": "google", "model": GEMINI_DEEPEN_FALLBACK_MODEL, "fallback": False}]


def test_route_used_marks_a_fallback_after_the_main_model_failed(monkeypatch):
    gateway, _, _ = deepen_gateway(monkeypatch, {
        GEMINI_DEEPEN_MODEL: [DAILY_QUOTA], GEMINI_DEEPEN_FALLBACK_MODEL: [GOOD]})
    used = []
    gateway.generate_structured(
        prompt="p", system_prompt="s", response_schema=EnrichedOutline, task_type="content_deepen", route_used=used)
    assert used == [{"provider": "google", "model": GEMINI_DEEPEN_FALLBACK_MODEL, "fallback": True}]


def test_content_deepen_route_is_empty_without_a_gemini_key(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    assert LLMGateway().get_active_routes("content_deepen") == []


def test_build_defaults_to_the_build_route_and_pins_a_teacher_chosen_model():
    assert content_deepen.build_call_options(None, None, task_type="slide") == {
        "task_type": "content_build", "model_provider": "google"}
    assert content_deepen.build_call_options("groq", None, task_type="slide") == {
        "task_type": "slide", "model_provider": "groq", "model_id": None, "single_attempt": True}
    assert content_deepen.build_call_options(None, "openai/gpt-oss-120b", task_type="lesson_plan") == {
        "task_type": "lesson_plan", "model_provider": None, "model_id": "openai/gpt-oss-120b", "single_attempt": True}


# ---------------------------------------------------------------- deepen_outline

@pytest.fixture
def fake_llm(monkeypatch):
    calls = []
    state = {"response": None}

    def generate(**kwargs):
        calls.append(kwargs)
        if isinstance(state["response"], Exception):
            raise state["response"]
        return state["response"]

    monkeypatch.setattr(content_deepen.llm_gateway, "generate_structured", generate)
    return calls, state


def run_deepen(items=None):
    return content_deepen.deepen_outline(title="Đạo hàm", sgk="Toán 12", items=items or make_items())


def test_deepen_outline_sends_only_core_knowledge_items_and_pins_the_deepen_model(fake_llm):
    calls, state = fake_llm
    state["response"] = enriched(m2=[NEW_SIN, NEW_COS])
    result = run_deepen()

    assert len(calls) == 1
    sent = calls[0]
    assert (sent["task_type"], sent["model_provider"]) == ("content_deepen", "google")
    assert "single_attempt" not in sent
    assert '"item_id": "m2"' in sent["prompt"] and '"item_id": "m1"' not in sent["prompt"]
    assert result.items[0].points == ["Nhắc lại đạo hàm"]
    assert result.items[1].points == ["Đạo hàm sin, cos", NEW_SIN, NEW_COS]


def test_deepen_outline_skips_the_call_when_there_is_no_core_knowledge_item(fake_llm):
    calls, _ = fake_llm
    only_opening = [make_items()[0]]
    result = run_deepen(only_opening)

    assert calls == []
    assert [item.points for item in result.items] == [["Nhắc lại đạo hàm"]]


def test_deepen_outline_stops_and_logs_the_real_error_when_the_call_fails(fake_llm, caplog):
    _, state = fake_llm
    state["response"] = TimeoutError("quá 45 giây")
    with caplog.at_level(logging.ERROR, logger="lessonai.content_deepen"):
        with pytest.raises(TimeoutError, match="quá 45 giây"):
            run_deepen()

    record = next(r for r in caplog.records if "làm giàu nội dung thất bại" in r.getMessage())
    assert record.exc_info[0] is TimeoutError


def test_deepen_outline_rejects_output_for_items_that_were_not_sent(fake_llm):
    _, state = fake_llm
    state["response"] = enriched(m1=[NEW_SIN])
    with pytest.raises(ValueError, match="không khớp Dàn ý"):
        run_deepen()


# ---------------------------------------------------------------- qua route

PAYLOAD = {
    "title": "Đạo hàm", "sgk": "Toán 12", "level": "standard",
    "outline": {"items": [
        {"item_id": "m1", "activity": "Hình thành kiến thức", "kind": "Kiến thức trọng tâm", "title": "Công thức đạo hàm",
         "points": ["Nhắc lại đạo hàm"], "slide_count": 1, "minutes": 5},
    ]},
}


def test_route_stops_with_a_classified_error_and_logs_the_real_exception(monkeypatch, caplog):
    built = []

    def generate(**kwargs):
        if kwargs["task_type"] == "content_deepen":
            raise ConnectionError("mạng đứt")
        built.append(kwargs)

    monkeypatch.setattr(llm_gateway, "generate_structured", generate)

    with caplog.at_level(logging.ERROR):
        response = TestClient(app).post("/api/v1/workbench/slides", json=PAYLOAD)

    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "generation_unavailable"
    assert not any(key in response.json() for key in ["slides", "plan", "outline"])
    assert built == []
    assert any("Sinh Bộ slide thất bại: ConnectionError: mạng đứt" in r.getMessage() for r in caplog.records)
    assert "mạng đứt" not in response.text


def test_slides_default_to_the_build_model_and_receive_the_new_points(monkeypatch):
    seen = {}

    def generate(**kwargs):
        if kwargs["task_type"] == "content_deepen":
            return enriched(m1=[NEW_SIN])
        seen.update(kwargs)
        return {"slides": [{"item_id": "m1", "layout": "Kiến thức trọng tâm", "title": "Đạo hàm", "items": ["Nhắc lại đạo hàm"]}]}

    monkeypatch.setattr(llm_gateway, "generate_structured", generate)
    response = TestClient(app).post("/api/v1/workbench/slides", json=PAYLOAD)

    assert response.status_code == 200, response.text
    assert (seen["task_type"], seen["model_provider"]) == ("content_build", "google")
    assert "single_attempt" not in seen and "model_id" not in seen
    assert NEW_SIN in seen["prompt"]
    assert "web_sources" not in response.json()


DECK = {"slides": [{"item_id": "m1", "layout": "Kiến thức trọng tâm", "title": "Đạo hàm", "items": ["Nhắc lại đạo hàm"]}]}


@pytest.mark.parametrize("url, body", [
    ("/api/v1/workbench/slides", {}),
    ("/api/v1/workbench/slides/item", {"item_id": "m1"}),
])
def test_slides_response_says_which_model_built_the_deck(monkeypatch, url, body):
    def generate(**kwargs):
        if kwargs["task_type"] == "content_deepen":
            return enriched(m1=[])
        kwargs["route_used"].append({"provider": "google", "model": GEMINI_BUILD_FALLBACK_MODEL, "fallback": True})
        return DECK

    monkeypatch.setattr(llm_gateway, "generate_structured", generate)
    response = TestClient(app).post(url, json={**PAYLOAD, **body})

    assert response.status_code == 200, response.text
    assert response.json()["built_with"] == {"provider": "google", "model": GEMINI_BUILD_FALLBACK_MODEL, "fallback": True}


def test_slides_response_has_no_model_when_the_gateway_did_not_report_one(monkeypatch):
    monkeypatch.setattr(llm_gateway, "generate_structured",
                        lambda **kwargs: enriched(m1=[]) if kwargs["task_type"] == "content_deepen" else DECK)
    response = TestClient(app).post("/api/v1/workbench/slides", json=PAYLOAD)

    assert response.status_code == 200, response.text
    assert response.json()["built_with"] is None
