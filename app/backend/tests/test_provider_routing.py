"""Nối Connection/Assignment vào get_active_routes (P1 slice 6, ADR 0015).

Không có Assignment -> hành vi bảng cứng y như cũ (bảo đảm bởi toàn bộ suite hiện có vẫn xanh,
vì LESSONAI_CONFIG_DIR là thư mục tạm rỗng mỗi lần test). File này chỉ kiểm phần MỚI: khi có
Assignment, get_active_routes dùng đúng connection/model đã lưu, không âm thầm rơi về bảng cứng.
"""
import pytest

from lessonai.core import provider_settings as storage
from lessonai.llm.gateway import LLMGateway


@pytest.fixture()
def isolated_config(tmp_path, monkeypatch):
    monkeypatch.setenv("LESSONAI_CONFIG_DIR", str(tmp_path))
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GROQ_API_KEY", "")


def save(connections, assignments):
    storage.write(0, connections, assignments)


def connection(**overrides):
    base = {"id": "c1", "preset_id": "groq", "label": "", "base_url": None,
            "region": None, "secret_ref": "MY_GROQ_KEY", "allowed_models": ["llama-x"]}
    return {**base, **overrides}


def assignment(**overrides):
    base = {"task": "chat", "primary_connection_id": "c1", "primary_model": "llama-x",
            "fallback_connection_id": None, "fallback_model": None, "enabled": True}
    return {**base, **overrides}


def test_no_assignment_falls_through_to_the_hardcoded_table(isolated_config, monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "legacy-key")
    gateway = LLMGateway()
    routes = gateway.get_active_routes("chat")
    assert [(r.provider_id, r.model_name) for r in routes] == [("groq", "openai/gpt-oss-120b")]


def test_a_disabled_assignment_falls_through_to_the_hardcoded_table(isolated_config, monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "legacy-key")
    monkeypatch.setenv("MY_GROQ_KEY", "configured-key")
    save([connection()], [assignment(enabled=False)])
    gateway = LLMGateway()
    routes = gateway.get_active_routes("chat")
    assert [(r.provider_id, r.model_name) for r in routes] == [("groq", "openai/gpt-oss-120b")]


def test_an_enabled_assignment_is_used_instead_of_the_hardcoded_table(isolated_config, monkeypatch):
    monkeypatch.setenv("MY_GROQ_KEY", "configured-key")
    save([connection()], [assignment()])
    gateway = LLMGateway()
    routes = gateway.get_active_routes("chat")
    assert len(routes) == 1
    assert (routes[0].provider_id, routes[0].model_name, routes[0].api_key) == ("groq", "llama-x", "configured-key")
    assert routes[0].base_url == "https://api.groq.com/openai/v1"


def test_assignment_only_applies_to_the_assignable_tasks(isolated_config, monkeypatch):
    monkeypatch.setenv("MY_GROQ_KEY", "configured-key")
    save([connection()], [assignment(task="chat")])
    gateway = LLMGateway()
    # "lesson_plan" is not assignable: an assignment for "chat" must not leak into it.
    routes = gateway.get_active_routes("lesson_plan")
    assert all(r.provider_id != "groq" or r.model_name != "llama-x" for r in routes)


def test_assignment_with_the_secret_env_var_unset_resolves_to_no_routes_not_a_fallback(isolated_config, monkeypatch):
    monkeypatch.delenv("MY_GROQ_KEY", raising=False)
    monkeypatch.setenv("GROQ_API_KEY", "legacy-key")  # must NOT be used as a silent fallback
    save([connection()], [assignment()])
    gateway = LLMGateway()
    assert gateway.get_active_routes("chat") == []


def test_assignment_pointing_at_a_preset_with_no_dispatch_yet_is_skipped_not_a_hang(isolated_config, monkeypatch):
    monkeypatch.setenv("MY_OPENAI_KEY", "configured-key")
    save(
        [connection(id="c2", preset_id="openai", secret_ref="MY_OPENAI_KEY")],
        [assignment(primary_connection_id="c2", primary_model="gpt-4o-mini")],
    )
    gateway = LLMGateway()
    assert gateway.get_active_routes("chat") == []


def test_fallback_connection_is_included_after_the_primary(isolated_config, monkeypatch):
    monkeypatch.setenv("MY_GROQ_KEY", "primary-key")
    monkeypatch.setenv("GEMINI_FALLBACK_KEY", "fallback-key")
    save(
        [connection(), connection(id="c2", preset_id="google", secret_ref="GEMINI_FALLBACK_KEY",
                    allowed_models=["gemini-3.1-flash-lite"])],
        [assignment(fallback_connection_id="c2", fallback_model="gemini-3.1-flash-lite")],
    )
    gateway = LLMGateway()
    routes = gateway.get_active_routes("chat")
    assert [(r.provider_id, r.model_name) for r in routes] == [
        ("groq", "llama-x"), ("google", "gemini-3.1-flash-lite"),
    ]


def test_a_dead_model_marked_during_the_run_is_excluded_from_assigned_routes(isolated_config, monkeypatch):
    monkeypatch.setenv("MY_GROQ_KEY", "configured-key")
    save([connection()], [assignment()])
    gateway = LLMGateway()
    gateway._dead_models.add("groq:llama-x")
    assert gateway.get_active_routes("chat") == []


# ---------------------------------------------------------------- the two self-study tasks (merge into main, D1)

def test_self_study_tasks_route_groq_first_then_a_non_thinking_gemini(isolated_config, monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-key")
    gateway = LLMGateway()
    for task in ("self_study_outline", "self_study_scenes"):
        assert [(r.provider_id, r.model_name) for r in gateway.get_active_routes(task)] == [
            ("groq", "openai/gpt-oss-120b"), ("google", "gemini-3.1-flash-lite")]


def test_self_study_tasks_never_reach_the_build_model_of_the_workbench(isolated_config, monkeypatch):
    # gemini-4-hydrogen has 20 requests/day on the free tier and the Bàn làm việc build step needs them.
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-key")
    gateway = LLMGateway()
    for task in ("self_study_outline", "self_study_scenes"):
        assert [(r.provider_id, r.model_name) for r in gateway.get_active_routes(task)] == [("google", "gemini-3.1-flash-lite")]


def test_self_study_tasks_can_be_assigned_like_the_other_tasks(isolated_config, monkeypatch):
    monkeypatch.setenv("MY_GROQ_KEY", "configured-key")
    save([connection()], [assignment(task="self_study_scenes")])
    gateway = LLMGateway()
    assert [(r.provider_id, r.model_name) for r in gateway.get_active_routes("self_study_scenes")] == [("groq", "llama-x")]
    # The assignment of one self-study task does not leak into the other one.
    monkeypatch.setenv("GROQ_API_KEY", "legacy-key")
    assert [(r.provider_id, r.model_name) for r in gateway.get_active_routes("self_study_outline")] == [
        ("groq", "openai/gpt-oss-120b")]


# ---------------------------------------------------------------- the hardcoded Google models (measured 2026-12-23)

def test_general_tasks_use_only_gemini_models_that_answer_on_the_free_tier(isolated_config, monkeypatch):
    # gemini-3.8-flash keeps failing with 503/504; gemini-4-hydrogen's 20 requests/day belong to the build step.
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-key")
    gateway = LLMGateway()
    groq = ("groq", "openai/gpt-oss-120b")
    google = [("google", "gemini-3.1-flash-lite"), ("google", "gemini-3.5-flash-lite")]
    for task in ("outline", "slide", "chat"):
        assert [(r.provider_id, r.model_name) for r in gateway.get_active_routes(task)] == [groq, *google]
    for task in ("lesson_plan", "an_unknown_task"):
        assert [(r.provider_id, r.model_name) for r in gateway.get_active_routes(task)] == [*google, groq]


def test_a_saved_connection_naming_a_key_that_is_never_used_leaves_a_warning(isolated_config, monkeypatch, caplog):
    monkeypatch.setenv("MY_GROQ_KEY", "configured-key")
    save([connection()], [assignment()])
    with caplog.at_level("WARNING", logger="lessonai.llm"):
        LLMGateway().get_active_routes("chat")
    assert "MY_GROQ_KEY" in caplog.text and "GROQ_API_KEY" in caplog.text and "configured-key" not in caplog.text


def test_every_preset_the_gateway_can_call_has_its_key_name(isolated_config):
    from lessonai.core.provider_catalog import KEY_ENV
    assert set(KEY_ENV) == set(LLMGateway._DISPATCHABLE_PRESETS)
