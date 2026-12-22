"""scripts/quality/ac8_report.py reads the JUnit file CI uploads and says whether AC8 of #99 is verified. The seam is its command line: a JUnit file
goes in, a verdict line (`AC8: ...`) and an exit code come out. The case names below are the ones pytest writes into the junit of this repo, spelled out
here on purpose so the tests do not borrow them from the script they check."""
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "quality" / "ac8_report.py"
RUNNER, CORPUS = "tests.test_jobs_runner", "tests.test_math_gate_start_methods"
CEILINGS = "test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings"
VERDICT = "test_a_math_job_returns_the_workers_verdict"
OUTCOME = {"passed": "", "failed": '<failure message="boom"/>', "error": '<error message="boom"/>', "skipped": '<skipped message="not on this platform"/>'}


def junit(tmp_path, r1="passed", r2="passed", r3="passed", r4="passed", extra=()):
    """A junit file with the four required results of AC8; `None` leaves that case out of the file (a missing case). `r4` is the outcome of the
    forkserver cases of the real-proposition corpus (one case here); `extra` is more `(classname, name, outcome)` cases."""
    wanted = [(RUNNER, f"{CEILINGS}[spawn]", r1), (RUNNER, f"{CEILINGS}[forkserver]", r2), (RUNNER, f"{VERDICT}[forkserver]", r3), (CORPUS, "test_a_proposition[forkserver-derivative]", r4), *extra]
    cases = "".join(f'<testcase classname="{classname}" name="{name}" time="0.1">{OUTCOME[outcome]}</testcase>' for classname, name, outcome in wanted if outcome is not None)
    path = tmp_path / "backend-tests.xml"
    path.write_text(f'<?xml version="1.0" encoding="utf-8"?><testsuites><testsuite name="pytest" tests="7">{cases}</testsuite></testsuites>')
    return path


def report(path):
    done = subprocess.run([sys.executable, str(SCRIPT), str(path)], capture_output=True, text=True, timeout=60)
    verdict = next(line for line in done.stdout.splitlines() if line.startswith("AC8:"))
    return done.returncode, verdict, done.stdout


@pytest.mark.parametrize("results", [
    pytest.param(dict(r1="failed", r2="skipped"), id="failed-and-skipped"),
    pytest.param(dict(r3="error", r2=None), id="error-and-missing"),
    pytest.param(dict(r4="failed", r1="skipped", r2=None), id="corpus-failed-and-others-skipped-or-missing"),
])
def test_a_required_case_that_failed_is_reported_as_failed_even_when_others_are_skipped_or_missing(tmp_path, results):
    code, verdict, _ = report(junit(tmp_path, **results))
    assert (code, verdict.startswith("AC8: FAILED")) == (1, True), verdict


def test_verified_means_every_required_case_ran_and_passed(tmp_path):
    code, verdict, _ = report(junit(tmp_path))
    assert (code, verdict) == (0, "AC8: VERIFIED on this run's platform")


@pytest.mark.parametrize("slot", ["r1", "r2", "r3", "r4"])
@pytest.mark.parametrize("outcome", ["failed", "error"])
def test_any_one_required_case_that_failed_or_errored_is_failed(tmp_path, slot, outcome):
    code, verdict, _ = report(junit(tmp_path, **{slot: outcome}))
    assert (code, verdict.startswith("AC8: FAILED")) == (1, True), verdict


@pytest.mark.parametrize("slot", ["r1", "r2", "r3", "r4"])
@pytest.mark.parametrize("outcome", ["skipped", None], ids=["skipped", "missing"])
def test_a_required_case_that_did_not_run_leaves_ac8_not_verified_when_nothing_failed(tmp_path, slot, outcome):
    code, verdict, _ = report(junit(tmp_path, **{slot: outcome}))
    assert (code, verdict.startswith("AC8: NOT VERIFIED")) == (3, True), verdict


@pytest.mark.parametrize("extra, expected", [
    pytest.param((CORPUS, "test_a_proposition[forkserver-integral]", "failed"), (1, "AC8: FAILED"), id="one-corpus-case-failed"),
    pytest.param((CORPUS, "test_a_proposition[forkserver-integral]", "skipped"), (3, "AC8: NOT VERIFIED"), id="one-corpus-case-skipped"),
    pytest.param((CORPUS, "test_a_proposition[spawn-integral]", "failed"), (0, "AC8: VERIFIED"), id="a-spawn-corpus-case-is-not-a-forkserver-case"),
])
def test_the_corpus_requirement_covers_every_forkserver_case_and_only_those(tmp_path, extra, expected):
    code, verdict, _ = report(junit(tmp_path, extra=[extra]))
    assert (code, verdict.startswith(expected[1])) == (expected[0], True), verdict


def test_the_linux_reference_cases_are_listed_but_never_change_the_verdict(tmp_path):
    stalled = "tests.test_jobs_stalled_forkserver"
    extra = [(RUNNER, "test_a_silent_server_leaves_one_start_behind_however_many_math_jobs_follow", "failed"),
             (stalled, "test_thirty_math_jobs_against_a_stopped_server_under_a_low_descriptor_ceiling_all_end_in_a_result_and_the_server_is_used_again", "skipped")]
    code, verdict, out = report(junit(tmp_path, extra=extra))  # J6 is left out: it is reported as missing
    assert (code, verdict) == (0, "AC8: VERIFIED on this run's platform")
    listed = {line.split()[0]: line.split()[1] for line in out.split("Tham khảo", 1)[1].splitlines() if line.startswith("J")}
    assert listed == {"J2": "failed", "J5": "skipped", "J6": "missing"}


DEATH = "tests.test_jobs_server_death"
# The three cases of that module that run a REAL forkserver killed right after it forked a worker (C3, #99); written out here, not borrowed from the script.
SERVER_DEATH = [("C3a", "test_a_server_that_dies_after_forking_the_worker_does_not_get_the_same_job_started_again"),
                ("C3b", "test_that_job_is_reported_as_crashed_and_not_answered_by_a_second_worker"),
                ("C3c", "test_the_next_job_is_served_by_a_rebuilt_forkserver_and_the_runner_has_not_given_the_server_up")]


@pytest.mark.parametrize("states, expected", [
    pytest.param(("passed", "passed", "passed"), {"C3a": "passed", "C3b": "passed", "C3c": "passed"}, id="all-ran-and-passed"),
    pytest.param(("failed", "skipped", None), {"C3a": "failed", "C3b": "skipped", "C3c": "missing"}, id="failed-skipped-and-missing"),
])
def test_the_real_server_death_cases_are_listed_with_their_own_state_and_never_change_the_verdict(tmp_path, states, expected):
    extra = [(DEATH, name, state) for (_, name), state in zip(SERVER_DEATH, states)]
    code, verdict, out = report(junit(tmp_path, extra=extra))
    assert (code, verdict) == (0, "AC8: VERIFIED on this run's platform")
    listed = {line.split()[0]: line.split()[1] for line in out.split("Tham khảo", 1)[1].splitlines() if line.startswith("C3")}
    assert listed == expected
