"""Assessment evidence contract (T08 #70, docs/architecture/self-study-mvp-t03.md, POST /assessment/verify)."""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from lessonai.schemas.math_spec_schema import MathFunction


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EvidenceCheck(Strict):
    function: MathFunction
    kind: str = Field(min_length=1, max_length=50)
    expression: str = Field(min_length=1, max_length=500)


class Evidence(Strict):
    evidence_id: str = Field(min_length=1, max_length=100)
    question_id: str = Field(min_length=1, max_length=100)
    question_fingerprint: str = Field(min_length=1, max_length=100)
    issued_at: str = Field(min_length=1, max_length=40)
    kind: Literal["machine_proof", "teacher_confirmation"]
    # machine_proof: the check that was run and what it proved, so the gate can run it again
    check: EvidenceCheck | None = None
    claim_hash: str | None = Field(default=None, max_length=100)
    statement: dict | str | None = None  # what the gate proved, as it records it
    scope: str | None = Field(default=None, max_length=1000)
    # teacher_confirmation: the token POST /confirmations returned, checked against the owner's key list (#71)
    signer_key_id: str | None = Field(default=None, max_length=200)
    signature: str | None = Field(default=None, max_length=2000)


class QuestionOptionContent(Strict):
    option_id: str = Field(min_length=1, max_length=40)
    text: str = Field(min_length=1, max_length=500)


class QuestionContent(Strict):
    """The question as Learn holds it: exactly the fields its fingerprint covers, with the limits of the Cảnh draft (FF1.2)."""
    prompt: str = Field(min_length=1, max_length=2000)
    conditions: list[str] = Field(max_length=8)
    options: list[QuestionOptionContent] | None = Field(default=None, max_length=4)
    answer_option_id: str | None = Field(default=None, max_length=40)
    solution_steps: list[str] = Field(max_length=12)


class VerifyRequest(Strict):
    question_fingerprint: str = Field(min_length=1, max_length=100)
    evidence: list[Evidence] = Field(max_length=10)
    # Needed to re-check a machine proof against its question; teacher confirmations never use it. A request without it never gets `valid` for a machine proof.
    question: QuestionContent | None = None


class EvidenceStatus(Strict):
    evidence_id: str
    status: Literal["valid", "revoked", "unknown"]
    reason: str | None = None
    statement: dict | None = None  # the claim the gate proved just now (valid only)
    scope: str | None = None


class VerifyResponse(Strict):
    evidence: list[EvidenceStatus]


# ---- teacher confirmation (T09 #71, ADR 0016): Ed25519 by a teacher key the owner listed, only through an owner session ----

Sha256Hex = Field(pattern=r"^[0-9a-f]{64}$")


class ConfirmRequest(Strict):
    scope: Literal["scene", "question"]
    lesson_id: str = Field(min_length=1, max_length=100)
    version_id: str = Field(min_length=1, max_length=100)
    subject_id: str = Field(min_length=1, max_length=100)  # scene_id or question_id
    content_fingerprint: str = Sha256Hex


class ConfirmResponse(Strict):
    evidence_id: str
    confirmed_at: int
    signer_key_id: str
    token: str


class ConfirmationCheck(Strict):
    token: str = Field(max_length=4000)
    scope: Literal["scene", "question"]
    subject_id: str = Field(min_length=1, max_length=100)
    content_fingerprint: str = Sha256Hex


class ConfirmationVerifyRequest(Strict):
    items: list[ConfirmationCheck] = Field(max_length=50)


class ConfirmationStatus(Strict):
    subject_id: str
    status: Literal["valid", "invalid", "key_not_listed", "revoked"]
    key_id: str | None = None
    revoked_at: str | None = None
    reason: str | None = None


class ConfirmationVerifyResponse(Strict):
    items: list[ConfirmationStatus]


class RevokeRequest(Strict):
    token: str = Field(min_length=1, max_length=4000)
    reason: str = Field(min_length=1, max_length=500)


class RevokeResponse(Strict):
    evidence_id: str
    key_id: str
    revoked_at: str
    reason: str


class TeacherKey(Strict):
    key_id: str
    label: str
    scopes: list[Literal["scene", "question"]]
    status: Literal["active", "removed"]
    can_sign: bool  # active, allowed, and its private half is on this machine
    added_at: str | None = None
    removed_at: str | None = None


class TeacherKeyList(Strict):
    keys: list[TeacherKey]
