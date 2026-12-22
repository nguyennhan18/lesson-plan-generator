# Triển khai #99: `forkserver` nạp sẵn SymPy cho `math.*`, tùy chọn, mặc định vẫn `spawn` (2026-12-18)

Nhánh `feature/self-study-mvp`, HEAD lúc bắt đầu `ac4db30`, chưa push. Chủ dự án duyệt phương án B của [hồ sơ khảo sát](self-study-99-survey-2026-12-18.md) cùng bảy quyết định (mục 1). Phiên này chỉ làm #99: tuần tự, không subagent, không worktree, không gọi LLM thật, không thêm dependency, không đổi API (`api_contract.json`), quy tắc Toán, schema hay frontend. **M1–M5, AC03 #77, AC05 #72/#75 và ngưỡng #94 vẫn MISSING; #76 chưa ký.**

**Kết luận.** Mã, test, benchmark, đột biến và regression đã xong trên macOS: 9 trong 10 AC đạt. **AC8 (trần `RLIMIT_AS`/`RLIMIT_CPU` trong tiến trình con của forkserver trên Linux) CHƯA XÁC MINH:** test đã viết nhưng bị bỏ qua ở macOS (có lý do ghi cạnh test), chờ CI Ubuntu; bộ nhớ của server và của con trên Linux chưa đo. Vì vậy **mặc định vẫn `spawn`** và `forkserver` chỉ bật bằng `LESSONAI_JOB_START=forkserver`. Không có gì được nâng trạng thái nghiệm thu.

## 1. Bảy quyết định của chủ dự án và cách đã thực hiện
| # | Quyết định | Thực hiện (`app/backend/src/lessonai/services/jobs.py`) |
|---|---|---|
| 1 | Cho phép sửa `jobs.py` trong phạm vi đề xuất | Chỉ `jobs.py` đổi ở mã sản phẩm (+130/−5 theo `git diff --numstat`). Không đụng `assessment.py`, `math_spec.py`, `math_worker.py`, `main.py`, `api_contract.json`, frontend. |
| 2 | Chỉ `math.*`; `ingest.*` giữ `spawn` | `_launch` chỉ đưa tác vụ có tiền tố `math.` vào forkserver. Con của server thừa kế môi trường **lúc server khởi động**, còn `spawn` thừa kế môi trường lúc gọi; `ingest.*` đọc cấu hình theo từng lượt nên phải `spawn` (có test môi trường). |
| 3 | Mặc định `spawn`; bật bằng `LESSONAI_JOB_START`; `auto` chỉ xét sau CI Ubuntu | `START_ENV = "LESSONAI_JOB_START"`; `JobRunner(start=...)` thắng biến môi trường; rỗng hoặc `spawn` → `spawn`; `forkserver` (không phân biệt hoa thường, bỏ khoảng trắng); giá trị lạ (kể cả `auto`) → `spawn` kèm cảnh báo. Chưa có `auto`. |
| 4 | Không khởi động trước server, không sửa `main.py` | Server dựng ở lượt `math.*` đầu tiên của tiến trình; lượt đó tốn ≈ 0,21 s (dựng server và nạp sẵn; một lượt `spawn` là 0,25 s), các lượt sau ≈ 0,03 s. |
| 5 | Không gom lượt, không cache bền | Vẫn một tiến trình một lượt; `_PROVEN` trong `math_spec/check_claim` không đổi. |
| 6 | Dự phòng `spawn` chỉ khi không hỗ trợ hoặc không khởi tạo được; không chạy lại lượt đã timeout/crash | Không có `forkserver` trong `mp.get_all_start_methods()` (Windows) → `spawn` + cảnh báo. `process.start()` của forkserver ném lỗi → cảnh báo, runner đó ngừng dùng server, lượt đó và các lượt sau `spawn`. Server trả lời chậm quá hạn → `job_timeout`, **không** chuyển sang `spawn`. Lượt đã bắt đầu rồi timeout hoặc crash không bao giờ được khởi động lại. |
| 7 | Giữ hạn, trần tài nguyên, cách ly, số chỗ, cache, mã lỗi | Hạn 5 s, `concurrency=2`, `capacity=10`, `wait_timeout=1`, `_entry` (trần `RLIMIT_*` trên Linux), mã `job_*` đều không đổi và được test đặc trưng cho cả hai cách khởi động. |

## 2. Thiết kế đã triển khai
- **Nạp sẵn.** `mp.get_context("forkserver")` rồi `set_forkserver_preload(["lessonai.services.math.math_worker", "sympy"])`. `sympy` phải có trong danh sách: `math_worker` chỉ nạp nó khi chạy (đột biến "nạp sẵn thiếu sympy" bị test bắt). Mỗi lượt vẫn là một `fork` mới từ server sạch, nên không trạng thái nào của lượt trước còn lại.
- **Khởi động có hạn (`_start_by`).** `process.start()` của forkserver chờ server trả lời (lần đầu gồm cả bước nạp sẵn) và không ngắt được, nên chạy trong luồng phụ; lượt chờ đến hạn của chính nó. Quá hạn thì lượt báo `job_timeout`; luồng phụ **giữ** hai đầu ống và tự đóng chúng, đồng thời `_stop()` worker nào xuất hiện muộn (đóng ống ngay ở luồng chính có thể trao cho server một file descriptor đã bị tái sử dụng). Có test cho cả hai.
- **Thoát tiến trình.** Nếu trình thông dịch thoát khi một lượt đã bỏ cuộc còn đang khởi động, luồng phụ bị đóng băng giữa chừng, worker của server chờ dữ liệu không ai ghi và giữ `resource_tracker`, nên `ResourceTracker.__del__` chờ mãi. Phát hiện nhờ đột biến (một mutant treo 600 s). `atexit` gọi `_settle_starts(patience=2.0)`: chờ các lượt đang khởi động trong tối đa 2 s rồi thoát; có hai test chạy trong tiến trình con (khởi động xong trong lúc thoát; server không bao giờ trả lời thì vẫn thoát trong vài giây).
- **Giá trị lạ và nền tảng.** Cảnh báo ghi qua `logging` (`lessonai.services.jobs`), không đổi hành vi nào khác.

## 3. Acceptance Criteria (10)
| AC | Bằng chứng (lệnh → kết quả thật) | Trạng thái |
|---|---|---|
| 1. Cùng kết luận | `test_math_gate_start_methods.py`: 40 mệnh đề đủ chín loại phép kiểm (18 verified, 12 failed, 8 out_of_scope, 1 invalid_input, 1 no_check), trạng thái mong đợi viết tay; `forkserver` cho đúng từng trường như `spawn` (trạng thái, nguyên nhân, `claim_hash`, bản ghi chứng minh). Chạy trong bộ backend đầy đủ (mục 7). | **PASS** (macOS) |
| 2. Cách ly | `test_every_job_gets_its_own_fresh_process[spawn/forkserver]`: hai lượt là hai pid khác nhau và khác tiến trình cha; bộ đếm toàn cục mà lượt một tăng không còn ở lượt hai (cả hai lượt thấy 1). | **PASS** |
| 3. Hạn | Test: treo → `job_timeout` trong [0,95; 1,8) s với hạn 1 s; worker bỏ qua `SIGTERM` vẫn bị giết; crash → `job_crashed`; mã lỗi worker giữ nguyên; lượt timeout/crash chỉ bắt đầu đúng một lần. **Đo b4:** hạn 1,0 s, 30 lượt mỗi nhánh, vượt hạn trung vị 0,105 s (0,104–0,107) ở cả `spawn` và `forkserver`, mã `job_timeout`, không tiến trình con còn lại (yêu cầu ≤ 0,5 s). | **PASS** |
| 4. Phục hồi | `test_after_the_forkserver_was_killed_the_next_job_still_gets_the_right_verdict`: giết server, lượt kế ra đúng kết luận (dựng lại server hoặc `spawn`). | **PASS** |
| 5. Dự phòng và công tắc | Test: mặc định/`spawn`/rỗng/` SPAWN ` → không nạp sympy; `forkserver`/` ForkServer ` → nạp sẵn; đối số thắng biến; `auto`/`fork`/`true`/`1` → `spawn` + cảnh báo; không có `forkserver` → `spawn` + cảnh báo; `start()` lỗi (`OSError`) → lượt đó chạy bằng `spawn` đúng một lần (lần thử lỗi không chạy gì), có cảnh báo, và runner đó không dùng lại server dù server đã sống lại; runner dùng chung của route (`get_runner()`) theo biến môi trường. | **PASS** |
| 6. `ingest.*` luôn `spawn` | `test_with_the_forkserver_other_jobs_still_spawn_and_see_the_current_environment`, `test_a_worker_sees_the_environment_of_the_moment_it_starts`. | **PASS** |
| 7. Hàng đợi và chỗ | `test_a_full_queue_refuses_at_once`, `test_two_jobs_run_at_once_and_a_third_waits_for_a_slot_then_is_refused`: quá `capacity` vẫn `job_busy`, hai chỗ, chỗ thứ ba chờ 1 s rồi `job_busy`. | **PASS** |
| 8. Linux: trần `RLIMIT_AS`/`RLIMIT_CPU` trong con | `test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings[spawn/forkserver]` (chạy `_entry` thật, báo `getrlimit` trong con) **bị bỏ qua ở macOS** (`skipif` kèm lý do: `_entry` chỉ đặt trần trên Linux). Chưa chạy ở Linux. Bộ nhớ của server và của con trên Linux chưa đo. | **CHƯA XÁC MINH, chờ CI Ubuntu. Không đánh PASS.** |
| 9. Hiệu năng | Mục 5 (đo cạnh nhau, ≥ 5 lượt mỗi ô): một lượt giảm 8,1× (≥ 5×); mở Học lạnh 10 câu `f3` trong trình duyệt thật còn 14% (≤ 30%); lượt ấm không chậm hơn (≤ 20 ms). | **PASS** (macOS, tải máy 3–4) |
| 10. Số lượt Cổng toán không đổi; không đụng quy tắc | b3: lạnh `f3` 4/20/40 lượt cho 1/5/10 câu, `f0` 1/5/10, ấm 0 lượt và 0 tiến trình, **giống hệt** ở cả hai nhánh. Danh sách tệp ở mục 10: không có `assessment.py`, `math_spec.py`, `math_worker.py`, `api_contract.json`, `main.py` hay frontend. | **PASS** |

## 4. Quy trình TDD
- Trước đó `jobs.py` chưa có test nào. Test đặc trưng cho `spawn` được viết **trước** khi sửa mã (hạn, giết khi bỏ qua `SIGTERM`, crash, mã lỗi, tiến trình mới mỗi lượt, đúng một lần, hàng đợi, hai chỗ, runner đã đóng, môi trường của `ingest.*`): `test_jobs_runner.py` cùng worker giả ở `tests/job_entries.py` (`report`, `hang`, `stubborn`, `crash`, `sleep`, `limits`). Mục 7 chạy lại phần `spawn` của các test này trên `jobs.py` gốc ở HEAD để chứng minh chúng mô tả hành vi cũ, không phải hành vi mới. Fixture `start` chạy cùng hành vi cho `spawn` và `forkserver`.
- Các lát sau thêm từng hành vi, test trước rồi mới tới mã: `forkserver` cho từng hành vi trên, nạp sẵn, `ingest.*` vẫn `spawn`, công tắc và giá trị lạ, nền tảng thiếu `forkserver`, `start()` lỗi, giết server, server chậm, thoát khi đang khởi động, server không bao giờ trả lời.
- Seam (đã thống nhất ở khảo sát): S1 `JobRunner.run` với thân worker thay được; S2 `verify_claim` trên 40 mệnh đề; S3 `POST /assessment/verify` và toàn bộ test hiện có chạy lại nguyên; S4 test chỉ Linux; S5 benchmark. Chỉ monkeypatch ở biên của thư viện chuẩn để mô phỏng (`forkserver.connect_to_new_process`, `mp.get_all_start_methods`), không đụng hàm nội bộ của `jobs.py` ngoài `_entry` (đúng thân worker giả).

## 5. Benchmark `spawn` so với `forkserver`
**Phương pháp.** Cùng mã, cùng máy (macOS 26.5.2, Apple M1 Pro 8 lõi, Python 3.13.7), hai nhánh chỉ khác `LESSONAI_JOB_START`; **xen kẽ** năm vòng (spawn, forkserver, spawn, …); mỗi ô ≥ 5 lượt lặp độc lập; không gọi LLM (nhà cung cấp giả); tải máy (load average 1/5/15 phút) 3,0/3,8/3,7 ở lượt đo đầu và 4,0/4,3/4,0 ở lượt cuối. `f3` = đáp án + 3 phương án nhiễu công thức (4 lượt Cổng toán mỗi câu), `f0` = phương án nhiễu bằng lời (1 lượt mỗi câu). Lạnh = máy chủ/cache mới; ấm = mở lại ngay. Số liệu: trung vị (nhỏ nhất–lớn nhất).

**b1, một `JobRunner.run` (s), vi đo trong tiến trình.**
| | `spawn` | `forkserver` | tỉ lệ |
|---|---|---|---|
| lượt đầu (forkserver gồm dựng server và nạp sẵn) | 0,247 (0,242–0,248, n=5) | 0,213 (0,212–0,217, n=5) | 1,2× |
| lượt kế tiếp | 0,241 (0,234–0,288, n=40) | 0,030 (0,028–0,033, n=40) | **8,1×** |
| 4 lượt song song trên 2 chỗ | 0,500 (0,495–0,512, n=15) | 0,061 (0,059–0,062, n=15) | 8,2× |
Kết quả sai hoặc bị từ chối: 0/10 lượt đo.

**b3, chuỗi kiểm của Học phía máy chủ (`TestClient`, s).**
| loại | số câu | lạnh `spawn` | lạnh `forkserver` | fork/spawn | ấm `spawn` / `forkserver` (ms) | lượt Cổng toán lạnh |
|---|---|---|---|---|---|---|
| f3 | 1 | 1,00 (0,99–1,01) | 0,33 (0,33–0,36) | 33% | 3 / 3 | 4 |
| f3 | 5 | 4,92 (4,90–4,98) | 0,81 (0,80–0,82) | 16% | 11 / 11 | 20 |
| f3 | 10 | 9,78 (9,76–9,80) | 1,40 (1,40–1,41) | 14% | 21 / 17 | 40 |
| f0 | 1 | 0,27 (0,27–0,28) | 0,24 (0,24–0,26) | 89% | 3 / 3 | 1 |
| f0 | 5 | 1,27 (1,25–1,28) | 0,37 (0,37–0,38) | 29% | 9 / 9 | 5 |
| f0 | 10 | 2,50 (2,49–2,52) | 0,53 (0,53–0,54) | 21% | 19 / 18 | 10 |
Mỗi ô n=5. Lượt ấm: 0 lượt Cổng toán và 0 tiến trình ở cả hai nhánh.

**b2, mở Học trong Chrome thật + `python -m uvicorn` thật (ms tới câu hỏi trả lời được).**
| loại | số câu | lạnh `spawn` | lạnh `forkserver` | fork/spawn | ấm `spawn` / `forkserver` |
|---|---|---|---|---|---|
| f3 | 1 | 1379 (1378–1383) | 159 (157–159) | 12% | 37 / 36 |
| f3 | 5 | 4891 (4887–5411) | 873 (868–889) | 18% | 37 / 36 |
| f3 | 10 | 9937 (9927–9963) | 1375 (1374–1379) | **14%** | 60 / 46 |
| f0 | 1 | 260 (258–359) | 80 (76–81) | 31% | 35 / 35 |
| f0 | 5 | 1369 (1362–1369) | 256 (152–256) | 19% | 33 / 32 |
| f0 | 10 | 2879 (2872–2890) | 360 (353–362) | 13% | 47 / 37 |
Mỗi ô n=5; 0/60 lượt đo hỏng. So với bảng gốc của [hồ sơ khảo sát](self-study-99-survey-2026-12-18.md) (f3 10 câu lạnh 14,5 s ở tải 10–15): cùng thứ tự độ lớn, khác máy tải.

**Lưu ý khi đọc số.**
1. Lượt `forkserver` đầu tiên của một máy chủ không nhanh hơn `spawn` (0,213 s so với 0,247 s) vì phải dựng server và nạp sẵn SymPy (không khởi động trước, theo quyết định 4); từ lượt hai trở đi ≈ 0,03 s. Trong b2 ô lạnh `f3` 1 câu `forkserver` thấp (159 ms) vì server đã chạy từ lúc dựng bài học (bước dựng đó cũng qua Cổng toán); lượt đầu thật sự nằm ở b1 (0,213 s).
2. Với `f0` 1 câu (một lượt Cổng toán) lợi ích nhỏ ở b3 (89%) vì chi phí dựng server nằm trong cùng lượt đó; từ lượt hai trở đi mỗi lượt rẻ hơn 8×.
3. Hai lượt đo **không dùng**, giữ làm bằng chứng: `data_b1_b3/` (script đo có `import` nặng ở đầu tệp nên mọi tiến trình con nạp lại `__main__`, +0,2 s mỗi lượt ở cả hai nhánh; f3 10 câu 17,30 s so với 7,55 s) và `data_b2/` (hỏng 60/60 vì `PROBE_OUT` đường dẫn tương đối; thư mục chạy của Playwright là `app/frontend`). Đã sửa rồi đo lại ra `data_b1_b3_v2/` và `data_b2_v2/`.
4. Đo ở macOS; Linux chưa đo (AC8).

## 6. Đột biến (mutation testing)
Harness `/tmp/mutate_jobs2.py`: mỗi đột biến sửa một chỗ của `jobs.py`, chạy `test_jobs_runner.py -x` trong một nhóm tiến trình riêng (hạn 150 s; không tiến trình nào được sống lâu hơn lượt chạy), rồi khôi phục tệp. Sau đợt cuối, `cmp` xác nhận `jobs.py` trở về đúng bản đã kiểm.
- **Đợt cuối, trên mã và test cuối cùng: 49 đột biến, 44 bị bắt, 5 sống sót; không đột biến nào hết giờ** (`/tmp/reg99/mutation_final.log`). 49 gồm: 10 về hạn, số chỗ, hàng đợi, mã lỗi và dừng tiến trình (hành vi gốc); 31 về chọn cách khởi động (mặc định, đối số và biến môi trường, `strip`/`lower`, giá trị lạ, nền tảng thiếu forkserver), nạp sẵn (không nạp, thiếu `sympy`), phạm vi `math.*`, dự phòng khi `start()` lỗi và khởi động có hạn; 4 về hook thoát; 4 mới (chờ không giới hạn khi thoát, luồng phụ không phải daemon, một lượt timeout làm tắt server, tập các lượt đang khởi động).
- Ba đợt trước đó, trên các bản mã trước, đã chạy 45 đột biến khác nhau. Một đột biến (`helper.join(0)`) làm bộ test treo 600 s và lộ bế tắc khi thoát (mục 2): đã sửa trong mã, có hai test riêng, và đợt cuối thay thế các đợt đó.
- **5 sống sót, đều là việc giải phóng tài nguyên không có hệ quả quan sát được qua giao diện công khai** (CPython giải phóng bằng đếm tham chiếu ngay sau đó; khác biệt chỉ ở thời điểm hoặc ở bộ nhớ):
  1. `pipe not closed on a failed start`: bỏ `close()` tường minh hai đầu ống khi `start()` lỗi.
  2. `late helper does not close the pipe`: luồng phụ không `close()` tường minh hai đầu ống sau khi lượt đã bỏ cuộc.
  3. `late worker stop is terminate only (no close)`: `_stop` không gọi `process.close()`.
  4. `late worker stop skips terminate`: `_stop` bỏ `terminate()`; `kill()` vẫn theo sau 0,5 s nên worker đến muộn vẫn bị dừng, chỉ chậm hơn 0,5 s.
  5. `helper never leaves the in-flight set`: luồng phụ không tự xóa khỏi tập `_starting`. Một đối tượng luồng đã kết thúc ở lại trong tập (hook thoát join nó ngay); muốn bắt phải khẳng định trên tập riêng `_starting`, tôi chọn không gắn test vào chi tiết nội bộ.

## 7. Regression
Chạy từ gốc repo, venv của checkout chính, `GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY=`, `LESSONAI_CONFIG_DIR="$(mktemp -d)"`, `PYTHONPATH=app/backend/src` (cách của AGENTS §6). Không gọi LLM thật.
| Lệnh | Kết quả thật |
|---|---|
| `python -m pytest -c app/backend/pyproject.toml app/backend/tests -m 'not corpus_integration' -q -p no:cacheprovider -rs` (mặc định `spawn`) | **901 passed, 2 skipped, 4 deselected** trong 199,72 s. Trước #99: 853 passed, 4 deselected; thêm 48 test đạt và 2 bỏ qua. |
| cùng lệnh với `LESSONAI_JOB_START=forkserver` | **901 passed, 2 skipped, 4 deselected** trong 153,72 s. |
| `make lint LINT_IMPORTS=<venv chính>/bin/lint-imports` | `Contracts: 1 kept, 0 broken.` |
| `npm --prefix app/frontend test` | 388/388 (`tests 388, pass 388, fail 0`); frontend không đổi trong #99. |
| `npm --prefix app/frontend run build` | đạt (`built in 2.45s`). |
| E2E toàn bộ, mặc định `spawn` | 93 passed, 2 failed (mục 8). |
| E2E toàn bộ, `LESSONAI_JOB_START=forkserver` | 92 passed, 3 failed trong 22,0 phút: hai ca đỏ có sẵn (mục 8) và `self-study-ai-outline.spec.js:62` (15,0 phút, "Test timeout of 45000ms exceeded"). Ca thứ ba trùng lúc máy ngủ: `pmset -g log` ghi `Clamshell Sleep` 06:30:01 (nắp máy đóng) và `Maintenance Sleep` 900 s tới 06:46:20, nên đồng hồ của test chạy bù khi máy dậy. Chạy riêng lại với `LESSONAI_JOB_START=forkserver`: 1 passed (3,9 s). Không chạy lại toàn bộ lần hai. |
Hai test bỏ qua là hai ca Linux của AC8 (`test_jobs_runner.py:301`), kèm lý do: `_entry` đặt trần `RLIMIT_AS`/`RLIMIT_CPU` chỉ trên Linux; chạy ở CI Ubuntu.

**Test đặc trưng `spawn` chạy trên mã gốc.** Đưa `app/backend/src` vào một bản sao ở `/tmp`, thay `jobs.py` bằng bản của HEAD `ac4db30` với đúng một thay đổi (`JobRunner.__init__` nhận và bỏ qua `start=` để dùng chung fixture), rồi chạy riêng 14 test mang nhãn `[spawn…]` của `test_jobs_runner.py`: **13 passed, 1 skipped** (ca Linux) trong 10,3 s, và một plugin pytest in ra `JOBS_PY_USED /tmp/src_head/lessonai/services/jobs.py` để xác nhận pytest nạp đúng bản gốc. Nghĩa là các test này mô tả hành vi cũ chứ không phải hành vi mới.

## 8. Hai ca E2E đỏ có sẵn ở HEAD (không do #99)
Toàn bộ E2E với `jobs.py` mới và mặc định `spawn` (`LESSONAI_CONFIG_DIR="$(mktemp -d)" LESSONAI_TEST_PORT=18080 LESSONAI_TEST_PYTHON=<venv của checkout chính> npm --prefix app/frontend run test:e2e`, chạy một mình, Chrome 159.0.8154.112): **93 passed, 2 failed** trong 6,8 phút. Hai ca đỏ:
- `e2e/self-study-learn.spec.js:122` ("sửa câu thu hồi trạng thái đã kiểm chứng…"): chờ nhãn "Câu trắc nghiệm · đã kiểm bằng máy" trong 25 s sau khi `focus()` vào "Tên Cảnh".
- `e2e/self-study-sources.spec.js:28` ("hình nguồn: đối chiếu điều kiện, mở nguồn gốc, gắn vào Cảnh, học…"): chờ "Hình nguồn chờ đối chiếu lại" sau khi bấm "Đánh dấu hình cần đối chiếu lại".

Cả hai đỏ ổn định khi chạy riêng từng tệp và **đỏ y hệt khi thay `jobs.py` bằng bản gốc của HEAD `ac4db30`** (sau đó đã khôi phục bản mới, kiểm bằng `cmp`). Vì vậy không do #99. Trace Playwright của lượt chạy với `jobs.py` gốc ở HEAD (lưu ở `reports/self-study-99-forkserver-2026-12-18/validation/e2e_traces/`) cho thấy (quan sát, chưa phải nguyên nhân đã xác minh):
- Ca Learn: lượt `POST /assessment/verify` của màn Học được máy chủ trả 200 với `status: "valid"` (≈ 3 s), tức Cổng toán làm đúng việc. Sau "Về workspace" rồi `focus()` vào Cảnh **không có lượt `POST /assessment/verify` thứ hai**; thẻ Cảnh vẫn ghi "có bằng chứng máy đã lưu, chưa kiểm lại với máy chủ (bấm vào Cảnh này để kiểm)". Cùng lúc đó `GET /tasks/<id>/results/<id>` trả 410.
- Ca Sources: `POST /visuals/authorize` trả 409 ngay trước bước đánh dấu, sau đó chữ "Hình nguồn chờ đối chiếu lại" không xuất hiện trong 5 s.
- Ở lượt chạy toàn bộ sau khi sửa #98 (PROGRESS, 95/95) hai ca này đạt. Chưa biết Chrome khi đó là bản nào; nghi lệch thời gian giữa `focus()` của test và lần dựng lại màn workspace, hoặc khác biệt Chrome. Chưa thử.
Không sửa vì ngoài phạm vi (AGENTS §3.1). Cần một vé riêng và người nhận.

**Cập nhật 2026-12-18 (phiên Focused Fix sau, chưa sửa mã):** đã điều tra bằng trace và tái hiện xác định. Cả hai là **lỗi sản phẩm do #98**, không phải lỗi test: ca Learn mất sự kiện mở Cảnh trong khoảng ≈ 16 ms trước khi bộ kiểm có mặt (đúng với giả thuyết "lệch thời gian giữa `focus()` và lần dựng lại workspace" ở trên); ca Sources do chữ "Căn cứ đáp án" co từ 2 dòng xuống 1 dòng khi mở Cảnh làm nút dịch 19,5 px giữa nhấn và thả (giả thuyết "khác biệt Chrome" bị loại: Chrome 159 và Chromium 156 cùng đỏ). Chi tiết, bản sửa thử và đề xuất: [bản bàn giao tiếp theo](self-study-99-followup-2026-12-18.md) mục 1.

## 9. Hạn chế, rủi ro và quyết định cần chủ dự án
**Chưa xác minh (chờ CI Ubuntu).**
1. **AC8.** Hai ca `test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings[spawn|forkserver]` bị bỏ qua ở macOS (lý do ghi cạnh test) và tự chạy khi CI Ubuntu chạy `make test-backend`; phần này không cần sửa workflow. Chúng chỉ kiểm giá trị `getrlimit` trong con. Còn phải xem trên Linux: một con fork từ server thừa kế không gian địa chỉ đã nạp SymPy của server, mà `_entry` đặt `RLIMIT_AS` 1,5 GiB, nên một lượt `math.*` thật qua forkserver phải xong dưới trần đó (đã có `test_a_math_job_returns_the_workers_verdict[forkserver]`, chạy cùng đợt) và cần số đo RSS/VM của server và của con.
2. **Bộ nhớ** (đo bằng `ps` ở macOS, chỉ để định cỡ; Linux chưa đo): server nạp sẵn SymPy ≈ 55 MiB RSS và ở lại suốt đời ứng dụng; một lượt fork (đo trên worker giả `sleep`) ≈ 19 MiB RSS riêng, phần còn lại dùng chung copy-on-write; một lượt `spawn` có `import sympy` ≈ 53 MiB RSS mỗi lượt. Với hai chỗ chạy cùng lúc, đỉnh ước tính ≈ 93 MiB (55 + 2×19) so với ≈ 106 MiB (2×53), nhưng forkserver giữ 55 MiB cả lúc rảnh.
3. **Đổi mặc định** chỉ xét sau khi (1) đạt. `auto` chưa tồn tại: hiện là giá trị lạ → `spawn` kèm cảnh báo (có test; test đó phải đổi khi `auto` ra đời).

**Hạn chế đã biết, quyết định không xử lý trong phiên này.**
4. **Server không bao giờ trả lời** (mô phỏng bằng `connect_to_new_process` ngủ 60 s; chưa gặp thật). Mỗi lượt `job_timeout` đúng hạn (đo 0,30–0,31 s với hạn 0,3 s) và không dự phòng `spawn` (quyết định 6; *[đính chính 2026-12-19: đúng với chính lượt đã bỏ cuộc. Từ cổng "lượt khởi động bỏ dở chưa được trả lời" của bản sau, các lượt `math.*` mới sang `spawn` trong lúc server chưa trả lời, xem [bản bàn giao stall-fix](self-study-99-stall-fix-2026-12-18.md)]*). Mỗi lượt đã bỏ cuộc để lại **1 luồng nền và 2 descriptor** cho tới khi server trả lời hoặc tiến trình thoát (đo: 6 lượt → 6 luồng, 12 descriptor). **[Đính chính 2026-12-18: số 2 descriptor là số mô phỏng và sai. Đo bằng server thật bị `SIGSTOP` trên macOS là 7 descriptor (6 đầu ống + 1 socket) mỗi lượt bỏ cuộc, cạn descriptor thì mọi lượt ra `OSError` thô và tiến trình không thoát được; xem [bản bàn giao tiếp theo](self-study-99-followup-2026-12-18.md) mục 2.1.]** Tiến trình vẫn thoát trong ≈ 2 s nhờ `_settle_starts` (đo: 6 lượt 1,9 s + thoát ≈ 2 s = 3,9 s cả lần chạy). Chưa có bộ ngắt mạch; đó là quyết định thiết kế riêng (AGENTS §9 "Ask first").
5. **Server chết giữa lúc bắt tay:** một worker đã fork có thể mồ côi chờ dữ liệu; `RLIMIT_CPU` (20 s, chỉ Linux) không giới hạn thời gian chờ không dùng CPU. Suy từ mã, chưa tái hiện. *[Đính chính 2026-12-19: đã tái hiện (macOS, server thật có lỗi chèn vào) và nặng hơn dự đoán. Worker đã fork không "chờ dữ liệu": dữ liệu được ghi cho nó trước khi client đọc pid, nên nó **chạy xong job**; `start()` ném `EOFError` và `_launch` chạy lại **cùng lượt** bằng `spawn` (job bắt đầu hai lần, kết quả đúng của worker thứ hai), forkserver bị hạ vĩnh viễn kèm cảnh báo "could not start a job" sai sự thật, và con mồ côi (ppid 1, không được theo dõi) giữ tiến trình chủ không thoát tới khi nó tự hết (5,6 s với con 6 s; > 11,2 s với con 30 s). Không rò descriptor hay luồng. Chi tiết và bảng 11 kịch bản (của mã trước sửa): [bản bàn giao review-fixes](self-study-99-review-fixes-2026-12-19.md) mục 5.] *[Cập nhật cùng ngày: phần chạy hai lần đã sửa ở `7db20d1` (`job_crashed`, không chạy lại, không hạ forkserver); con mồ côi vẫn còn, đo lại sau sửa: [bản bàn giao C3-fix](self-study-99-c3-fix-2026-12-19.md).]*
6. **Môi trường của con** là môi trường lúc server khởi động (lý do `ingest.*` luôn `spawn`). Nếu sau này worker `math.*` đọc cấu hình từ biến môi trường đổi theo thời gian, cần khởi động lại server.
7. **Lượt `math.*` đầu tiên** của tiến trình không nhanh hơn `spawn` (≈ 0,21 s; không khởi động trước, quyết định 4).
8. `set_forkserver_preload` là toàn cục của `multiprocessing` trong tiến trình; hiện chỉ `jobs.py` dùng forkserver.
9. Chạy bằng script có `import` nặng ở đầu tệp (không phải `python -m uvicorn`) khiến mọi tiến trình con nạp lại `__main__` dù cách khởi động nào (+0,2 s mỗi lượt ở cả hai nhánh); đã ghi ở AGENTS §10.
10. Windows không có `forkserver`: dùng `spawn` kèm cảnh báo (có test mô phỏng; chưa chạy ở Windows thật).
11. Vài test có biên thời gian (hạn 1 s trong [0,95; 1,8) s; server chậm < 1 s; thoát < 10 s). Nếu CI chậm làm đỏ giả thì nới biên kèm lý do, không bỏ test.

**Cần quyết định của chủ dự án.** (a) Chạy CI Ubuntu, xem hai ca Linux và đo bộ nhớ trước khi cân nhắc đổi mặc định (`auto`). (b) Có thêm bộ ngắt mạch cho server không trả lời không (đã khảo sát 2026-12-18, đề xuất cổng "khởi động đã bỏ chưa được trả lời", chờ duyệt: bản bàn giao tiếp theo, mục 2 và 3). (c) Giao việc điều tra hai ca E2E đỏ có sẵn (mục 8; đã điều tra 2026-12-18, kết luận ở mục 8 trên và bản bàn giao tiếp theo, mục 1).

**Không làm (đúng phạm vi):** khởi động trước server, gom lượt, cache bền, `auto`, sửa workflow CI, đổi route/API/schema/quy tắc Toán, đóng hay ký bất kỳ mốc nào.

## 10. Tệp thay đổi và commit
11 tệp (trần 15), tất cả thêm theo tên, không `git add -A`:
- **Mã sản phẩm (1):** `app/backend/src/lessonai/services/jobs.py` (+130/−5).
- **Test (3, mới):** `app/backend/tests/job_entries.py`, `app/backend/tests/test_jobs_runner.py`, `app/backend/tests/test_math_gate_start_methods.py`.
- **Tài liệu (7):** `AGENTS.md` (§5, §7, §10), `docs/architecture/repository.md`, `docs/architecture/self-study-mvp-acceptance.md`, `infra/env.example`, `project-management/PROGRESS.md`, `project-management/handoffs/self-study-99-forkserver-2026-12-18.md` (mới), `project-management/handoffs/self-study-99-survey-2026-12-18.md`.

Không đổi: `assessment.py`, `math_spec.py`, `math_worker.py`, `main.py`, `api_contract.json`, frontend, workflow CI, dependency, `.gitignore`.

Commit (chưa push): `60baba2` `feat(jobs): forkserver nạp sẵn SymPy cho tác vụ math.* (tùy chọn LESSONAI_JOB_START, mặc định spawn) (#99)` (mã và test), rồi commit tài liệu kế tiếp. Các commit này không có dòng `Co-Authored-By` theo ghi nhớ của chủ dự án; một số commit trước đó trên nhánh có.

## Bằng chứng
`reports/self-study-99-forkserver-2026-12-18/` (git-ignored): `b1_micro.py`, `b3_sequence.py`, `b4_deadline.py`, `run_b1_b3.py`, `run_b2.py`, `zz-probe99.spec.js` (sao chép tạm vào `app/frontend/e2e/` khi chạy rồi xóa), `analyze.py`, `environment.txt`, `data_b1_b3_v2/`, `data_b2_v2/`, `data_b4/`, nhật ký chạy; hai thư mục `data_b1_b3/` và `data_b2/` là lượt đo hỏng, không dùng (mục 5, lưu ý 3).
`.../validation/` (mới): đợt đột biến cuối (`mutate_jobs2.py`, `jobs_muts_final.json`, `mutation_final.log`), các kiểm tra cuối (`final99.sh`, `final99_0…6_*.log`: trạng thái `cmp`, rò rỉ khi server không trả lời, bộ nhớ, test `spawn` trên mã gốc, hai lượt backend, lint), E2E (`e2e_spawn.log`, `e2e_forkserver.log`, `e2e_fork99.sh`) và `e2e_traces/` (mạng của hai ca đỏ có sẵn ở HEAD, request/response `assessment/verify`, nhật ký ngủ của máy).
