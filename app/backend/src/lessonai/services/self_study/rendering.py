"""Owner-bound permission to render local content; never evidence of expertise."""
from lessonai.core import signing
from lessonai.core.hashing import fingerprint
from lessonai.services.quality.visual_requirements import VisualError
from lessonai.services.visuals.workbench_visuals import sample_graph, compute_verified_bbt
from lessonai.schemas.self_study_render import RenderViewport
from lessonai.services.self_study.scenes import gate_scene
from lessonai.services.visuals.geometry_scene import build_scene

PURPOSE = "self_study_render"


def binding(owner, request):
    return {"owner": owner, "lesson_id": request.lesson_id, "version_id": request.version_id,
            "scene_id": request.scene_id, "block_index": request.block_index,
            "content_fingerprint": request.content_fingerprint}


def checked_visual(request):
    scene = request.scene.model_dump()
    blocks = []
    for block in scene["blocks"]:
        block = dict(block)
        if block.get("kind") == "question" and isinstance(block.get("question"), dict):
            block["question"] = {k: v for k, v in block["question"].items() if k not in ("evidence", "approval_history")}
        blocks.append(block)
    actual = fingerprint({"rules": 1, "title": scene["title"], "stage": scene["stage"], "blocks": blocks})
    if actual != request.content_fingerprint:
        raise VisualError("Nội dung Cảnh không khớp dấu vân tay; hãy tải lại.")
    # Recheck scene-level errors, never trust an imported/client 'ready' flag.
    # Question-level blocks stay separate and this operation grants no scoring evidence.
    if scene["status"] == "blocked" or gate_scene(scene, verdicts={})[0] == "blocked":
        raise VisualError("Cảnh có nội dung bị chặn; hãy sửa trước khi dựng hình.")
    if request.block_index >= len(blocks) or blocks[request.block_index].get("kind") != "visual":
        raise VisualError("Không tìm thấy hình trong Cảnh.")
    visual = blocks[request.block_index]["visual"]
    data, kind = visual["data"], visual["kind"]
    if kind in ("graph", "bbt"):
        allowed = {"expression", "domain"} | ({"x_min", "x_max"} if kind == "graph" else set())
        if set(data) - allowed or data.get("domain") not in (None, ""):
            raise VisualError("Dữ kiện hoặc miền xét này chưa được renderer tự học hỗ trợ.")
        if kind == "graph":
            RenderViewport(x_min=data.get("x_min", -5), x_max=data.get("x_max", 5))
    return visual


def authorize(owner, request):
    checked_visual(request)
    return {"render_token": signing.sign(PURPOSE, binding(owner, request)),
            "content_fingerprint": request.content_fingerprint}


def render(owner, request):
    try:
        record = signing.verify(PURPOSE, request.render_token, max_length=4096)
    except signing.InvalidToken:
        raise VisualError("Quyền dựng hình không hợp lệ; hãy yêu cầu lại.") from None
    if any(record.get(key) != value for key, value in binding(owner, request).items()):
        raise VisualError("Quyền dựng hình không thuộc nội dung hoặc chủ hiện hành.")
    visual = checked_visual(request)
    spec = {**visual["data"], "kind": visual["kind"]}
    spec.setdefault("x_min", -5)
    spec.setdefault("x_max", 5)
    viewport = request.viewport
    options = {"viewport_x_min": viewport.x_min, "viewport_x_max": viewport.x_max} if viewport else {}
    if visual["kind"] == "graph":
        data = sample_graph(spec, options)
    elif visual["kind"] == "bbt":
        data = compute_verified_bbt(spec)
    else:
        data = build_scene(spec)
    return {"kind": visual["kind"], "content_fingerprint": request.content_fingerprint,
            "block_index": request.block_index, "data": data}
