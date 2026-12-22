"""Self-study tasks: recovery credential and owner-scoped task API (T05.1 #67)."""
import threading

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from lessonai.core import recovery
from lessonai.core.ownership import require_owner
from lessonai.core.task_store import StoreBusy
from lessonai.schemas.self_study_tasks import (
    ActionRequest, EstimateRequest, EstimateResponse, ReceiptRequest, ReceiptResponse, RecoveryRequest,
    RecoveryResponse, StepResult, Task, TaskInput, TaskList,
)
from lessonai.services.self_study import source_facts
from lessonai.services.self_study.tasks import TaskConflict, TaskService, TransitionError

from lessonai.schemas.self_study_assessment import (
    ConfirmRequest, ConfirmResponse, ConfirmationVerifyRequest, ConfirmationVerifyResponse, RevokeRequest, RevokeResponse,
    TeacherKeyList, VerifyRequest, VerifyResponse,
)
from lessonai.services.self_study import confirmations
from lessonai.services.self_study.assessment import verify_evidence
from lessonai.schemas.self_study_render import (
    RenderAuthorizationRequest, RenderAuthorizationResponse, RenderRequest, RenderResponse,
)
from lessonai.services.self_study import rendering
from lessonai.services.quality.visual_requirements import VisualError
from lessonai.services.math.math_expression import ExpressionError
from lessonai.services.jobs import JobError

router = APIRouter(prefix="/api/v1/self-study", tags=["Self-study"])
_services = {}
_services_lock = threading.Lock()  # building a service and reconciling its store is done once per store, by one request
STATUS = {"task_conflict": 409, "cap_reached": 409, "result_payload_removed": 410, "invalid_request": 422}


def render_guarded(call):
    try:
        return call()
    except VisualError as error:
        raise HTTPException(409, detail={"code": error.code, "message": str(error)}) from None
    except ExpressionError as error:
        raise HTTPException(422, detail=error.detail()) from None
    except JobError as error:
        status = 503 if error.code == "job_busy" else 504 if error.code == "job_timeout" else 422
        raise HTTPException(status, detail={"code": error.code, "message": str(error)}) from None
    except (ValueError, KeyError, TypeError, AttributeError, IndexError) as error:
        raise HTTPException(422, detail={"code": "self_study_render_invalid", "message": "Dữ liệu dựng hình không hợp lệ."}) from error


@router.post("/visuals/authorize", response_model=RenderAuthorizationResponse)
def authorize_render(body: RenderAuthorizationRequest, owner: str = Depends(recovery.require_durable_owner)):
    return render_guarded(lambda: rendering.authorize(owner, body))


@router.post("/visuals/render", response_model=RenderResponse)
def render_visual(body: RenderRequest, owner: str = Depends(recovery.require_durable_owner)):
    return render_guarded(lambda: rendering.render(owner, body))


def get_service():
    """One service per store file; the first use after a restart reconciles leases the dead process held.
    Requests arrive on separate threads: the first ones at once still build and reconcile exactly once, and a service whose
    startup reconcile failed is never cached, so the next request tries again."""
    store = recovery.get_store()
    with _services_lock:
        if store.path not in _services:
            service = TaskService(store)
            service.reconcile(startup=True)
            _services[store.path] = service
        return _services[store.path]


def _http(error):
    if isinstance(error, TaskConflict):
        return HTTPException(409, detail={"code": "task_conflict", "message": str(error)})
    if isinstance(error, TransitionError):
        return HTTPException(STATUS.get(error.code, 409), detail={"code": error.code, "message": error.message})
    if isinstance(error, StoreBusy):
        return HTTPException(503, detail={"code": "store_busy", "message": str(error)})
    return HTTPException(404, detail={"code": "not_found", "message": "Không tìm thấy trong phạm vi của bạn."})


def guarded(call):
    try:
        return call()
    except (TaskConflict, TransitionError, StoreBusy, LookupError) as error:
        raise _http(error) from None


def _targets(targets):
    return [target.model_dump(mode="json") for target in targets]


def _with_verified_facts(owner, targets):
    """#82/#86: the client's facts are claims. Each is rebuilt from the caller's own stored source and must have the same content;
    what the task keeps is the server's own fact. An outline request with one bad fact is refused whole (the error code already in use).
    A scenes request is refused per Mục (W8): a Mục with a fact that cannot be verified is left out and listed in the target's
    `rejected_items` (item_id, code, message, fact_id), the others run. Only when no Mục is left is the request refused."""
    try:
        for target in targets:
            if not target["source_facts"]:
                continue
            if target["kind"] != "scenes":
                target["source_facts"] = source_facts.verify_facts(owner, target["source_facts"])
                continue
            accepted, rejected = source_facts.verify_item_facts(owner, target["source_facts"], target["item_ids"])
            if rejected:
                refused = {entry["item_id"] for entry in rejected}
                target["item_ids"] = [item for item in target["item_ids"] if item not in refused]
                if not target["item_ids"]:
                    raise source_facts.FactRejected("Mọi Mục đã chọn đều bị từ chối vì dữ kiện nguồn: " + " ".join(f'[{entry["item_id"]}] {entry["message"]}' for entry in rejected))
                target["items"] = [item for item in target["items"] if item["item_id"] not in refused]
                target["rejected_items"] = rejected
            target["source_facts"] = accepted
    except source_facts.FactRejected as error:
        raise TransitionError("invalid_request", str(error)) from None
    return targets


@router.post("/recovery", response_model=RecoveryResponse)
def recovery_action(body: RecoveryRequest, request: Request, response: Response, session: str = Depends(require_owner)):
    if body.action == "enroll":
        status = recovery.enroll(request, response, session)
    elif body.action == "bind":
        status = recovery.bind(request, response, session)
    else:
        status = recovery.revoke(response, session)
    return {"recovery_status": status}


@router.post("/tasks/estimate", response_model=EstimateResponse)
def estimate(body: EstimateRequest, owner: str = Depends(recovery.require_durable_owner)):
    return guarded(lambda: get_service().estimate(_targets(body.targets)))


@router.post("/tasks", response_model=Task, status_code=202)
def create_task(body: TaskInput, owner: str = Depends(recovery.require_durable_owner)):
    payload = {"targets": _targets(body.targets), "initial_cap": body.initial_cap, "request_id": str(body.request_id)}
    return guarded(lambda: get_service().create_task(owner, {**payload, "targets": _with_verified_facts(owner, payload["targets"])}))


@router.get("/tasks", response_model=TaskList, response_model_exclude_none=True)
def list_tasks(cursor: str | None = None, limit: int = 20, owner: str = Depends(recovery.require_durable_owner)):
    return guarded(lambda: get_service().list_tasks(owner, cursor, limit))


@router.get("/tasks/{task_id}", response_model=Task, response_model_exclude_none=True)
def get_task(task_id: str, owner: str = Depends(recovery.require_durable_owner)):
    task = guarded(lambda: get_service().get_task(owner, task_id))
    if task is None:
        raise _http(LookupError(task_id))
    return task


@router.post("/tasks/{task_id}/actions", response_model=Task, response_model_exclude_none=True)
def task_action(task_id: str, body: ActionRequest, owner: str = Depends(recovery.require_durable_owner)):
    return guarded(lambda: get_service().act(owner, task_id, str(body.request_id), body.expected_revision, body.action, body.additional_calls))


@router.get("/tasks/{task_id}/results/{result_id}", response_model=StepResult)
def get_result(task_id: str, result_id: str, owner: str = Depends(recovery.require_durable_owner)):
    return guarded(lambda: get_service().get_result(owner, task_id, result_id))


@router.post("/tasks/{task_id}/results/{result_id}/receipt", response_model=ReceiptResponse)
def receipt(task_id: str, result_id: str, body: ReceiptRequest, owner: str = Depends(recovery.require_durable_owner)):
    return guarded(lambda: get_service().receipt(owner, task_id, result_id, body.disposition, body.input_fingerprint))


@router.post("/assessment/verify", response_model=VerifyResponse)
def verify_assessment(body: VerifyRequest):
    """Stateless and LLM-free: `valid` only after the math gate re-proves the claim, or a listed teacher key signed this question version."""
    return confirming(lambda: verify_evidence(body))


def confirming(call):
    try:
        return call()
    except confirmations.ConfirmationError as error:
        raise HTTPException(error.status, detail={"code": error.code, "message": error.message}) from None


@router.post("/confirmations", response_model=ConfirmResponse)
def confirm_content(body: ConfirmRequest, owner: str = Depends(require_owner)):
    """Teacher confirmation of one content version: owner session AND a listed teacher key on this machine; no generation or learner path calls this."""
    return confirming(lambda: confirmations.confirm(body))


@router.post("/confirmations/verify", response_model=ConfirmationVerifyResponse)
def verify_confirmations(body: ConfirmationVerifyRequest):
    """valid only for exactly this scope, subject and content version, signed by a key the owner lists now, and not revoked."""
    return confirming(lambda: confirmations.verify_all(body))


@router.post("/confirmations/{evidence_id}/revoke", response_model=RevokeResponse)
def revoke_confirmation(evidence_id: str, body: RevokeRequest, owner: str = Depends(require_owner)):
    """Append-only revocation by the holder of the key that signed the record; revoking twice keeps the first record."""
    return confirming(lambda: confirmations.revoke(evidence_id, body))


@router.get("/confirmations/keys", response_model=TeacherKeyList)
def teacher_keys(owner: str = Depends(require_owner)):
    """The owner's teacher key list as this machine reads it: ids, labels, status; never key material."""
    return confirming(confirmations.keys)
