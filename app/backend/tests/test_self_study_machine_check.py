"""T11 (#73): Learn's machine check reuses POST /api/v1/math-spec/verify (#20); no second verify engine."""
from fastapi.testclient import TestClient

from lessonai.main import create_app

URL = "/api/v1/math-spec/verify"


def verify(expression, kind, label):
    client = TestClient(create_app())
    reply = client.post(URL, json={"function": {"variable": "x", "parameters": [], "expression": expression},
                                   "claims": [{"id": "c1", "kind": kind, "expression": label}]})
    assert reply.status_code == 200, reply.text
    return reply.json()["claims"][0]


def test_a_claim_inside_the_published_scope_is_verified_with_its_scope_and_hash():
    claim = verify("x^2", "derivative", "2*x")
    assert claim["status"] == "verified" and claim["record"]["scope"] and claim["record"]["claim_hash"] == claim["claim_hash"]


def test_a_wrong_result_for_the_confirmed_problem_fails():
    assert verify("x^2", "derivative", "3*x")["status"] == "failed"


def test_the_same_result_for_a_different_problem_does_not_carry_over():
    assert verify("x^2", "derivative", "2*x")["status"] == "verified"
    assert verify("x^3", "derivative", "2*x")["status"] == "failed"  # a changed problem needs its own proof


def test_outside_the_published_scope_is_unverified_with_a_reason_and_no_record():
    for claim in (verify("x^2", "tich_phan", "x^3/3"), verify("sin(x)", "extrema", "max(0, 1)")):
        assert claim["status"] in ("unverified", "failed") and claim["record"] is None
    assert verify("x^2", "tich_phan", "x^3/3")["status"] == "unverified"


def test_unparsable_input_is_unverified_not_a_server_error():
    claim = verify("x^^ +", "derivative", "2*x")
    assert claim["status"] == "unverified" and claim["reason"]
