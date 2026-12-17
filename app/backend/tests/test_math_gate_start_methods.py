"""Cổng toán cho cùng một kết luận dù worker khởi động bằng `spawn` hay `forkserver` (#99).

Cách khởi động chỉ là cách dựng tiến trình; quy tắc kiểm chứng, phạm vi Toán và lý do trả về không được đổi. 40 mệnh đề đủ chín loại phép kiểm,
đủ `verified`, `failed` và các nguyên nhân `unverified`; trạng thái mong đợi viết tay (cùng nguồn với test_math_spec_verify.py).
"""
import multiprocessing as mp
from concurrent.futures import ThreadPoolExecutor

import pytest

from lessonai.schemas.math_spec_schema import MathClaim, MathFunction
from lessonai.services import jobs
from lessonai.services.jobs import JobRunner
from lessonai.services.math.math_spec import verify_claim

DEMO = {"variable": "x", "parameters": ["a"], "expression": "x^3 - 3*a*x"}
SIN = {"variable": "x", "parameters": [], "expression": "sin(x)"}
X9 = {"variable": "x", "parameters": [], "expression": "x^9"}
X5 = {"variable": "x", "parameters": [], "expression": "x^5 - x - 1"}
RATIONAL = {"variable": "x", "parameters": [], "expression": "(x + 1)/(x - 2)"}
PARAM_RATIONAL = {"variable": "x", "parameters": ["a"], "expression": "1/(x - a)"}
ASYMPTOTES = {"variable": "x", "parameters": [], "expression": "x/(x-1)"}
DIVIDES_BY_ZERO = {"variable": "x", "parameters": [], "expression": "x/0"}

V, F = ("verified", None), ("failed", None)
OUT, BAD, NONE = ("unverified", "out_of_scope"), ("unverified", "invalid_input"), ("unverified", "no_check")

# (hàm, loại, nhãn, (trạng thái, nguyên nhân khi unverified))
CORPUS = [
    (DEMO, "derivative", "3*x^2 - 3*a", V), (DEMO, "derivative", "3*x^2 - a", F), (DEMO, "derivative", "3*x^2 - 3*a + x^3 - x", F),
    (SIN, "derivative", "cos(x)", OUT), (X9, "derivative", "9*x^8", OUT), (DEMO, "derivative", "3*x^^2", BAD), (DIVIDES_BY_ZERO, "derivative", "1/0", OUT),
    (DEMO, "real_roots", "a < 0: 0", V), (DEMO, "real_roots", "a = 0: 0", V), (DEMO, "real_roots", "a > 0: 0, -sqrt(3*a), sqrt(3*a)", V),
    (DEMO, "real_roots", "a > 0: 0", F), (DEMO, "real_roots", "a < 0: 0, sqrt(3*a)", F), (DEMO, "real_roots", "a > 0: approx 0, 1.732", OUT), (X5, "real_roots", "1.1673", OUT),
    (DEMO, "stationary_points", "a < 0: none", V), (DEMO, "stationary_points", "a = 0: 0", V), (DEMO, "stationary_points", "a > 0: -sqrt(a), sqrt(a)", V),
    (DEMO, "derivative_sign", "a < 0: +", V), (DEMO, "derivative_sign", "a = 0: +, 0, +", V), (DEMO, "derivative_sign", "a > 0: +, -, +", V),
    (DEMO, "extrema", "a < 0: none", V), (DEMO, "extrema", "a < 0: max(0, 0)", F),
    (DEMO, "extrema", "a > 0: max(-sqrt(a), 2*a*sqrt(a)), min(sqrt(a), -2*a*sqrt(a))", V),
    (DEMO, "extrema", "a > 0: min(-sqrt(a), 2*a*sqrt(a)), max(sqrt(a), -2*a*sqrt(a))", F), (DEMO, "extrema", "a > 0: max(-sqrt(a), 2*a*sqrt(a))", F),
    (DEMO, "parameter_safety", "a in [-2, 2]", V), (DEMO, "parameter_safety", "a in [2, -2]", F), (PARAM_RATIONAL, "parameter_safety", "a in [-2, 2]", OUT),
    (DEMO, "exclusions", "none", V), (DEMO, "exclusions", "x != 0", F), (RATIONAL, "exclusions", "x != 2", V), (RATIONAL, "exclusions", "none", F),
    (PARAM_RATIONAL, "exclusions", "none", OUT),
    (ASYMPTOTES, "asymptotes", "x=1, y=1", V), (ASYMPTOTES, "asymptotes", "x=-1, y=1", F),
    (DEMO, "solution_step", "identity: x^3 - 3*a*x = x*(x^2 - 3*a)", V), (DEMO, "solution_step", "derivative: 3*x^2 - 3*a", V),
    (DEMO, "solution_step", "prose: Đồ thị hàm số có dạng chữ N khi hệ số bậc ba dương", OUT),
    (DEMO, "solution_step", "identity: x^3 - 3*a*x = x*(x^2 - a)", F),
    (DEMO, "limit", "0", NONE),
]

needs_forkserver = pytest.mark.skipif(
    "forkserver" not in mp.get_all_start_methods(), reason="Nền tảng này không có forkserver (Windows); chỉ có spawn để so sánh")


def verdicts(monkeypatch, start):
    """Mọi mệnh đề đi qua `verify_claim` (đường thật của Cổng toán) trên một JobRunner khởi động theo `start`, hai luồng như số chỗ của runner."""
    monkeypatch.setattr(jobs, "_runner", JobRunner(start=start))

    def judge(item):
        function, kind, expression, _ = item
        return verify_claim(MathFunction(**function), MathClaim(id="c", kind=kind, expression=expression))

    with ThreadPoolExecutor(max_workers=2) as pool:
        return list(pool.map(judge, CORPUS))


def test_the_corpus_spans_every_kind_the_gate_checks_and_every_way_a_claim_stays_unverified():
    kinds = {kind for _, kind, _, _ in CORPUS}
    assert kinds >= {"derivative", "real_roots", "stationary_points", "derivative_sign", "extrema", "parameter_safety", "exclusions", "asymptotes", "solution_step"}
    assert len(CORPUS) >= 30
    assert {expected for *_, expected in CORPUS} == {V, F, OUT, BAD, NONE}


def test_spawn_gives_the_expected_verdicts(monkeypatch):
    got = [(outcome["status"], outcome.get("cause")) for outcome in verdicts(monkeypatch, "spawn")]
    assert got == [expected for *_, expected in CORPUS]


@needs_forkserver
def test_the_forkserver_gives_every_verdict_spawn_gives_with_the_same_reason_and_proof(monkeypatch):
    by_spawn = verdicts(monkeypatch, "spawn")
    by_forkserver = verdicts(monkeypatch, "forkserver")
    assert [(outcome["status"], outcome.get("cause")) for outcome in by_forkserver] == [expected for *_, expected in CORPUS]
    assert by_forkserver == by_spawn  # same status, reason, claim hash and proof record, claim by claim
