# C3: sửa đường `EOFError` của forkserver, `job_crashed` thay cho chạy lại cùng lượt (2026-12-19)

> HEAD trước phiên `7f9c567`, nhánh `feature/self-study-mvp`, **chưa push**. Một phiên, tuần tự: không subagent, không worktree, không dependency, không LLM thật, không đổi workflow CI, `api_contract.json`, route, schema hay quy tắc Toán. Mặc định vẫn `spawn`; `auto` chưa tồn tại.
> **Con mồ côi (worker đã fork khi server chết) KHÔNG được giải quyết**: đo lại sau sửa bằng server thật, vẫn còn nguyên (mục 5). Sửa chỉ chấm dứt việc **chạy lại cùng lượt** và cảnh báo sai.
> **M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING; #76 chưa ký; AC8 vẫn CHƯA XÁC MINH** (cần CI Ubuntu, tức chủ dự án đẩy nhánh).
> Phạm vi do chủ dự án duyệt theo kết quả probe ở [bản bàn giao review-fixes](self-study-99-review-fixes-2026-12-19.md) mục 5. **Giữ trong backlog, không làm:** hạn bên trong worker, `auto`, C2/O6, O7.

## 1. Commit (không trailer Co-Authored-By, theo ghi nhớ của chủ dự án)
| Commit | Nội dung |
|---|---|
| `7db20d1` | `fix(jobs)`: `_launch` bắt riêng `EOFError` và trả `job_crashed`; `test_jobs_server_death.py` (7 ca), `forkserver_faults.py`, `job_entries.report_unless_abandoned` |
| (commit tài liệu) | bản này, PROGRESS.md, AGENTS.md §10, con trỏ ở hai bản bàn giao cũ |

## 2. Thay đổi ở mã
`app/backend/src/lessonai/services/jobs.py`, `JobRunner._launch` (nhánh forkserver), **một mệnh đề thêm trước `except Exception`**, hai chú thích sửa:
```python
except EOFError as error:
    # The server died after it forked the worker and before it said so (its pid is the last thing the client reads): the worker has its data and may be running
    # this job, so the job is not started again. Nothing here stops or tracks that worker; the next job finds the server gone and builds a new one.
    raise JobError("job_crashed", "Bộ xử lý đã dừng trước khi có kết quả") from error
except Exception as error:  # the server was gone or refused before it forked, so no worker exists for this job (EOFError, above, is the case where one may)
```
- `EOFError` ở nhánh này chỉ đến từ việc đọc pid, bước cuối của bắt tay (`multiprocessing.forkserver.read_signed`), tức sau khi dữ liệu đã được ghi cho worker. Mã và thông điệp là đúng những gì `run()` đã dùng khi ống của worker đóng.
- Chú thích "the server could not start the worker: nothing ran" **sai** với đường này nên đã đổi; docstring của `_launch` nêu thêm: lượt có server chết sau khi fork được báo là hỏng vì worker có thể đang chạy nó.
- **Không đổi:** mọi ngoại lệ khác của `start()` (`RuntimeError` do thiếu xác nhận fd ở macOS, `ConnectionResetError`, `BrokenPipeError`, `OSError`, `ValueError`, `MemoryError`) vẫn là: một cảnh báo, hạ forkserver, chạy lượt đó bằng `spawn`; `job_timeout` khi server chậm; `ingest.*` luôn `spawn`; mặc định `spawn`.

Test (`app/backend/tests/`): `test_jobs_server_death.py` mới (4 hàm, 7 ca), `forkserver_faults.py` mới (module nạp sẵn vào server thật), `job_entries.py` thêm `report_unless_abandoned` (worker im lặng khi không ai đọc kết quả nữa). Không sửa, xóa hay bỏ qua test cũ.

## 3. Acceptance Criteria → test → bằng chứng (macOS, Python 3.13.7)
| AC | Test (seam) | Trước khi sửa | Sau khi sửa |
|---|---|---|---|
| **1** chỉ sửa đường `EOFError` | diff một mệnh đề; ca "lỗi trước khi fork" (4) và `test_when_the_forkserver_cannot_start_a_job_that_job_and_later_ones_spawn_and_it_is_logged` (cũ) giữ đường `spawn` | xanh | xanh; đột biến M2 (mệnh đề rộng) và M6 (bắt `OSError`) bị bắt |
| **2** trả `job_crashed`, không dự phòng cùng lượt sang `spawn` | `test_that_job_is_reported_as_crashed_and_not_answered_by_a_second_worker` | đỏ: có kết quả `{'pid': 22013, 'sympy_loaded': False}` của worker `spawn` | xanh |
| **3a** tái hiện server chết sau fork, trước khi báo pid | fixture `server_died_after_forking`: server forkserver **thật** + `forkserver_faults.py` thay `forkserver.write_signed` và tự `SIGKILL` ở lần ghi pid đầu; khẳng định `fault_fired` (nếu module không nạp được thì đỏ, không xanh giả) | tái hiện | tái hiện |
| **3b** cùng lượt không bắt đầu lần hai | `test_a_server_that_dies_after_forking_the_worker_does_not_get_the_same_job_started_again`: đếm dòng worker **tự ghi** (cơ chế `note`), không phải điều runner tin | đỏ: `the job was started 2 times (worker pids ['22012', '22013'])` | xanh: 1 lần |
| **3c** kết quả lỗi và yêu cầu kế tiếp | `test_the_next_job_is_served_by_a_rebuilt_forkserver_and_the_runner_has_not_given_the_server_up`: lượt kế `sympy_loaded is True`, cha là server **sống** (không phải driver, không phải server đã chết), 1 lần bắt đầu, log không có "spawn from now on" | đỏ: lượt kế chạy bằng `spawn` (`sympy_loaded: False`) | xanh |
| **3d** giữ hành vi của các đường khác | 4 ca `…_fails_before_the_server_forks_still_runs_the_job_once_on_spawn_and_later_jobs_spawn[RuntimeError, ConnectionResetError, BrokenPipeError, ValueError]` (giả `connect_to_new_process`; 1 lần chạy bằng `spawn`, có cảnh báo, các lượt sau `spawn`) + bộ seam runner ở hai chế độ + các kịch bản probe không phải C3 | xanh | xanh |
| **4** chạy lại probe tiến trình thật; ghi tình trạng orphan | mục 5 | — | 11/11 kịch bản `alive_after_cleanup = 0`; **orphan còn nguyên, không tuyên bố đã giải quyết** |
| **5** chỉnh chú thích "nothing ran" | mục 2 | sai với đường này | đã đổi cả chú thích lẫn docstring |
| **Không đổi gì ngoài phạm vi** | mục 8 | — | đạt |

## 4. Đỏ trước, xanh sau, đột biến
- **Đỏ** (`jobs.py` chưa sửa, `reports/self-study-99-c3-fix-2026-12-19/tests/red1.log`): **3 failed, 4 passed** trong 1,49 s. Ba ca đỏ là ba ca server-chết (2 lần bắt đầu; kết quả của worker `spawn` thay cho `job_crashed`; lượt kế bằng `spawn`); bốn ca "lỗi trước khi fork" xanh làm đối chứng (đường `spawn` đã đúng và phải giữ).
- **Xanh** sau sửa: **7 passed** trong 1,15 s; chạy lặp **15 lần** liên tiếp, 15 lần 7 passed (1,17–1,64 s mỗi lần).
- **Đột biến** (`tests/mutation/mutate_c3fix.py`, mỗi đột biến sửa `jobs.py` tại chỗ, chạy `test_jobs_server_death.py` cùng các ca cũ liên quan của `test_jobs_runner.py`, rồi khôi phục byte-for-byte: `restored_byte_for_byte: true`): **8 bị bắt, 0 sống sót**.

| Đột biến | Ca đỏ |
|---|---|
| M1 bỏ mệnh đề (mã trước sửa) | 3 (ba ca server-chết) |
| M2 mệnh đề quá rộng: mọi lỗi `start()` thành `job_crashed` | 5 (bốn ca "trước fork" + ca cũ `…cannot_start_a_job…`) |
| M3 mệnh đề rơi xuống `spawn` (chỉ hạ forkserver) | 3 |
| M4 báo `job_crashed` nhưng hạ forkserver vĩnh viễn | 1 (`…rebuilt_forkserver…`) |
| M5 mã lỗi khác (`job_failed`) | 1 |
| M6 bắt `OSError` thay cho `EOFError` | 6 (ba ca server-chết, hai ca `ConnectionResetError`/`BrokenPipeError`, ca cũ) |
| M7 biến thành `job_timeout` | 1 |
| M8 mệnh đề đặt sau `except Exception` (không bao giờ tới) | 3 |

Lần chạy đầu của bộ đột biến dừng ở M2 vì mỏ neo `except EOFError as error:` xuất hiện hai lần trong `jobs.py` (cũng ở `run()`); `jobs.py` đã được khôi phục nguyên vẹn (diff khớp `fix.patch`), mỏ neo được làm duy nhất rồi chạy lại cả tám.

## 5. Probe tiến trình thật sau sửa và tình trạng worker mồ côi
`reports/self-study-99-c3-fix-2026-12-19/` (git-ignored; `README.md` ở đó nói cách chạy lại): bản sao của probe ngày 2026-12-19 (server forkserver **thật** + một lỗi chèn vào server; job xác định, mỗi worker tự ghi dòng `started`), thêm kịch bản `post_fork_death_after_fix` dùng `JobRunner` thật. Mã kho chỉ được import. Mỗi kịch bản một nhóm tiến trình riêng, sau đó đếm tiến trình còn sống rồi `SIGKILL` cả nhóm: **11/11 `alive_after_cleanup = 0`**.

| Kịch bản | Loại | Trước sửa | Sau sửa |
|---|---|---|---|
| `sim` (ngoại lệ `EOFError`) | MÔ PHỎNG | chạy lại bằng `spawn`, forkserver bị hạ | `job_crashed` sau 0,0 s, 1 lần hỏi forkserver, **không worker nào**, forkserver còn, không cảnh báo |
| `sim` (sáu ngoại lệ còn lại) | MÔ PHỎNG | `spawn` một lần, cảnh báo, hạ forkserver | giống hệt |
| `control_spawn`, `control_forkserver` | THẬT | 1 / 1 lần bắt đầu (0,38 s; 0,73 s) | cùng kết quả (0,46 s; 0,65 s; không đi qua mệnh đề mới) |
| `pre_fork_death` | THẬT | 1 lần, `spawn` (`RuntimeError: did not receive acknowledgement of fd`) | giống hệt |
| **`post_fork_death`** | THẬT | **2 lần** (forkserver rồi `spawn`), kết quả `ok` 0,58 s | **1 lần** (forkserver, pid 29948), `job_crashed` sau 0,33 s, không cảnh báo, `runner_still_has_forkserver = true` |
| **`post_fork_death_after_fix`** (thay `…with_narrow_fix`) | THẬT | lớp con của probe: 1 lần, `job_crashed` 0,25 s | `JobRunner` thật: J-POST 1 lần, `job_crashed` 0,33 s; **J-NEXT `ok` 0,56 s qua forkserver dựng lại** (cha là server mới); descriptor 8 → 6 → 6, luồng chỉ `MainThread`, `unanswered_starts` 0 |
| `post_fork_stall_resumed`, `post_fork_stall_killed`, `late_start_stalled_server` | THẬT | `job_timeout`, không chạy lại; descriptor 10 → 6 (khi server bị giết: 10 → 8 → 6); J-LATE 0 lần bắt đầu | giống hệt (cùng mã, số lần bắt đầu, descriptor, luồng) |

**Tình trạng worker mồ côi sau sửa: CHƯA giải quyết.** Đo bằng cùng probe:
- **Vẫn tồn tại và không được theo dõi.** Worker đã fork cho J-POST vẫn chạy: `tracked_by_runner = 0`, `ppid` lúc bắt đầu là 1 (cha là server đã chết), sống đúng thời gian probe cho nó giữ (6,0 s) rồi `answer_lost` (không ai đọc kết quả). Hạn 5 s, `terminate` và lúc thoát của runner không với tới nó vì client không bao giờ biết pid của nó.
- **Vẫn giữ tiến trình chủ không thoát.** `post_fork_death_walk_away` (probe báo cáo xong rồi để interpreter thoát): thoát sau **6,0 s** kể từ báo cáo (trước sửa ≈ 5,6 s, cùng cỡ). `post_fork_death_walk_away_long` (worker giữ 30 s): probe **không thoát trong 10 s** và bị bộ chạy `SIGKILL` (mã −9; trước sửa không thoát trong 11,2 s). `sample` macOS: luồng chính ở `os_waitpid`; lúc đó còn sống: probe, một con của probe (lệnh bị cắt ở 60 ký tự, khớp resource tracker), server zombie, orphan `ppid` 1. **Cơ chế** (orphan thừa kế đầu ghi ống của resource tracker nên tracker không thấy EOF) vẫn là điều **suy** từ mã thư viện chuẩn và khớp với `sample`; chưa kiểm riêng bằng cách đóng descriptor đó.
- **Điều sửa đã đổi với orphan:** không còn **worker thứ hai** (job không bắt đầu hai lần), người dùng thấy lỗi trung thực `job_crashed` và thử lại được, forkserver còn dùng được. Orphan nay là worker **duy nhất** của lượt đó; việc nó làm bị bỏ phí.
- **Cần gì để chặn:** một hạn trong chính worker (đổi giới hạn worker trong `jobs.py`, mục "Ask first" của AGENTS §9) và đo phía Linux (`RLIMIT_CPU` chỉ chặn CPU, không chặn orphan chờ hay ngủ). Không làm trong phiên này theo phạm vi.

## 6. Giới hạn của kết quả (đừng đọc quá mức)
1. **Cửa sổ rất hẹp.** Khoảng giữa `fork` và ghi pid của server chỉ vài micro giây; lỗi được **chèn** để biết điều gì xảy ra nếu, không đo được tần suất, chưa gặp ở ứng dụng thật. Mặc định `spawn` nên người dùng hiện hành không chạm đường này.
2. **Đánh đổi có chủ ý.** `EOFError` cũng đến khi server chết **giữa lúc nhận fd và lúc fork** (chưa có worker): lượt đó nay ra `job_crashed` thay vì `spawn`. Đó là lỗi không cần thiết nhưng trung thực và thử lại được, không phải kết quả sai.
3. **Chỉ macOS, Python 3.13.7.** Trên Linux không có bước xác nhận fd (`reduction.ACKNOWLEDGE` chỉ bật ở macOS), nên server chết **trước** khi fork có thể ra `EOFError` (nay `job_crashed`) thay vì `RuntimeError`/`BrokenPipeError` (`spawn`); chưa đo. Ca server-chết-thật trong `test_jobs_server_death.py` sẽ chạy trên CI Ubuntu khi nhánh được đẩy; kỳ vọng xanh, **chưa chạy**. Windows không có forkserver (cả module test bị bỏ qua có lý do ghi sẵn).
4. **Test dựa vào chi tiết của CPython.** `forkserver_faults.py` thay `multiprocessing.forkserver.write_signed`, hàm mà vòng lặp của server gọi để báo pid. Nếu bản Python khác đổi tên hay luồng này, `fault_fired` là `False` và test **đỏ** (không xanh giả); `multiprocessing` nuốt `ImportError` khi nạp module nạp sẵn, nên chính khẳng định đó mới là chốt.
5. **Ba ca server-chết dùng chung một lần chạy thật** (fixture theo module) để khỏi dựng ba server; chúng quan sát ba mặt của cùng một sự kiện, nên không độc lập với nhau.
6. Job của probe là giấc ngủ xác định, không phải phép chứng minh Toán thật; bộ đếm "lần bắt đầu" là worker tự ghi, không phải điều tiến trình cha tin.

## 7. Lệnh đã chạy và kết quả thật
Tuần tự, mỗi lượt nặng bọc trong `caffeinate -dims`. Backend dùng venv của checkout chính (worktree không có venv), `GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY=`, `LESSONAI_CONFIG_DIR` là thư mục tạm mới, `PYTHONPATH=app/backend/src` (các lượt seam, backend và đột biến thêm `-p no:cacheprovider`).

| Lệnh | Kết quả |
|---|---|
| `pytest app/backend/tests/test_jobs_server_death.py`, `jobs.py` chưa sửa | **3 failed, 4 passed** (1,49 s) |
| cùng lệnh sau sửa | **7 passed** (1,15 s); lặp 15 lần: 15 × 7 passed (1,17–1,64 s) |
| đột biến M1–M8 | 8 KILLED, `restored_byte_for_byte: true` |
| sáu tệp seam (`test_jobs_runner`, `test_jobs_stalled_forkserver`, `test_math_gate_start_methods`, `test_jobs_server_death`, `test_remediation_workflows`, `test_self_study_scenes`), mặc định `spawn` | **186 passed, 3 skipped** (96,91 s) |
| cùng sáu tệp, `LESSONAI_JOB_START=forkserver` | **186 passed, 3 skipped** (79,97 s) |
| backend đầy đủ `-m 'not corpus_integration'` (cách của AGENTS §6), `spawn` | **968 passed, 3 skipped, 4 deselected** trong 293,90 s (trước phiên 961 passed; thêm 7 ca) |
| cùng lệnh, `LESSONAI_JOB_START=forkserver` | **968 passed, 3 skipped, 4 deselected** trong 239,43 s |
| `make lint LINT_IMPORTS=<venv>/bin/lint-imports` | 1 kept, 0 broken (124 tệp, 336 phụ thuộc; 1 import được bỏ qua có chủ đích) |
| probe C3 sau sửa (`run_c3.py`, 11 kịch bản) | mục 5; mọi `alive_after_cleanup = 0` |

3 ca bỏ qua là ca Linux của AC8 (`test_jobs_runner.py:355`), lý do ghi cạnh test; không phải ca mới. **Không chạy:** frontend (`npm test`, build, E2E) vì phiên không đổi dòng frontend nào; Linux và CI; Chromium của Playwright.

Hai lần chạy **không hợp lệ** đã giữ lại và gắn nhãn, không dùng làm bằng chứng: (a) lần gọi seam đầu bị zsh không tách từ biến chứa danh sách tệp, pytest thoát mã 4 "no tests ran"; (b) lần chạy probe đầu truyền đường dẫn đầu ra tương đối trong khi probe chạy với thư mục probe làm `cwd`, nên mọi worker lỗi `FileNotFoundError` khi ghi dấu và trả `job_crashed` vì lý do không liên quan. Cả hai đã chạy lại đúng (mảng tệp tường minh; đường dẫn tuyệt đối, và `run_c3.py` của bản sao nay tự `resolve()`).

## 8. Tệp thay đổi
9 tệp (trần 15), tất cả thêm theo tên, không `git add -A`:
- **Mã (1):** `app/backend/src/lessonai/services/jobs.py`.
- **Test (3):** `app/backend/tests/test_jobs_server_death.py` (mới), `app/backend/tests/forkserver_faults.py` (mới), `app/backend/tests/job_entries.py` (thêm một hàm).
- **Tài liệu (5):** `AGENTS.md` (§10), `project-management/PROGRESS.md`, `project-management/handoffs/self-study-99-c3-fix-2026-12-19.md` (mới, bản này), `…/self-study-99-review-fixes-2026-12-19.md` và `…/self-study-99-forkserver-2026-12-18.md` (con trỏ tới bản này).
- Bằng chứng cục bộ, không vào Git: `reports/self-study-99-c3-fix-2026-12-19/`.

Không đổi: `main.py`, `api_contract.json`, route, schema, quy tắc Toán, workflow CI, dependency, `.gitignore`, `math_worker.py`, `ingest.*`, mọi test cũ.

## 9. Tự rà soát tại chỗ (không subagent, chưa có review độc lập)
Skill `code-review` của mattpocock chạy hai sub-agent song song, trái yêu cầu "không subagent", nên rà soát làm tay theo hai trục của nó.
- **Tiêu chuẩn.** Mã backend dùng `lessonai.*`, không đổi `sys.path` trong mã ứng dụng (test dùng `PYTHONPATH` cho tiến trình con); không `eval`; hợp đồng lỗi giữ nguyên (`job_crashed` đã có, cùng thông điệp với `run()`); import-linter 1 kept 0 broken; không bỏ qua, xóa hay làm yếu test cũ; test mới theo seam đã định (`JobRunner.run` với server thật; `connect_to_new_process` giả cho lớp lỗi trước fork), không mock nội bộ của runner; bình luận trong mã giữ kiểu hiện có của `jobs.py` (tiếng Anh), test và tài liệu bằng tiếng Việt.
- **Đặc tả.** Mỗi ý của phạm vi có test hoặc bằng chứng ở mục 3; mọi cổng vẫn MISSING; `spawn` vẫn mặc định; không thêm hạn trong worker, không `auto`; backlog nguyên vẹn.
- **Điểm yếu còn lại tôi thấy.** (1) Orphan còn nguyên (mục 5); đó là giới hạn đã biết, không phải sai sót mới. (2) Linux chưa đo, kể cả lớp ngoại lệ khi server chết trước fork và việc ca thật có xanh ở CI không (mục 6.3). (3) Ca thật dựa vào `forkserver.write_signed` của CPython 3.13 (mục 6.4), có chốt `fault_fired`. (4) Mệnh đề `EOFError` chấp nhận một lỗi không cần thiết ở cửa sổ "nhận fd rồi mới chết" (mục 6.2). (5) Số "15 lần lặp" chứng minh không chập chờn trên máy này, không phải trên máy chậm hơn. (6) Chưa thấy sai sót mới trong phần sửa.

## 10. Quyết định cần chủ dự án
1. **Chặn orphan** (hạn trong worker) có làm không: đổi giới hạn worker, mục "Ask first" của AGENTS §9; client không biết pid của orphan nên chỉ chặn được từ phía worker; phía Linux cần đo. Quyết hoặc chấp nhận giới hạn này **trước khi đổi mặc định hay làm `auto`**; không gấp vì mặc định là `spawn`.
2. **Đẩy nhánh để CI Ubuntu chạy** `test_jobs_server_death.py` thật, AC8 và đo bộ nhớ (L1–L3), và đưa E2E vào CI (D6): không đổi so với các bản trước. **Cập nhật (D6, 2026-12-19):** workflow đã có job `e2e` và hai bước Linux; phần còn lại là đẩy nhánh và đọc kết quả, hướng dẫn ở [bản bàn giao D6](self-study-99-d6-ci-e2e-2026-12-19.md).
3. **Backlog giữ nguyên:** C2/O6 (nhả khóa khi khởi động, phân loại `EMFILE`) và O7; thẻ Cảnh tràn ≈ 21 px ở 480 px.

## Bằng chứng
`reports/self-study-99-c3-fix-2026-12-19/` (git-ignored, chỉ có ở máy này): `README.md`; `tests/` (`red1.log`, `green1.log`, `repeat-green.log`, `seams_spawn.log`, `seams_forkserver.log`, `backend_spawn.log`, `backend_forkserver.log`, `lint.log`, `mutation/` gồm `mutate_c3fix.py`, `fix.patch`, `mutation_result.json`, `mut_M1..M8.log`); `probe/` (bản sao probe và kịch bản mới); `evidence/` + `probe_run.log` (lần chạy hợp lệ); hai thư mục/nhật ký `*_INVALID_*` và hai nhật ký `seams_*_invalid_no_tests_ran.log` (không phải bằng chứng, giữ để trung thực). Bằng chứng trước sửa vẫn ở `reports/self-study-99-c3-2026-12-19/` (không đụng tới).
