# Focused Fix cuối: sửa hai ca E2E đỏ (#98) và chặn forkserver không phản hồi (#99) (2026-12-18)

Nhánh `feature/self-study-mvp`, chưa push. Chủ dự án duyệt D1–D7 trên [bản đề xuất](self-study-99-followup-2026-12-18.md) (điều tra, số đo, phương án O1–O9). Tuần tự, không subagent, không LLM thật, không dependency, không push hoặc merge, không đổi workflow, `api_contract.json`, route, schema, quy tắc Toán. Mặc định vẫn `spawn`.

**Kết luận.** Mã, test và regression xong trên macOS: G1–G6 và J1–J10 đạt (bảng 2; số của bộ đầy đủ, E2E toàn bộ và đột biến ở mục 4). L1–L3 **chưa xác minh được** (cần Linux/CI; công cụ đã vào `scripts/quality/`). Rà soát là **tự rà soát tại chỗ** theo hai trục Standards và Spec (không subagent, theo yêu cầu), chưa có review độc lập. **M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING; #76 chưa ký; AC8 CHƯA XÁC MINH.**

## 1. Commit (không trailer Co-Authored-By, theo ghi chú của chủ dự án)
| Commit | Nội dung |
|---|---|
| `4db8829` | `fix(self-study)`: `openedRef`/`checkerRef` trong `useMachineChecks`, `.ss-note .ss-basis { min-height: 3em }`, spec mới `e2e/self-study-scene-open.spec.js` (D1) |
| `a9e85f2` | `fix(jobs)`: cổng "lượt khởi động bỏ dở chưa được trả lời" (ngưỡng 1) và dừng server không phản hồi lúc thoát (D2, D3); `test_jobs_runner.py`, `test_jobs_stalled_forkserver.py` mới |
| `ffb45cb` | `chore(scripts)`: `ac8_report.py`, `job_memory_probe.py` (D5) |
| `0831096` | `docs`: AGENTS.md §5 và §10, `infra/env.example`, PROGRESS.md, bản này (bản đầu) |
| `5cad57e` | `test(jobs)`: lượt khởi động bỏ dở mà thất bại (server chết) cũng đóng cổng (J3) |
| `f7268b9` | `test(jobs)`: ca an toàn pid giữ một tiến trình con sống, nếu không pid 0 và −1 qua test vì lý do sai (phát hiện bằng đột biến, mục 4) |
| `e590a88` | `docs(jobs)`: chỉ đổi docstring của `_our_forkserver` |
| (commit tài liệu cuối) | bản này và PROGRESS.md với số liệu regression, đột biến |

Tệp đổi (12 tệp khác nhau so với `aa0c025`, trần 15): `SelfStudyScenes.jsx`, `selfStudy.css`, `e2e/self-study-scene-open.spec.js` (mới), `services/jobs.py`, `tests/test_jobs_runner.py`, `tests/test_jobs_stalled_forkserver.py` (mới), `scripts/quality/ac8_report.py` (mới), `scripts/quality/job_memory_probe.py` (mới), `AGENTS.md`, `infra/env.example`, `PROGRESS.md`, bản này (mới). `job_entries.py` không cần đổi.

## 2. Acceptance Criteria → test → bằng chứng (macOS, Python 3.13.7, Chrome 159.0.8154.112 và Chromium 156 đi kèm Playwright 1.64.1)
| AC | Test (seam) | Trước khi sửa (HEAD) | Sau khi sửa |
|---|---|---|---|
| G1 mở Cảnh trong cùng tác vụ với commit không bị mất; máy chủ được hỏi đúng một lần; nhãn chỉ khi `valid` | `self-study-scene-open.spec.js` ca 1 (S1) | đỏ: nhãn không hiện sau 25 s (29,8 s) | xanh 4,3 s; ×5: 5/5 Chrome, 5/5 Chromium |
| G2 `self-study-learn.spec.js:122` không đổi spec | tệp gốc, không sửa | đỏ (điều tra) | 5/5 Chrome, 5/5 Chromium |
| G3 mở Cảnh không đổi chiều cao "Căn cứ đáp án" ở 800/1440/1920 px | spec mới, 3 ca | đỏ: 19,5 px thay vì 39 ở cả ba | xanh; ×5 hai trình duyệt |
| G4 lần nhấn đầu vào nút của Cảnh chưa mở không bị mất | spec mới, 3 vị trí (≈400 là đáy vùng cuộn nên nút bị kẹp, 700, 940 px) | đỏ: nút dịch 0,5 / 19,5 / 19,5 px; ở 700 và 940 lần nhấn đầu rơi vào `LI` ("Hình nguồn chờ đối chiếu lại" không hiện) | xanh; ×5 hai trình duyệt |
| G5 `self-study-sources.spec.js:28` không đổi spec | tệp gốc, không sửa | đỏ (điều tra) | 5/5 Chrome, 5/5 Chromium |
| G6 không đổi gì khác | `npm test`, build, E2E toàn bộ | — | `npm test` 388/388, build đạt, E2E toàn bộ 102 passed (mục 4) |
| J1 lượt `math.*` kế không chờ server, ra đúng kết quả qua `spawn`; lượt đã timeout không chạy lại | `test_while_a_start_the_job_gave_up_on_is_unanswered_…` (S2) | đỏ: lượt kế chờ hết hạn `job_timeout` | xanh |
| J2 tồn đọng có trần (kể cả nhiều yêu cầu đồng thời, nhiều runner) | `test_a_silent_server_leaves_one_start_behind_…`, `test_many_math_jobs_at_once_…` (12 luồng), `test_the_gate_belongs_to_the_server_…` (S2) | đỏ | xanh: 1 luồng, ≤ 2 descriptor, 1 yêu cầu tới server, mọi kết quả có cấu trúc |
| J3 tự lành | `test_when_the_server_answers_…`, `test_a_start_that_fails_after_the_job_gave_up_closes_the_gate_too` (server chết sau khi lượt bỏ cuộc) và ca đặc trưng `…slow_to_answer…` (S2) | đỏ | xanh |
| J4 ingest và mọi ca đặc trưng không đổi khi cổng mở | 12 ca đặc trưng chạy thêm ở biến thể fixture `forkserver-while-unanswered`; `test_while_a_start_is_unanswered_other_jobs_spawn_…` (S2/S5) | 9 đỏ (cần cổng), 3 biến thể và ca ingest xanh | xanh |
| J5 `RLIMIT_NOFILE` thấp (64), server thật bị `SIGSTOP`, 30 lượt | `test_thirty_math_jobs_against_a_stopped_server_…` (S3) | đỏ (`OSError` thô từ lượt 9) | xanh: lượt 1 `job_timeout`, 29 lượt `verified`, server dùng lại sau `SIGCONT` |
| J6 thoát ≤ 10 s, server dừng bị gỡ; server đã trả lời thì không bị giết | `test_leaving_with_an_unanswered_start_…`, `test_a_server_that_answered_before_the_process_left_is_not_stopped` (S3) | ca 1 đỏ (treo > 20 s); ca 2 xanh (chưa có gì để giết) | xanh |
| J7 một cảnh báo mỗi lần cổng mở, một dòng thông tin khi đóng | `test_the_gate_is_warned_about_once_per_opening_…` (S2) | đỏ | xanh |
| J8 `spawn` mặc định không đổi | `test_in_spawn_mode_nothing_consults_the_gate_…` và các ca `LESSONAI_JOB_START` có sẵn (S2/S5) | xanh (đặc trưng) | xanh; đột biến M13 (spawn hỏi cổng) bị bắt, mục 4 |
| J9 hợp đồng với thư viện chuẩn và an toàn pid (D3) | `test_the_standard_library_still_keeps_…` + 11 ca `_our_forkserver` (S4) | đỏ | xanh; bản thô (đọc thẳng thuộc tính rồi `SIGKILL`) đỏ ở 10 ca: để lọt pid 0, 1, −1, `True`, chuỗi, số thực, chính tiến trình, tiến trình cha, pid đã dọn, và thuộc tính bị xóa |
| J10 không đổi hợp đồng ngoài | `make lint`: 1 kept, 0 broken; import `jobs.py` không khởi động tiến trình; 12 tệp | — | đạt |
| L1 CI Ubuntu chạy AC8, `ac8_report.py` thoát 0 | `scripts/quality/ac8_report.py backend-tests.xml` | — | **KHÔNG XÁC MINH ĐƯỢC ở đây** (không push, không có Linux); trên junit macOS: R1, R2 `skipped` → thoát 3 |
| L2 đo bộ nhớ trên Ubuntu | `scripts/quality/job_memory_probe.py` | — | **CHƯA ĐO**; macOS (`ps`, RSS đếm trùng): `spawn` 2 worker ≈ 121,6 MiB; `forkserver` 2 worker + server ≈ 130,1 (server 56,0) |
| L3 đo lại số Linux | J2, J5, J6 nằm sẵn trong bộ test nên CI Ubuntu sẽ chạy; `ac8_report.py` in trạng thái của chúng | — | **CHƯA XÁC MINH**; mặc định vẫn `spawn`, `auto` chưa tồn tại |

**Red trên HEAD.** Hai tệp test backend mới đặt trên bản sao `jobs.py` ở HEAD (`git archive`): **30 failed, 51 passed, 3 skipped** (147,8 s; lần đo cuối, với các test hiện tại gồm ca khởi động muộn thất bại của `5cad57e`; lần đo đầu trước hai commit test cuối là 29 failed, 51 passed, 3 skipped trong 143,7 s). `jobs.py` ở bản sao này giống hệt `aa0c025`. Các ca an toàn pid đỏ vì HEAD chưa có `_our_forkserver`. 51 ca xanh gồm các ca có sẵn (spawn, forkserver), 3 biến thể không cần cổng, ca ingest (J4), ca spawn (J8) và ca "server đã trả lời không bị giết" (J6b); chúng được chứng minh bằng đột biến ở mục 4, không bằng đỏ trên HEAD.

**Ca đặc trưng đổi (D2, đã duyệt).** `test_a_forkserver_that_is_slow_to_answer_cannot_hold_a_job_past_its_deadline_and_is_not_given_up_on`: dòng `sympy_loaded is True` chuyển xuống **sau khi** lượt khởi động bỏ dở xong (trong lúc nó còn treo, lượt `math.*` giờ dùng `spawn`, là chủ ý của cổng). Mọi assert khác giữ nguyên, kể cả `assert not caplog.records`; ca vẫn xanh trên HEAD trước khi cài cổng.

## 3. Thiết kế đã chốt và điều đáng biết
- **Cổng** (`jobs._unanswered`, `_server_is_silent`, `_count_unanswered`): mức module (forkserver là singleton của tiến trình), ngưỡng 1, không đồng hồ. Mở khi một lượt bỏ cuộc; đóng khi chính lượt khởi động ấy hoàn tất (có worker hoặc lỗi), trong `finally` để bộ đếm luôn giảm. Cảnh báo ghi ở lượt đầu bị chuyển sang `spawn` (không ghi lúc mở) để giữ `assert not caplog.records` của ca đặc trưng; dòng thông tin chỉ khi cảnh báo đã ghi. Hai runner cùng lúc gọi server trước khi cái nào bỏ cuộc vẫn có thể để lại hai lượt (cổng không khóa chéo runner); ứng dụng chỉ có một runner chung.
- **Dừng lúc thoát** (`_our_forkserver`, `_settle_starts`): sau 2 s kiên nhẫn, nếu còn luồng khởi động sống thì `SIGKILL` server, chỉ khi `_forkserver_pid` là `int` > 1, khác tiến trình này và `os.waitpid(pid, WNOHANG)` trả `(0, 0)` (chỉ con đang chạy của chính tiến trình mới qua; pid lạ, đã dọn hay tiến trình cha đều bị hệ điều hành từ chối). Mọi ngoại lệ → không làm gì. Kèm cảnh báo có pid. Ca "zombie chưa dọn" không bị giết (không còn gì để dừng).
- **Test an toàn pid không bao giờ gửi tín hiệu**: `_our_forkserver` chỉ trả pid; việc `SIGKILL` thật chỉ chạy ở tiến trình con có phiên riêng (J6). Lý do: một bản cài thô gửi `os.kill(-1, SIGKILL)` sẽ giết mọi tiến trình của người dùng, không thể che bằng tiến trình con.
- **Giới hạn đã biết.** Server đang khởi động nguội mà quá 2 s lúc thoát cũng bị dừng (chỉ khi tiến trình đang thoát; vô hại). Mọi số tồn đọng tuyệt đối (7 descriptor) là của macOS; Linux dự kiến ≈ 4 (chưa đo).

## 4. Lệnh đã chạy, kết quả thật, và điều chưa làm
Tuần tự, mỗi lần `caffeinate -dims`; backend với `GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LESSONAI_CONFIG_DIR=<tmp>`, venv của checkout chính.
| Lệnh | Kết quả |
|---|---|
| E2E spec mới, mã chưa sửa (hai lần, lần hai với assertion cuối) | 7 failed / 7 failed |
| E2E spec mới sau sửa | 7 passed (29,4 s); `--repeat-each=5` Chrome hệ thống 35 passed (2,2 phút); Chromium đi kèm cùng hai spec gốc 45 passed (2,8 phút) |
| Hai spec gốc `--repeat-each=5` Chrome hệ thống | 10 passed (49,4 s) |
| `pytest app/backend/tests/test_jobs_runner.py app/backend/tests/test_jobs_stalled_forkserver.py app/backend/tests/test_math_gate_start_methods.py` (lần cuối, trên HEAD `e590a88`) | 84 passed, 3 skipped (ca Linux ×3) trong 68,6 s |
| `make lint LINT_IMPORTS=<venv>/bin/lint-imports` (lần cuối, trên HEAD `e590a88`) | 1 kept, 0 broken |
| `scripts/quality/ac8_report.py` trên junit tổng hợp đạt / hỏng / junit macOS thật | thoát 0 / 1 / 3 |
| `scripts/quality/job_memory_probe.py --workers 2 --hold 2.0` (2 lần) | cả hai: mọi lượt `verified`, 2 worker được đo cả hai cách |
| `npm --prefix app/frontend test` | 388 tests, 388 pass, 0 fail (22,8 s); không đổi so với trước phiên (spec mới là E2E) |
| `npm --prefix app/frontend run build` | đạt (2,56 s); cảnh báo chunk > 500 kB đã có từ trước |
| Backend đầy đủ, cách của AGENTS §6: `pytest -c app/backend/pyproject.toml app/backend/tests -m 'not corpus_integration'`, mặc định `spawn` | **937 passed, 3 skipped, 4 deselected** trong 232,3 s (trước phiên: 901 passed, 2 skipped; ca bỏ qua thứ ba là biến thể fixture mới của ca Linux). Chạy trên mã trước `e590a88` (chỉ docstring); ba tệp jobs và lint đã chạy lại sau đó |
| Cùng lệnh với `LESSONAI_JOB_START=forkserver` | **937 passed, 3 skipped, 4 deselected** trong 185,3 s |
| E2E toàn bộ, sau `npm run build`: `LESSONAI_CONFIG_DIR=<tmp> LESSONAI_TEST_PORT=18080 LESSONAI_TEST_PYTHON=<venv python> npm --prefix app/frontend run test:e2e` | **102 passed**, 0 failed, 0 flaky trong 7,4 phút (trước phiên: 93 passed + 2 failed; thêm 7 ca của spec mới). Hai spec gốc `self-study-learn.spec.js:122` và `self-study-sources.spec.js:28` nằm trong 102 |
| `pmset -g log` (sự kiện `Sleep`, `Wake`, `DarkWake`) | sự kiện cuối cùng của ngày là 11:27:54, trước mọi lượt đo (đầu tiên ≈ 12:05); không có sự kiện nào đến 14:32. Mọi lượt chạy nặng đều bọc trong `caffeinate -dims`, tuần tự (không chạy song song hai bộ) |

**Đột biến (tự chạy, script nằm ngoài kho).** Trên một bản sao của `jobs.py`: mỗi đột biến thay đúng một đoạn, chạy các test nhắm mục tiêu với `-x`, rồi khôi phục. 16 đột biến, **13 bị bắt, 3 sống sót**.
| # | Đột biến | Kết quả | Test bắt |
|---|---|---|---|
| M1 | cổng không bao giờ mở | bắt | `test_while_a_start_the_job_gave_up_on_is_unanswered_…` |
| M2 | cổng không bao giờ đóng | bắt | ca đặc trưng `…slow_to_answer…` |
| M3 | cổng chỉ đóng sau khi có worker (không đóng khi lượt muộn thất bại) | bắt | `test_a_start_that_fails_after_the_job_gave_up_closes_the_gate_too` |
| M4 | ngưỡng 2 thay vì 1 | bắt | `test_while_a_start_the_job_gave_up_on_is_unanswered_…` |
| M5 | cảnh báo ở mọi lượt bị chuyển sang `spawn` | bắt | `test_the_gate_is_warned_about_once_per_opening_…` |
| M6 | không ghi dòng thông tin khi cổng đóng | bắt | cùng ca |
| M7 | lúc thoát không bao giờ dừng server | bắt (20,2 s) | `test_leaving_with_an_unanswered_start_on_a_stopped_server_…` |
| M8 | không chứng minh pid là con của tiến trình | bắt | `test_a_pid_that_cannot_be_the_servers_…[its-parent]` |
| M9 | cho pid 0 qua | bắt (sau `f7268b9`) | `…[zero]` |
| M9b | cho pid âm qua | bắt (sau `f7268b9`) | `…[minus-one]` |
| M9c | cho pid 1 qua | **sống sót** | — |
| M10 | `isinstance(pid, int)` thay cho `type(pid) is int` (nhận cả lớp con của `int`, kể cả `bool`) | **sống sót** | — (không với tới được từ stdlib, xem đính chính dưới bảng) |
| M11 | cho pid của chính tiến trình qua | **sống sót** | — |
| M12 | dừng server dù mọi lượt khởi động đã được trả lời | bắt | `test_a_server_that_answered_before_the_process_left_is_not_stopped` |
| M13 | chế độ `spawn` cũng hỏi cổng | bắt | `test_in_spawn_mode_nothing_consults_the_gate_…` |
| M14 | `ingest.*` cũng đi qua forkserver | bắt | `test_with_the_forkserver_other_jobs_still_spawn_…` |

- **Điểm yếu tìm ra và đã sửa (`f7268b9`).** Vòng đầu (14 đột biến), "cho pid 0 và 1 qua" sống sót. Nguyên nhân: tiến trình test không có tiến trình con nào, nên `os.waitpid(0, WNOHANG)` và `os.waitpid(-1, WNOHANG)` luôn ném `ChildProcessError`: các ca pid 0 và −1 xanh vì `waitpid` từ chối, không vì chốt chặn mà tên ca nói tới. Fixture `claims` nay giữ một tiến trình con đang sống (dọn ở teardown), nên `waitpid` với 0 hoặc −1 trả `(0, 0)` và chỉ chốt chặn khoảng giá trị giữ chúng ra ngoài; chạy lại thì M9 và M9b bị bắt. Chốt chặn pid 1 được tách thành M9c.
- **Ba đột biến sống sót: hai tương đương, một không với tới được từ stdlib.** *[Đính chính 2026-12-19 sau review `aa0c025..b950d86`: bản đầu gọi cả ba là "tương đương"; với M10 thì chưa đủ căn cứ.]*
  - **M9c và M11 tương đương.** Pid 1 và pid của chính tiến trình không bao giờ là con của nó, nên `os.waitpid(1, WNOHANG)` và `os.waitpid(os.getpid(), WNOHANG)` đều ném `ChildProcessError` (`ECHILD`); đo lại ở review và ở phiên đính chính trên Python 3.13.7, macOS. Chốt chặn `<= 1` / `== os.getpid()` và `waitpid` cho cùng kết quả với mọi pid mà một tiến trình có thể gặp, và chỉ việc gửi tín hiệu thật mới phân biệt được, điều test không bao giờ làm (mục 3).
  - **M10 không tương đương.** Đột biến thật là `isinstance(pid, int)` thay cho `type(pid) is int`, không chỉ "nhận `bool`". Với `bool` thì chốt chặn `<= 1` vẫn loại (`True` và `False` bằng 1 và 0), đúng như bản đầu nói. Nhưng một lớp con của `int` có giá trị lớn hơn 1 qua được chốt kiểu: với `class P(int)`, `type(P(4242)) is int` là `False` còn `isinstance(P(4242), int)` là `True`, và `P(4242) > 1`. Nó vẫn **không với tới được từ stdlib**: `_forkserver_pid` do `ensure_running` gán từ trị trả về của `util.spawnv_passfds`, luôn là `int` thuần. Vì vậy không thêm test, nhưng lý do là "không với tới được", không phải "hai mã cho cùng kết quả".
  - Giữ cả hai lớp (phòng thủ nhiều tầng) và không viết test giả để "giết" chúng.

**Tự rà soát tại chỗ (không subagent, theo yêu cầu; chưa có review độc lập).**
- **Standards (AGENTS.md).** `import signal` đúng nhóm thư viện chuẩn; không đụng `sys.path`; không `eval`; layering `make lint` 1 kept, 0 broken; không thêm dependency, workflow, route, schema, `api_contract.json`; thông báo log cùng ngôn ngữ với các dòng log có sẵn của `jobs.py`; số chỗ (2), hàng đợi (10), hạn (5 s) và mã lỗi của `JobRunner` không đổi (AGENTS §9 "Ask first" cho `jobs.py`: chỉ đổi hành vi đã được D2/D3 duyệt, không đổi giới hạn). Ca bỏ qua có lý do viết cạnh. `git add` theo tên tệp, một chủ đề một commit, không `Co-Authored-By`.
- **Khóa.** `gate` (khóa của một lượt khởi động) và `_starting_lock` chỉ lồng nhau theo một thứ tự: luồng chính giữ `gate` rồi xin `_starting_lock` khi mở cổng; luồng phụ không bao giờ giữ `_starting_lock` rồi xin `gate`, nên không có đảo thứ tự. Bộ đếm tăng đúng một lần khi `gave_up` được đặt và giảm đúng một lần trong `finally` của luồng phụ (có worker hay lỗi đều đóng), nên không rò và không âm.
- **Spec.** Bảng 2 ánh xạ 19 AC sang test và bằng chứng; L1–L3 ghi đúng là chưa xác minh được. Rà soát không tìm ra điều cần sửa mã; chỉ sửa docstring của `_our_forkserver` (`e590a88`) cho đúng việc `waitpid` cũng dọn server đã thoát.

**Không chạy / không xác minh được.** Linux và CI Ubuntu (L1–L3; AC8 vẫn CHƯA XÁC MINH), `vite dev` (StrictMode: effect chạy hai lần; `openedRef` được thiết kế để chịu được, nhưng chưa quan sát), Docker, cửa sổ hẹp hơn 800 px (G3 chỉ phủ 800/1440/1920 px), bộ nhớ của server trên Linux, E2E trong CI (D6, phiên riêng).

## 5. Quyết định D1–D7 và việc để lại
- **D1, D2, D3, D5:** thực hiện như trên. **D4 (backlog, không làm):** (O6) `run()` giữ `self._lock` suốt `_launch`, nên lượt `math.*` đang chờ server làm lượt khác (kể cả `ingest.*`) chờ tối đa một hạn ở lần bỏ cuộc đầu; (O7) `OSError(EMFILE)` do hết descriptor vì lý do khác vẫn hạ forkserver vĩnh viễn và ra lỗi thô thay vì mã tác vụ. **D6:** đưa E2E vào CI là phiên riêng (cần quyền sửa workflow); hiện lưới an toàn của #98 chỉ cục bộ. **D7:** xem mục 6.
- Phát hiện ngoài phạm vi: các commit `ac4db30`, `82a47b6`, `57738de`, `ce76a8d`, `93267f1`, `ccd868a`, `c0b865c` mang trailer `Co-Authored-By` trái ghi chú của chủ dự án; không viết lại lịch sử (bị cấm).
- Quyết định cần con người: đẩy nhánh để CI Ubuntu chạy AC8 và J2/J5/J6 (L1, L3); ngưỡng bộ nhớ trước khi xét `auto` (L2); hai việc ngoài phạm vi trên.

## 6. D7: vé
Đã đăng một bình luận theo dõi lên #98 và một lên #99 (nội dung: nguyên nhân, commit cục bộ, bằng chứng, việc còn lại; không đổi nhãn hay trạng thái vé, không nêu thông tin cá nhân). Cả hai vé vẫn mở ở Backlog (nhãn `bug`/`ready-for-agent` và `enhancement`/`needs-triage`), đã liên kết với phiên làm việc. Chưa đóng vì chưa push và chưa được review; commit nêu trong bình luận là commit cục bộ.
