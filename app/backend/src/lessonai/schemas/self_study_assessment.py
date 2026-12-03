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
    # teacher_confirmation (signature verification arrives with T09)
    signer_key_id: str | None = Field(default=None, max_length=200)
    signature: str | None = Field(default=None, max_length=2000)


class VerifyRequest(Strict):
    question_fingerprint: str = Field(min_length=1, max_length=100)
    evidence: list[Evidence] = Field(max_length=10)


class EvidenceStatus(Strict):
    evidence_id: str
    status: Literal["valid", "revoked", "unknown"]
    reason: str | None = None
    statement: dict | None = None  # the claim the gate proved just now (valid only)
    scope: str | None = None


class VerifyResponse(Strict):
    evidence: list[EvidenceStatus]
