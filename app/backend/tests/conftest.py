import pytest


@pytest.fixture(autouse=True)
def offline_web_research(monkeypatch):
    """Test không bao giờ gọi Google Search thật (ADR 0014): tìm nguồn giả lập "không tìm thấy gì", nên
    bước 2b bị bỏ qua. Test của chính luồng làm giàu tự ghi đè fixture này.

    Patch ở cấp instance (như các test hiện có): monkeypatch hoàn tác trên instance bằng cách gắn lại
    bound method cũ vào instance, nên patch cấp class sẽ bị che và rò rỉ sang test khác.
    """
    from lessonai.llm.gateway import GroundedResearch, llm_gateway

    monkeypatch.setattr(llm_gateway, "research_sources", lambda query, *, role_name=None: ("", []))
    monkeypatch.setattr(llm_gateway, "research_grounded", lambda query, *, role_name=None: GroundedResearch(text=""))
