"""Bước làm giàu nội dung giữa Dàn ý và bài giảng: lọc nguồn, ranh giới lỗi, log lỗi, pin model (ADR 0014)."""
import logging
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from lessonai.llm.gateway import (
    GEMINI_BUILD_MODEL,
    GEMINI_DEEPEN_MODEL,
    GroundedClaim,
    GroundedResearch,
    LLMGateway,
    classify_generation_error,
    llm_gateway,
)
from lessonai.main import app
from lessonai.schemas.enriched_outline import EnrichedOutline
from lessonai.schemas.workbench_slides import WorkbenchApprovedOutlineItem
from lessonai.services.generation import content_deepen

# conftest.py thay hàm tìm nguồn của llm_gateway bằng bản offline cho mọi test; hàm cấp class vẫn là bản thật.
REAL_RESEARCH_SOURCES = LLMGateway.research_sources
REAL_RESEARCH_GROUNDED = LLMGateway.research_grounded

URL_A = "https://sgk.example/dao-ham"
URL_B = "https://sgk.example/tich-phan"
CLAIM_SIN = GroundedClaim("Đạo hàm của sin x là cos x.", ((URL_A, "SGK Giải tích 12 - Đạo hàm"),))
CLAIM_VIETE = GroundedClaim("Định lý Viète: x1 + x2 = -b/a.", ((URL_B, "SGK Đại số 10 - Viète"),))
CLAIMS = {"m2": [CLAIM_SIN, CLAIM_VIETE]}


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


def enriched(**ids_by_item):
    return EnrichedOutline.model_validate({"items": [
        {"item_id": item_id, "claim_ids": ids} for item_id, ids in ids_by_item.items()
    ]})


# ---------------------------------------------------------------- bộ lọc theo tuyên bố có nguồn

def test_filter_keeps_original_points_and_appends_chosen_claims_verbatim_with_their_source():
    items, sources, dropped = content_deepen.filter_enriched_outline(enriched(m2=[1]), make_items(), CLAIMS)

    assert dropped == 0
    assert items[0].points == ["Nhắc lại đạo hàm"]
    assert items[1].points == ["Đạo hàm sin, cos", f"{CLAIM_SIN.text} (nguồn: {URL_A})"]
    assert [(s.url, s.title) for s in sources] == [(URL_A, "SGK Giải tích 12 - Đạo hàm")]


def test_filter_never_pairs_a_claim_with_another_claims_source():
    items, sources, _ = content_deepen.filter_enriched_outline(enriched(m2=[2]), make_items(), CLAIMS)

    assert items[1].points[-1] == f"{CLAIM_VIETE.text} (nguồn: {URL_B})"
    assert [s.url for s in sources] == [URL_B]


def test_filter_drops_unknown_claim_ids_duplicates_of_original_points_and_extras():
    dup = GroundedClaim("Đạo hàm sin, cos", ((URL_A, "SGK"),))
    claims = {"m2": [CLAIM_SIN, dup, *[GroundedClaim(f"Tuyên bố {n}", ((URL_A, "SGK"),)) for n in range(5)]]}
    # 99 và 0 không tồn tại, 2 trùng ý gốc, 1 lặp lại, còn lại vượt giới hạn
    items, _, dropped = content_deepen.filter_enriched_outline(
        enriched(m2=[99, 0, 2, 1, 1, 3, 4, 5, 6]), make_items(), claims)

    assert len(items[1].points) == 1 + content_deepen.MAX_NEW_POINTS_PER_ITEM
    assert dropped == 2 + 1 + 2


@pytest.mark.parametrize("problem", ["missing", "extra", "duplicate"])
def test_filter_rejects_outline_that_does_not_match_the_items_that_were_offered(problem):
    claims = {"m1": [CLAIM_SIN], "m2": [CLAIM_VIETE]}
    ids = {"m1": [1], "m2": [1]}
    entries = [{"item_id": k, "claim_ids": v} for k, v in ids.items()]
    if problem == "missing":
        entries.pop()
    elif problem == "extra":
        entries.append({"item_id": "m9", "claim_ids": []})
    else:
        entries.append({"item_id": "m1", "claim_ids": []})
    with pytest.raises(ValueError, match="không khớp Dàn ý"):
        content_deepen.filter_enriched_outline(
            EnrichedOutline.model_validate({"items": entries}), make_items(), claims)


def test_model_cannot_supply_text_or_urls():
    with pytest.raises(ValueError):
        EnrichedOutline.model_validate({"items": [{"item_id": "m1", "claim_ids": [1], "source_url": URL_A}]})
    with pytest.raises(ValueError):
        EnrichedOutline.model_validate({"items": [], "sources_used": []})


# ---------------------------------------------------------------- grounding_supports

def grounded_response(*, text, chunks, supports):
    return SimpleNamespace(
        text=text, usage_metadata=None,
        candidates=[SimpleNamespace(grounding_metadata=SimpleNamespace(
            grounding_chunks=[SimpleNamespace(web=SimpleNamespace(uri=u, title=t)) for u, t in chunks],
            grounding_supports=supports,
        ))],
    )


def support(text, indices, start=0, end=0):
    return SimpleNamespace(segment=SimpleNamespace(text=text, start_index=start, end_index=end),
                           grounding_chunk_indices=indices, confidence_scores=[0.9] * len(indices))


def test_research_grounded_pairs_each_supported_segment_with_the_sources_that_back_it(monkeypatch):
    response = grounded_response(
        text="A. B. C.",
        chunks=[(URL_A, "Trang A"), (URL_B, "Trang B")],
        supports=[support("A.", [0]), support("B.", [1, 0]), support("A.", [1]), support("Không nguồn", [])],
    )
    result = REAL_RESEARCH_GROUNDED(gateway_with(monkeypatch, FakeGoogleClient(response=response)), "q")

    assert [c.text for c in result.claims] == ["A.", "B."]
    assert result.claims[0].sources == ((URL_A, "Trang A"),)
    assert result.claims[1].sources == ((URL_B, "Trang B"), (URL_A, "Trang A"))
    assert [s["url"] for s in result.sources] == [URL_A, URL_B]


def test_research_grounded_reads_the_segment_by_byte_offsets_when_text_is_missing(monkeypatch):
    text = "Đạo hàm. Tích phân."
    start = len("Đạo hàm. ".encode("utf-8"))
    response = grounded_response(text=text, chunks=[(URL_A, "Trang A")],
                                 supports=[support(None, [0], start, len(text.encode("utf-8")))])
    result = REAL_RESEARCH_GROUNDED(gateway_with(monkeypatch, FakeGoogleClient(response=response)), "q")

    assert [c.text for c in result.claims] == ["Tích phân."]


def test_research_grounded_ignores_out_of_range_chunk_indices(monkeypatch):
    response = grounded_response(text="A.", chunks=[(URL_A, "Trang A")], supports=[support("A.", [5, -1])])
    assert REAL_RESEARCH_GROUNDED(gateway_with(monkeypatch, FakeGoogleClient(response=response)), "q").claims == []


# ---------------------------------------------------------------- research_sources: lỗi thật khác không tìm thấy

class FakeGoogleClient:
    def __init__(self, *, response=None, error=None):
        outer = self

        class Models:
            def generate_content(self, **_kwargs):
                if error:
                    raise error
                return response

        self.models = Models()
        self.outer = outer


def gateway_with(monkeypatch, client):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    gateway = LLMGateway()
    gateway.google_client = client
    return gateway


def test_research_sources_raises_when_gemini_is_not_configured(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    with pytest.raises(RuntimeError) as caught:
        REAL_RESEARCH_SOURCES(LLMGateway(), "đạo hàm")
    assert classify_generation_error(caught.value, "Bộ slide")["code"] == "llm_configuration_error"


def test_research_sources_raises_real_api_errors_instead_of_swallowing(monkeypatch):
    gateway = gateway_with(monkeypatch, FakeGoogleClient(error=ConnectionError("mạng đứt")))
    with pytest.raises(ConnectionError, match="mạng đứt"):
        REAL_RESEARCH_SOURCES(gateway, "đạo hàm")


def test_research_sources_returns_empty_when_search_finds_nothing(monkeypatch):
    empty = SimpleNamespace(text="", candidates=[], usage_metadata=None)
    gateway = gateway_with(monkeypatch, FakeGoogleClient(response=empty))
    assert REAL_RESEARCH_SOURCES(gateway, "đạo hàm") == ("", [])


def test_research_sources_returns_grounded_text_and_urls(monkeypatch):
    chunk = SimpleNamespace(web=SimpleNamespace(uri=URL_A, title="SGK"))
    grounded = SimpleNamespace(
        text="(sin x)' = cos x",
        candidates=[SimpleNamespace(grounding_metadata=SimpleNamespace(grounding_chunks=[chunk]))],
        usage_metadata=None,
    )
    gateway = gateway_with(monkeypatch, FakeGoogleClient(response=grounded))
    assert REAL_RESEARCH_SOURCES(gateway, "đạo hàm") == ("(sin x)' = cos x", [{"url": URL_A, "title": "SGK"}])


def test_best_effort_wrapper_keeps_the_old_swallow_behaviour(monkeypatch):
    gateway = gateway_with(monkeypatch, FakeGoogleClient(error=ConnectionError("mạng đứt")))
    assert gateway.research_sources_best_effort("đạo hàm") == ("", [])


# ---------------------------------------------------------------- route model

def test_content_deepen_route_is_only_the_deepen_gemini_model(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    gateway = LLMGateway()

    routes = gateway.get_active_routes("content_deepen")
    assert [(r.provider_id, r.model_name) for r in routes] == [("google", GEMINI_DEEPEN_MODEL)]
    # Ngoại lệ chấp nhận của ADR 0010 (quyết định 2026-11-28): chỉ 2 model Gemini đã pin, và
    # gemini-3.8-flash không ổn định trên free-tier, nên deepen và build tạm dùng chung model.
    assert GEMINI_DEEPEN_MODEL == GEMINI_BUILD_MODEL == "gemini-4-hydrogen"

    gateway._dead_models.add(f"google:{GEMINI_DEEPEN_MODEL}")
    assert gateway.get_active_routes("content_deepen") == []


def test_content_deepen_route_is_empty_without_a_gemini_key(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    assert LLMGateway().get_active_routes("content_deepen") == []


def test_final_build_model_defaults_to_build_model_and_respects_teacher_settings():
    assert content_deepen.final_build_model(None, None) == ("google", GEMINI_BUILD_MODEL)
    assert content_deepen.final_build_model("groq", None) == ("groq", None)
    assert content_deepen.final_build_model(None, "openai/gpt-oss-120b") == (None, "openai/gpt-oss-120b")


# ---------------------------------------------------------------- deepen_outline

def grounded(*claims):
    return GroundedResearch(text="văn bản", sources=[], claims=list(claims))


@pytest.fixture
def fake_llm(monkeypatch):
    calls = {"structured": [], "queries": []}
    state = {"research": {"m2": grounded(CLAIM_SIN, CLAIM_VIETE)}, "response": None}

    def research(query, *, role_name=None):
        calls["queries"].append(query)
        outcome = next((v for k, v in state["research"].items() if f"«{k}»" in query), None) \
            if isinstance(state["research"], dict) else state["research"]
        if isinstance(state["research"], Exception):
            raise state["research"]
        return outcome if outcome is not None else grounded()

    def generate(**kwargs):
        calls["structured"].append(kwargs)
        if isinstance(state["response"], Exception):
            raise state["response"]
        return state["response"]

    monkeypatch.setattr(content_deepen.llm_gateway, "research_grounded", research)
    monkeypatch.setattr(content_deepen.llm_gateway, "generate_structured", generate)
    return calls, state


def run_deepen(items=None):
    return content_deepen.deepen_outline(title="Đạo hàm", sgk="Toán 12", items=items or make_items())


def test_deepen_outline_searches_each_item_separately_and_skips_opening_and_summary(fake_llm):
    calls, state = fake_llm
    items = make_items()
    items[1] = items[1].model_copy(update={"title": "Công thức «m2»"})
    items.append(items[0].model_copy(update={"item_id": "m3", "kind": "Tổng kết", "title": "Tổng kết"}))
    state["research"] = {"m2": grounded(CLAIM_SIN)}
    state["response"] = enriched(m2=[1])
    result = run_deepen(items)

    assert len(calls["queries"]) == 1
    assert "Công thức" in calls["queries"][0] and "Tổng kết" not in calls["queries"][0]
    assert result.items[1].points[-1] == f"{CLAIM_SIN.text} (nguồn: {URL_A})"
    assert result.items[2].points == items[2].points


def test_deepen_outline_offers_only_that_items_claims_and_pins_the_deepen_model(fake_llm):
    calls, state = fake_llm
    items = make_items()
    items[1] = items[1].model_copy(update={"title": "Công thức «m2»"})
    state["response"] = enriched(m2=[1, 2])
    result = run_deepen(items)

    sent = calls["structured"][0]
    assert (sent["task_type"], sent["model_provider"], sent["single_attempt"]) == ("content_deepen", "google", True)
    assert '"item_id": "m1"' not in sent["prompt"]          # Mục không có tuyên bố không được gửi đi
    assert CLAIM_SIN.text in sent["prompt"] and CLAIM_VIETE.text in sent["prompt"]
    assert URL_A not in sent["prompt"]                      # model không thấy URL nên không thể tự ghi
    assert [s.url for s in result.web_sources] == [URL_A, URL_B]


def test_deepen_outline_skips_the_selection_call_when_no_claim_has_a_source(fake_llm):
    calls, state = fake_llm
    state["research"] = {}
    result = run_deepen()

    assert calls["structured"] == []
    assert [item.points for item in result.items] == [item.points for item in make_items()]
    assert result.web_sources == []


def test_deepen_outline_stops_and_logs_the_real_error_when_source_search_fails(fake_llm, caplog):
    calls, state = fake_llm
    state["research"] = ConnectionError("Gemini 503 UNAVAILABLE")
    items = make_items()
    items[0] = items[0].model_copy(update={"kind": "Kiến thức trọng tâm", "activity": "Hình thành kiến thức"})
    with caplog.at_level(logging.ERROR, logger="lessonai.content_deepen"):
        with pytest.raises(ConnectionError, match="Gemini 503 UNAVAILABLE"):
            run_deepen(items)

    assert calls["structured"] == []
    record = next(r for r in caplog.records if "Bước 2a" in r.getMessage())
    assert record.exc_info[0] is ConnectionError


def test_deepen_outline_stops_and_logs_the_real_error_when_selection_fails(fake_llm, caplog):
    _, state = fake_llm
    items = make_items()
    items[1] = items[1].model_copy(update={"title": "Công thức «m2»"})
    state["response"] = TimeoutError("quá 45 giây")
    with caplog.at_level(logging.ERROR, logger="lessonai.content_deepen"):
        with pytest.raises(TimeoutError, match="quá 45 giây"):
            run_deepen(items)

    record = next(r for r in caplog.records if "Bước 2b" in r.getMessage())
    assert record.exc_info[0] is TimeoutError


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
    monkeypatch.setattr(llm_gateway, "research_grounded",
                        lambda query, *, role_name=None: (_ for _ in ()).throw(ConnectionError("mạng đứt")))
    monkeypatch.setattr(llm_gateway, "generate_structured", lambda **kw: built.append(kw))

    with caplog.at_level(logging.ERROR):
        response = TestClient(app).post("/api/v1/workbench/slides", json=PAYLOAD)

    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "generation_unavailable"
    assert not any(key in response.json() for key in ["slides", "plan", "outline"])
    assert built == []
    assert any("Sinh Bộ slide thất bại: ConnectionError: mạng đứt" in r.getMessage() for r in caplog.records)
    assert "mạng đứt" not in response.text


def test_slides_default_to_the_build_model_and_credit_only_cited_sources(monkeypatch):
    seen = {}
    monkeypatch.setattr(llm_gateway, "research_grounded",
                        lambda query, *, role_name=None: grounded(CLAIM_SIN))

    def generate(**kwargs):
        if kwargs["task_type"] == "content_deepen":
            return enriched(m1=[1])
        seen.update(kwargs)
        return {"slides": [{"item_id": "m1", "layout": "Kiến thức trọng tâm", "title": "Đạo hàm", "items": ["Nhắc lại đạo hàm"]}]}

    monkeypatch.setattr(llm_gateway, "generate_structured", generate)
    response = TestClient(app).post("/api/v1/workbench/slides", json=PAYLOAD)

    assert response.status_code == 200, response.text
    assert (seen["model_provider"], seen["model_id"]) == ("google", GEMINI_BUILD_MODEL)
    assert f"{CLAIM_SIN.text} (nguồn: {URL_A})" in seen["prompt"]
    assert [s["url"] for s in response.json()["web_sources"]] == [URL_A]
