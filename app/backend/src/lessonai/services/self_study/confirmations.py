"""Teacher confirmation (Xác nhận chuyên môn) of one version of a scene or question (T09 #71).

Same mechanism as the deck/lesson-plan Expert Confirmation (ADR 0005): the token signs the content
fingerprint with the machine-local key and never expires, it just stops counting once the content (or the
key) changes. Nothing here is called from generation code: only an owner session reaching the route can
write one, so an AI task or a learner action cannot mark content as teacher-approved.
"""
import hashlib
import time
import uuid

from lessonai.core import signing

PURPOSE = "self_study_confirmation"
METHOD = "self_study_confirmation_v1"


def confirm(request, owner):
    evidence_id = str(uuid.uuid4())
    record = {"method": METHOD, "scope": request.scope, "lesson_id": request.lesson_id, "version_id": request.version_id,
              "subject_id": request.subject_id, "hash": request.content_fingerprint, "evidence_id": evidence_id,
              "reviewer": hashlib.sha256(owner.encode()).hexdigest()[:16], "confirmed_at": int(time.time())}
    token = signing.sign(PURPOSE, record)
    return {"evidence_id": evidence_id, "confirmed_at": record["confirmed_at"], "token": token, "signer_key_id": signing.verify(PURPOSE, token, max_length=4000)["kid"]}


def state_of(token, scope, subject_id, content_fingerprint, evidence_id=None):
    """valid for exactly this scope, subject and content version; key_changed when another machine's key signed it; else invalid."""
    try:
        record = signing.verify(PURPOSE, token, max_length=4000)
    except signing.KeyChanged:
        return "key_changed"
    except signing.InvalidToken:
        return "invalid"
    same = (record.get("method") == METHOD and record.get("scope") == scope and record.get("subject_id") == subject_id
            and record.get("hash") == content_fingerprint and (evidence_id is None or record.get("evidence_id") == evidence_id))
    return "valid" if same else "invalid"


def verify_all(request):
    return {"items": [{"subject_id": item.subject_id, "status": state_of(item.token, item.scope, item.subject_id, item.content_fingerprint)} for item in request.items]}
