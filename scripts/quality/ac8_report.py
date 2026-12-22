#!/usr/bin/env python3
"""Đọc junit XML của CI (artifact `backend-test-results`, tệp `backend-tests.xml`) và nói AC8 của #99 đã XÁC MINH hay chưa.

AC8 (trần bộ nhớ và CPU vẫn áp dụng cho worker của forkserver) chỉ được xác minh khi các ca dưới đây ĐÃ CHẠY VÀ ĐẠT trên Linux:
  R1/R2  test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings[spawn|forkserver]   giá trị getrlimit bên trong worker
  R3     test_a_math_job_returns_the_workers_verdict[forkserver]                            một lượt Toán thật xong dưới RLIMIT_AS
  R4     mọi ca `forkserver` của tests/test_math_gate_start_methods.py                      40 mệnh đề thật: cùng kết quả với spawn, dưới trần
Ca bị bỏ qua KHÔNG phải ca đạt (macOS báo đúng như vậy). Mã thoát, theo thứ tự ưu tiên: 1 khi BẤT KỲ ca bắt buộc nào hỏng (failed hoặc error), kể cả khi ca khác bị bỏ qua hay
thiếu (lỗi không bao giờ bị che sau "chưa xác minh"); 3 khi không ca nào hỏng nhưng còn ca bị bỏ qua hoặc thiếu; 0 chỉ khi mọi ca bắt buộc đạt.

Sau đó in thêm, chỉ để tham khảo và không ảnh hưởng mã thoát, trạng thái các ca của cổng "lượt khởi động bỏ dở" (J2, J5, J6: server thật bị dừng) và ba ca server forkserver
THẬT bị giết ngay sau khi fork worker (C3a, C3b, C3c ở tests/test_jobs_server_death.py), vì chúng là bằng chứng Linux cần cho L3 trước khi xét đổi mặc định. Lỗi của chúng đã
làm CI đỏ sẵn; phần này cho biết thêm chúng ĐÃ CHẠY hay chưa: passed = đã chạy và đạt, failed = hỏng, skipped hoặc missing = chưa chạy trên nền tảng này (chưa xác minh).

Dùng (từ thư mục gốc kho): python3 scripts/quality/ac8_report.py backend-tests.xml
Chỉ đọc tệp XML đã có; không chạy test, không gọi mạng."""
import sys
import xml.etree.ElementTree as ET

RUNNER = "tests.test_jobs_runner"
STALLED = "tests.test_jobs_stalled_forkserver"
SERVER_DEATH = "tests.test_jobs_server_death"

REQUIRED = [
    ("R1", RUNNER, "test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings[spawn]"),
    ("R2", RUNNER, "test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings[forkserver]"),
    ("R3", RUNNER, "test_a_math_job_returns_the_workers_verdict[forkserver]"),
]

FOR_LINUX_L3 = [
    ("J2", RUNNER, "test_a_silent_server_leaves_one_start_behind_however_many_math_jobs_follow"),
    ("J5", STALLED, "test_thirty_math_jobs_against_a_stopped_server_under_a_low_descriptor_ceiling_all_end_in_a_result_and_the_server_is_used_again"),
    ("J6", STALLED, "test_leaving_with_an_unanswered_start_on_a_stopped_server_ends_the_process_and_the_server"),
    ("C3a", SERVER_DEATH, "test_a_server_that_dies_after_forking_the_worker_does_not_get_the_same_job_started_again"),
    ("C3b", SERVER_DEATH, "test_that_job_is_reported_as_crashed_and_not_answered_by_a_second_worker"),
    ("C3c", SERVER_DEATH, "test_the_next_job_is_served_by_a_rebuilt_forkserver_and_the_runner_has_not_given_the_server_up"),
]


def state(case):
    tags = {child.tag for child in case}
    return "failed" if tags & {"failure", "error"} else "skipped" if "skipped" in tags else "passed"


def main(path):
    cases = [(c.get("classname"), c.get("name"), state(c)) for c in ET.parse(path).getroot().iter("testcase")]
    rows = []
    for label, classname, name in REQUIRED:
        found = [s for c, n, s in cases if c == classname and n == name]
        verdict = found[0] if found else "missing"
        rows.append((label, f"{classname}::{name}", verdict))
    corpus = [(n, s) for c, n, s in cases if c == "tests.test_math_gate_start_methods" and "forkserver" in n]
    corpus_state = "missing" if not corpus else "failed" if any(s == "failed" for _, s in corpus) else "skipped" if any(s == "skipped" for _, s in corpus) else "passed"
    rows.append(("R4", f"tests.test_math_gate_start_methods::*forkserver* ({len(corpus)} cases)", corpus_state))
    for label, ident, verdict in rows:
        print(f"{label}  {verdict:8}  {ident}")
    verdicts = {verdict for _, _, verdict in rows}
    worst = 1 if "failed" in verdicts else 3 if verdicts != {"passed"} else 0  # a failure outranks a case that could not run: it is never hidden behind "not verified"
    print("AC8:", {0: "VERIFIED on this run's platform", 3: "NOT VERIFIED (a required case is missing or skipped)", 1: "FAILED"}[worst])
    print()
    print("Tham khảo (L3, không tính vào mã thoát):")
    for label, classname, name in FOR_LINUX_L3:
        found = [s for c, n, s in cases if c == classname and n == name]
        print(f"{label:<3}  {found[0] if found else 'missing':8}  {classname}::{name}")
    return worst


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Dùng: python3 scripts/quality/ac8_report.py backend-tests.xml")
    sys.exit(main(sys.argv[1]))
