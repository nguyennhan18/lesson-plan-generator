"""Teacher confirmation (Xác nhận chuyên môn) of one version of a scene or question (T09 #71, ADR 0016).

A confirmation is an Ed25519 signature made with a teacher key that the project owner listed. The server signs
only through an owner session (the route) AND only with a private key kept in this machine's teacher signing
folder whose public half the owner listed for that scope. Nothing here is called from generation code, so an AI
task, a learner action, or an owner session on a machine without such a key cannot mark content as approved.

Files in config_dir(), outside Git (docs/architecture/self-study-mvp-t03.md, "Khóa giáo viên"):
- self_study_teacher_keys.json: the owner's list, {"version": 1, "keys": [{"public_key": base64 of the 32-byte
  Ed25519 public key, "label", "scopes": ["scene", "question"], "added_at", "removed_at"?}]}. The key id is
  always sha256(public key)[:16]; an entry that states another key_id is ignored.
- self_study_teacher_signing/*.pem: the teacher's PKCS#8 private keys, on the teacher's machine only
  (scripts/self_study/teacher_key.py makes one and prints the entry for the owner; it never edits the list).
- self_study_revocations.json: append-only {evidence_id, key_id, revoked_at, reason}.

A token never vouches for itself: every check reads the list and the revocations again, so a removed key or a
revoked record stops counting at once, also in a lesson imported from a backup or from another machine.
"""
import base64
import hashlib
import json
import logging
import os
import secrets
import threading
import time
import uuid
from datetime import datetime, timezone

from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from lessonai.core.hashing import canonical
from lessonai.core.signing import config_dir

METHOD = "self_study_confirmation_v2"
LEGACY_METHOD = "self_study_confirmation_v1"  # HMAC with the machine key (before #71): never teacher approval
CONTEXT = b"lessonai/self-study/teacher-confirmation/v2\n"
KEYS_FILE = "self_study_teacher_keys.json"
SIGNING_DIR = "self_study_teacher_signing"
REVOCATIONS_FILE = "self_study_revocations.json"
SCOPES = ("scene", "question")
MAX_TOKEN = 4000
_lock = threading.Lock()
_log = logging.getLogger("lessonai.self_study.confirmations")

NO_KEY = ("Máy này không có khóa giáo viên được chủ dự án cho phép ký loại nội dung này. "
          "Chỉ giáo viên giữ khóa trong danh sách mới xác nhận được.")
REASONS = {
    "unreadable": "Mã xác nhận không đọc được.",
    "legacy": "Xác nhận cũ ký bằng khóa máy, chưa phải chữ ký giáo viên; cần ký lại bằng khóa giáo viên.",
    "foreign": "Không phải mã Xác nhận chuyên môn tự học.",
    "key_not_listed": "Xác nhận được ký bằng khóa không có (hoặc không còn) trong danh sách khóa giáo viên của máy này.",
    "bad_signature": "Chữ ký xác nhận không hợp lệ.",
    "other_content": "Xác nhận thuộc nội dung, phiên bản hoặc loại khác với nội dung đang xem.",
    "revoked": "Giáo viên đã thu hồi xác nhận này.",
}


class ConfirmationError(Exception):
    """Refusal with the error envelope's code and Vietnamese message; nothing is written."""

    def __init__(self, code, message, status):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def key_id(public_key):
    raw = public_key.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return hashlib.sha256(raw).hexdigest()[:16]


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _b64(data):
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _text(value, limit):
    return str(value)[:limit] if value not in (None, "") else None


def _read_list(name, field):
    """The entries of one config file; missing is empty, unreadable is a refusal (never read as "no keys")."""
    path = config_dir() / name
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    except (OSError, ValueError) as error:
        _log.error("Không đọc được %s: %s", path, error)
        data = None
    entries = data.get(field) if isinstance(data, dict) else None
    if not isinstance(entries, list):
        raise ConfirmationError("teacher_config_unreadable", f"Không đọc được tệp {name} của Xác nhận chuyên môn; "
                                "đường dẫn có trong nhật ký backend. Các xác nhận được coi là chưa kiểm.", 503)
    return entries


def _write_list(name, field, entries):
    path = config_dir() / name
    staging = path.with_name(f".{path.name}.{secrets.token_hex(8)}.tmp")
    try:
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with open(staging, "w", encoding="utf-8") as handle:
            json.dump({"version": 1, field: entries}, handle, ensure_ascii=False, indent=2)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(staging, path)
    except OSError as error:
        _log.error("Không ghi được %s: %s", path, error)
        raise ConfirmationError("teacher_config_unwritable", "Không ghi được bản ghi thu hồi; xác nhận vẫn còn hiệu lực.", 503) from None
    finally:
        staging.unlink(missing_ok=True)


def _listed():
    """key_id -> the owner's entry for every well-formed key in the list; a key removed in any entry is removed."""
    listed = {}
    for entry in _read_list(KEYS_FILE, "keys"):
        try:
            public = Ed25519PublicKey.from_public_bytes(base64.b64decode(entry["public_key"], validate=True))
        except (KeyError, TypeError, ValueError):
            _log.warning("Bỏ qua một khóa giáo viên không hợp lệ trong %s", KEYS_FILE)
            continue
        kid = key_id(public)
        if entry.get("key_id") not in (None, kid):
            _log.warning("Bỏ qua khóa giáo viên ghi key_id %s nhưng khóa công khai cho %s", entry.get("key_id"), kid)
            continue
        removed = _text(entry.get("removed_at"), 40) or (listed.get(kid) or {}).get("removed_at")
        listed.setdefault(kid, {"public": public, "label": _text(entry.get("label"), 100) or kid, "added_at": _text(entry.get("added_at"), 40),
                                "scopes": [scope for scope in SCOPES if scope in (entry.get("scopes") or [])]})
        listed[kid]["removed_at"] = removed
    return listed


def _private_keys():
    """key_id -> private key, for the teacher keys stored on this machine."""
    found = {}
    for path in sorted((config_dir() / SIGNING_DIR).glob("*.pem")):
        try:
            private = serialization.load_pem_private_key(path.read_bytes(), password=None)
        except (OSError, ValueError, TypeError, UnsupportedAlgorithm) as error:
            _log.warning("Không đọc được khóa giáo viên %s: %s", path, error)
            continue
        if isinstance(private, Ed25519PrivateKey):
            found[key_id(private.public_key())] = private
    return found


def _revocations():
    found = {}
    for entry in _read_list(REVOCATIONS_FILE, "revocations"):
        if isinstance(entry, dict) and isinstance(entry.get("evidence_id"), str):
            found.setdefault((entry["evidence_id"], entry.get("key_id")), entry)  # the first record stands
    return found


def _parse(token):
    """(record, signed bytes, signature) or None when the token is not shaped like one of ours."""
    if not isinstance(token, str) or not token or len(token) > MAX_TOKEN or token.count(".") != 1:
        return None
    payload, signature = token.split(".")
    try:
        record, signature = json.loads(_unb64(payload)), _unb64(signature)
    except ValueError:
        return None
    return (record, CONTEXT + payload.encode(), signature) if isinstance(record, dict) else None


def confirm(request):
    """Sign one content version with the first listed, active key allowed for this scope whose private half is here."""
    listed, private = _listed(), _private_keys()
    signer = next((kid for kid, entry in listed.items() if not entry["removed_at"] and request.scope in entry["scopes"] and kid in private), None)
    if signer is None:
        raise ConfirmationError("teacher_key_unavailable", NO_KEY, 403)
    record = {"method": METHOD, "scope": request.scope, "lesson_id": request.lesson_id, "version_id": request.version_id,
              "subject_id": request.subject_id, "content_fingerprint": request.content_fingerprint,
              "evidence_id": str(uuid.uuid4()), "confirmed_at": int(time.time()), "key_id": signer}
    payload = _b64(canonical(record).encode())
    token = f"{payload}.{_b64(private[signer].sign(CONTEXT + payload.encode()))}"
    return {"evidence_id": record["evidence_id"], "confirmed_at": record["confirmed_at"], "signer_key_id": signer, "token": token}


def check(token, scope, subject_id, content_fingerprint, evidence_id=None, *, listed=None, revocations=None):
    """{status: valid | invalid | key_not_listed | revoked, key_id, revoked_at, reason} for exactly this subject and content."""
    def result(status, why, kid=None, revoked_at=None):
        return {"status": status, "key_id": kid, "revoked_at": revoked_at, "reason": None if status == "valid" else REASONS[why]}

    parsed = _parse(token)
    if parsed is None:
        return result("invalid", "unreadable")
    record, signed, signature = parsed
    if record.get("method") != METHOD:
        return result("invalid", "legacy" if record.get("method") == LEGACY_METHOD else "foreign")
    kid = record.get("key_id") if isinstance(record.get("key_id"), str) else None
    entry = (_listed() if listed is None else listed).get(kid)
    if entry is None or entry["removed_at"] or record.get("scope") not in entry["scopes"]:
        return result("key_not_listed", "key_not_listed", kid)
    try:
        entry["public"].verify(signature, signed)
    except InvalidSignature:
        return result("invalid", "bad_signature", kid)
    claimed = (record.get("scope"), record.get("subject_id"), record.get("content_fingerprint"))
    if claimed != (scope, subject_id, content_fingerprint) or (evidence_id is not None and record.get("evidence_id") != evidence_id):
        return result("invalid", "other_content", kid)
    revoked = (_revocations() if revocations is None else revocations).get((record.get("evidence_id"), kid))
    if revoked:
        return result("revoked", "revoked", kid, _text(revoked.get("revoked_at"), 40))
    return result("valid", None, kid)


def verify_all(request):
    listed, revocations = _listed(), _revocations()
    return {"items": [{"subject_id": item.subject_id, **check(item.token, item.scope, item.subject_id, item.content_fingerprint,
                                                              listed=listed, revocations=revocations)} for item in request.items]}


def revoke(evidence_id, request):
    """Append a revocation, only for the holder of the key that signed it; revoking again returns the first record."""
    parsed = _parse(request.token)
    record = parsed[0] if parsed else {}
    if record.get("method") != METHOD or record.get("evidence_id") != evidence_id:
        raise ConfirmationError("invalid_request", "Mã xác nhận không khớp bản ghi cần thu hồi.", 422)
    kid = record.get("key_id")
    private = _private_keys().get(kid) if isinstance(kid, str) else None
    if private is None:
        raise ConfirmationError("teacher_key_unavailable", "Chỉ giáo viên giữ khóa đã ký xác nhận này mới thu hồi được; máy này không có khóa đó.", 403)
    try:
        private.public_key().verify(parsed[2], parsed[1])
    except InvalidSignature:
        raise ConfirmationError("invalid_request", REASONS["bad_signature"], 422) from None
    with _lock:
        entries = _read_list(REVOCATIONS_FILE, "revocations")
        first = next((entry for entry in entries if isinstance(entry, dict) and entry.get("evidence_id") == evidence_id and entry.get("key_id") == kid), None)
        if first is None:
            first = {"evidence_id": evidence_id, "key_id": kid, "revoked_at": _now(), "reason": request.reason}
            _write_list(REVOCATIONS_FILE, "revocations", [*entries, first])
    return {"evidence_id": evidence_id, "key_id": kid, "revoked_at": _text(first.get("revoked_at"), 40) or "", "reason": _text(first.get("reason"), 500) or ""}


def keys():
    """The owner's list as this machine reads it: ids, labels and status, never key material."""
    listed, private = _listed(), _private_keys()
    rows = [{"key_id": kid, "label": entry["label"], "scopes": entry["scopes"], "status": "removed" if entry["removed_at"] else "active",
             "can_sign": not entry["removed_at"] and kid in private, "added_at": entry["added_at"], "removed_at": entry["removed_at"]}
            for kid, entry in listed.items()]
    return {"keys": sorted(rows, key=lambda row: (row["status"], row["label"]))}


def new_teacher_key(label, scopes=SCOPES):
    """A new private key in this machine's signing folder (owner-only file) and the list entry to hand to the owner."""
    private = Ed25519PrivateKey.generate()
    kid = key_id(private.public_key())
    folder = config_dir() / SIGNING_DIR
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = folder / f"{kid}.pem"
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o600)
    with os.fdopen(descriptor, "wb") as handle:
        handle.write(private.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    raw = private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return path, {"key_id": kid, "public_key": base64.b64encode(raw).decode(), "label": label, "scopes": list(scopes), "added_at": _now()}
