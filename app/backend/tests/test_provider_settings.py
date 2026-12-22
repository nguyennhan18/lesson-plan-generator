"""Catalog provider (ADR 0015): metadata thuần, số preset khớp kế hoạch, không lộ secret."""
from fastapi.testclient import TestClient

from lessonai.core.provider_catalog import ALL_PRESETS, PRESETS, presets_by_capability
from lessonai.main import app

client = TestClient(app)


def test_counts_match_the_plan_18_10_9_6_1():
    assert len(presets_by_capability("llm")) == 18
    assert len(presets_by_capability("image")) == 10
    assert len(presets_by_capability("search")) == 9
    assert len(presets_by_capability("document")) == 6
    assert len(presets_by_capability("web_read")) == 1
    assert len(PRESETS) == 44


def test_preset_ids_are_unique():
    ids = [p.id for p in ALL_PRESETS]
    assert len(ids) == len(set(ids))


def test_groq_is_kept_outside_the_44_but_present_in_the_full_catalog():
    assert "groq" not in {p.id for p in PRESETS}
    assert "groq" in {p.id for p in ALL_PRESETS}
    assert len(ALL_PRESETS) == 45


def test_a_preset_not_yet_adapted_is_not_marked_as_already_usable():
    chatgpt_plan = next(p for p in ALL_PRESETS if p.id == "chatgpt-plan")
    assert chatgpt_plan.support_status == "blocked-design"
    bedrock = next(p for p in ALL_PRESETS if p.id == "bedrock")
    assert bedrock.support_status == "blocked-design"


def test_catalog_endpoint_needs_no_owner_and_carries_no_secret():
    response = client.get("/api/v1/providers/catalog")
    assert response.status_code == 200
    body = response.json()
    assert len(body["presets"]) == 45
    for preset in body["presets"]:
        assert not any(key in preset for key in ("api_key", "secret", "secret_ref"))


def test_catalog_entries_have_only_the_allowed_fields():
    response = client.get("/api/v1/providers/catalog")
    preset = response.json()["presets"][0]
    assert set(preset.keys()) == {"id", "capability", "adapter", "support_status", "cost_label", "note"}
