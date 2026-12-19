# Focused Fix sau review `aa0c025..b950d86`: A1, C1, C3 và A2/M10 (2026-12-19)

> HEAD trước phiên `b950d86`, nhánh `feature/self-study-mvp`, **chưa push**. Một phiên, tuần tự: không subagent, không worktree, không dependency, không LLM thật, không đổi workflow CI, `api_contract.json`, route, schema hay quy tắc Toán. **`services/jobs.py` không đổi** (C3 chỉ báo cáo bằng chứng và phương án sửa). Mặc định vẫn `spawn`; `auto` chưa tồn tại.
> **M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING; #76 chưa ký; AC8 vẫn CHƯA XÁC MINH** (cần CI Ubuntu, tức chủ dự án đẩy nhánh).
> Phạm vi do chủ dự án duyệt theo báo cáo review `aa0c025..b950d86` (mục A1, A2, C1, C3, M10). **C2/O6 và O7 giữ trong backlog, không làm.**

## 1. Commit (không trailer Co-Authored-By, theo ghi nhớ của chủ dự án)
| Commit | Nội dung |
|---|---|
| `04c2b2b` | `fix(scripts)`: `ac8_report.py` ưu tiên FAILED (mã 1) trước NOT VERIFIED (mã 3); `app/backend/tests/test_ac8_report.py` mới (A1) |
| `c2fe72a` | `fix(self-study)`: `BasisLine` giữ đoạn "Căn cứ đáp án" đúng hai dòng, phần bị cắt đọc được bằng nút "Xem đầy đủ"; thêm 15 ca vào `e2e/self-study-scene-open.spec.js`; AGENTS.md §10 (C1) |
| `add963f` | `docs`: đính chính A2 và M10 (AGENTS.md §10, PROGRESS.md, ba bản bàn giao 2026-12-18) |
| (commit tài liệu cuối) | bản này, PROGRESS.md, AGENTS.md §10 (nguy cơ C3), đính chính mục 9.5 của bản bàn giao forkserver |

## 2. Acceptance Criteria → test → bằng chứng (macOS, Python 3.13.7, Chrome 159.0.8154.112)
| AC | Test (seam) | Trước khi sửa | Sau khi sửa |
|---|---|---|---|
| **A1a** có ca bắt buộc `failed` hoặc `error` thì `AC8: FAILED`, thoát 1, kể cả khi còn ca `skipped` hay thiếu | `test_a_required_case_that_failed_is_reported_as_failed_even_when_others_are_skipped_or_missing` (3 JUnit mẫu: failed + skipped, error + missing, ca corpus failed + ca khác skipped/missing) và `test_any_one_required_case_that_failed_or_errored_is_failed` (4 vị trí × 2 kiểu lỗi), qua dòng lệnh | đỏ trên mã `b950d86`: 3 ca tổ hợp đỏ (thoát 3 thay vì 1: `max()` của hai mã cho 3 thắng 1); 8 ca lỗi đơn lẻ xanh (đặc trưng) | xanh |
| **A1b** không lỗi nhưng còn `skipped` hoặc thiếu thì `NOT VERIFIED`, thoát 3 | `test_a_required_case_that_did_not_run_leaves_ac8_not_verified_when_nothing_failed` (4 vị trí × skipped/missing) | xanh (đặc trưng) | xanh |
| **A1c** `VERIFIED`, thoát 0, chỉ khi mọi ca bắt buộc chạy và đạt | `test_verified_means_every_required_case_ran_and_passed`, `test_the_corpus_requirement_covers_every_forkserver_case_and_only_those` (3), `test_the_linux_reference_cases_are_listed_but_never_change_the_verdict` | xanh (đặc trưng) | xanh |
| **C1a** vùng "Căn cứ đáp án" bị giới hạn: đúng hai dòng, kích thước và vị trí nút bên dưới không đổi từ lúc chưa mở, đang kiểm tới lúc trả lời, ở 480/800/1024 px, với trạng thái `valid` và `unverified` có lý do dài | `self-study-scene-open.spec.js`: ma trận 3 độ rộng × {hợp lệ, không hợp lệ với lý do dài} (6 ca) | 3 ca lý do dài đỏ; 3 ca hợp lệ xanh (đối chứng) | 6/6 xanh |
| **C1b** đọc đầy đủ lý do bằng chuột, bàn phím, cảm ứng | 3 ca: chuột (mở, đọc, thu gọn; nhấp vào chữ đã mở không thu gọn), bàn phím (Tab tới nút trong ≤ 10 lần, Enter và Space), cảm ứng (`hasTouch`, `tap()`) | 3 đỏ | 3 xanh |
| **C1c** phản hồi `assessment/verify` đến giữa `mousedown` và `mouseup` không làm mất lần nhấn vào "Giáo viên duyệt đáp án" | 3 ca (480/800/1024), mạng giữ bằng `page.route`, nhả đúng giữa hai sự kiện chuột, assert request `POST /api/v1/self-study/confirmations` | 3 đỏ | 3 xanh |
| **C1d** vùng chạm của nút ≥ 24 px và không đè lên nút bên dưới; không có nút thừa khi chữ vừa hai dòng | 1 ca vùng chạm (đo bằng `elementFromPoint`, tính cả phần tử giả) + 1 ca ở 1440 px | không đo trên mã cũ (cần nút) / xanh | xanh |
| **C1e** giữ nguyên hai spec gốc và 7 ca G1–G4 | `self-study-learn.spec.js`, `self-study-sources.spec.js` không sửa; G1–G4 không sửa | xanh | xanh (trong E2E toàn bộ, mục 7) |
| **C3a** tái hiện lỗi server khi đã có thể tạo worker nhưng `start()` chưa xác nhận | `reports/self-study-99-c3-2026-12-19/probe/` (server forkserver **thật** + lỗi chèn vào, job xác định ghi job ID/PID/số lần bắt đầu) | — | **TÁI HIỆN, lỗi xác nhận** (mục 5) |
| **C3b** kiểm dự phòng chạy lại cùng job, worker mồ côi, tài nguyên tồn đọng | cùng probe, 11 kịch bản | — | chạy lại cùng job: **có**; mồ côi: **có**, chặn tiến trình thoát; descriptor/luồng tồn đọng: **không** |
| **C3c** tách kết quả mô phỏng khỏi tiến trình thật; dọn tiến trình thử nghiệm | nhãn `SIMULATED`/`REAL` trong báo cáo; bộ chạy đếm tiến trình còn sống sau mỗi kịch bản | — | 11/11 kịch bản: `alive_after_cleanup = 0` |
| **A2** đính chính lượt chờ khóa; **M10** đính chính đột biến | `add963f` | — | xong (mục 6) |
| **Không đổi gì khác** | `git diff b950d86 --stat` ngoài các tệp ở mục 8; `jobs.py` không đổi | — | đạt |

**Chưa xác minh / không thuộc phiên:** mọi thứ trên Linux hoặc CI (L1–L3 của bản bàn giao stall-fix); `vite dev` (StrictMode); cửa sổ hẹp hơn 480 px; thiết bị cảm ứng thật (ca cảm ứng dùng giả lập `hasTouch` của Playwright); Safari/Firefox (chỉ Chrome hệ thống); trình đọc màn hình thật (chỉ kiểm `aria-expanded`/`aria-controls`/tên nút bằng Playwright).

## 3. A1: `ac8_report.py`
Mã cũ gộp mã thoát bằng `max()` trên bảng `{passed: 0, skipped: 3, missing: 3, failed: 1}`, nên một ca `failed` cùng một ca `skipped` hay thiếu cho thoát **3 (NOT VERIFIED)** thay vì **1 (FAILED)**: một lỗi thật bị che bởi việc chưa chạy được ca Linux. Mã mới: `worst = 1 if "failed" in verdicts else 3 if verdicts != {"passed"} else 0` (`error` đã được coi là `failed` từ trước). Test viết trước qua dòng lệnh (`subprocess` chạy `ac8_report.py` trên JUnit mẫu ghi trong `tmp_path`), tên ca JUnit viết thẳng trong test để không mượn từ script. 24 ca. Đột biến: 10 bị bắt trong 10; đột biến đầu là chính mã cũ của `b950d86`, chín đột biến tay còn lại là: coi `skipped` như đạt; coi ca bắt buộc thiếu như đạt; coi việc thiếu ca forkserver của corpus như đạt; bỏ `<error>` (chỉ `<failure>` mới tính lỗi); chỉ xét ca forkserver đầu tiên của corpus; tính cả ca `spawn` của corpus như ca forkserver; bỏ qua `skipped` khi chọn giữa NOT VERIFIED và VERIFIED; để ca tham chiếu Linux đổi mã thoát; đổi mã của NOT VERIFIED từ 3 thành 2.

## 4. C1: "Căn cứ đáp án" luôn hai dòng, đọc đầy đủ bằng nút
**Vấn đề (review C1).** Bản trước (`4db8829`) chỉ giữ `min-height: 3em`: lý do `unverified` dài vẫn làm đoạn cao tùy ý, và phản hồi đến giữa lúc nhấn có thể đẩy nút xuống như lỗi gốc của #98.

**Thiết kế.** `BasisLine` trong `SelfStudyScenes.jsx` (`AnswerBasis` dùng nó) và khối `.ss-basis-box` trong `selfStudy.css`:
- Hộp cố định đúng hai dòng: `min-height: 3em; max-height: 3em; overflow: hidden` (`line-height` 19,5 px ở 13 px: 39 px). Mọi trạng thái (chưa mở, đang kiểm, hợp lệ, không hợp lệ) cùng chiều cao nên không gì bên dưới dịch.
- Nút "Xem đầy đủ" **đè ở góc phải dưới** của hộp (`position: absolute`, nền mờ dần): thêm nút không đổi chiều cao. Chỉ hiện khi chữ thật sự bị cắt (`scrollHeight > clientHeight + 1`, đo trong `useLayoutEffect`, đo lại bằng `ResizeObserver` và sự kiện `loadingdone` của `document.fonts` vì font `font-display: swap` có thể đổi chỗ ngắt dòng sau lần vẽ đầu). Mở ra thì đoạn dài theo chữ (người dùng chủ động mở nên được phép đẩy nút xuống) và nút thành "Thu gọn" nằm trong dòng.
- Bàn phím và trình đọc màn hình: nút thật (`<button>`), `aria-expanded`, `aria-controls` trỏ tới đoạn (`useId`), tên nút `Xem đầy đủ căn cứ: <đề câu>` (có đề câu để phân biệt khi một trang có nhiều Cảnh; cố ý tránh chuỗi "căn cứ đáp án" vì `getByLabel` của Playwright khớp chuỗi con không phân biệt hoa thường).
- Cảm ứng: vùng chạm ≥ 24 px (mức tối thiểu của WCAG 2.2, tiêu chí 2.5.8) nhờ `::after { inset: -5px 0 0 0 }` chỉ kéo **lên trên**, không bao giờ xuống nút "Giáo viên duyệt đáp án". Khi mở, nút nằm trong dòng nên bỏ `::before`/`::after`: một `::after` tĩnh sẽ phủ cả đoạn chữ và làm nhấp vào chữ cũng thu gọn (phát hiện giữa chừng; đột biến M9 bắt đúng điều này).
- **Tái sử dụng:** nút dùng lớp `.wb-link` có sẵn (kiểu nút-liên-kết của Bàn làm việc) và cách đo bằng `ResizeObserver` đã dùng ở `SlideCanvas`; không thêm thành phần hay thư viện mới.
- **Vì sao không dùng `<details>`:** (suy luận thiết kế, không đo) `<details>` ẩn hết phần thân khi đóng nên không cho xem hai dòng đầu mà không lặp chữ trong `<summary>` (đọc hai lần ở trình đọc màn hình), và `<summary>` nằm trong dòng chảy nên không đè được lên góc hộp cố định.

**Đo ở ba độ rộng** (Chrome 159, giả lập cửa sổ; `scrollHeight` / `clientHeight` của đoạn khi lý do dài): 480 px: 78 / 39 (4 dòng bị cắt còn 2); 800 px: 59 / 39 (3 dòng); 1024 px: 78 / 39. Hộp đoạn ở 480 px rộng 426 px; thẻ `li` 452 px. Ảnh chụp (`collapsed`, `focus` có vòng focus, `expanded`, phóng to) đã xem ở 480/800/1024: nút "… Xem đầy đủ" (gạch chân như liên kết) nằm cuối dòng hai, chữ cuối dòng hai mờ dần dưới nút (phần bị cắt có chủ đích), vòng focus bao đúng nút và nhìn thấy rõ.

**Số liệu kiểm thử (mã cuối của `c2fe72a`).**
- Spec `e2e/self-study-scene-open.spec.js`: 22 ca (7 ca G1–G4 cũ không đổi + 15 ca mới). Trên mã cũ: 9 đỏ trong các ca mới (3 ma trận lý do dài, 3 giữa-nhấn, 3 đọc đầy đủ), 5 xanh có chủ đích (3 ma trận hợp lệ, đối chứng "không có gì dịch", chốt chặn "không nút thừa ở 1440 px"); ca vùng chạm thêm sau khi thấy nguy cơ `::after` và được kiểm bằng đột biến thay vì đo đỏ trên mã cũ. Sau sửa: 15/15 ca mới xanh.
- Đột biến 10 trong 10 bị bắt (kèm ca bắt):

| # | Đột biến | Ca bắt |
|---|---|---|
| M1 | nút luôn hiện | "không nút thừa ở cửa sổ rộng" |
| M2 | nút không bao giờ hiện khi đóng | chuột, bàn phím, cảm ứng, vùng chạm |
| M3 | bỏ giới hạn hai dòng | 3 ma trận lý do dài, 3 giữa-nhấn, chuột, bàn phím, … (10 ca) |
| M4 | nút nằm trong dòng khi đóng | 3 ma trận lý do dài, 3 giữa-nhấn |
| M5 | bỏ phần kéo dài vùng chạm | vùng chạm |
| M6 | vùng chạm kéo cả xuống dưới | vùng chạm |
| M7 | `aria-expanded` đóng băng ở `false` | chuột, bàn phím, cảm ứng |
| M8 | trạng thái mở vẫn bị cắt | chuột, bàn phím, cảm ứng |
| M9 | trạng thái mở giữ `::after` phủ chữ | chuột |
| M10 | nút không nhận bàn phím (`tabIndex=-1`) | bàn phím |

**Phát hiện ngoài phạm vi (không sửa).** Ở 480 px thẻ Cảnh rộng hơn vùng chứa: `li` kéo từ x = 33 đến 485 trong khi vùng chứa là 16–464 và cửa sổ 480 (tràn ≈ 21 px). Đo y hệt khi ẩn hẳn khối "Căn cứ đáp án", nên không do C1. Chưa có ca nào khẳng định nó.

## 5. C3: thử nghiệm forkserver chết hoặc dừng giữa lúc bắt tay
**Câu hỏi.** `JobRunner._launch` (`jobs.py`, nhánh forkserver) bắt mọi `Exception` của `start()` với chú thích "the server could not start the worker: nothing ran", hạ forkserver và chạy **cùng lượt** bằng `spawn`. Điều đó đúng nếu server chết **trước** khi fork. Nếu server đã fork worker rồi mới hỏng thì sao? Bất biến cần giữ là câu trong docstring: "A job that started and then timed out or crashed is never started again".

**Phương pháp và ranh giới thật/mô phỏng.** Mọi thứ nằm ở `reports/self-study-99-c3-2026-12-19/` (git-ignored; `README.md` ở đó nói cách chạy lại). Mã kho chỉ được import, không sửa.
- **MÔ PHỎNG (`sim`).** Thay `runner._forkserver` bằng một context giả có `start()` ném lỗi. Chỉ cho thấy luồng điều khiển của `_launch`; không nói được worker đã chạy hay chưa.
- **THẬT (mọi kịch bản còn lại).** `JobRunner` thật, server `multiprocessing.forkserver` thật nạp sẵn `math_worker` và `sympy` như ứng dụng, worker thật, mỗi kịch bản một tiến trình và một nhóm tiến trình riêng. **Một lỗi duy nhất** được chèn vào server thật bằng một module nạp sẵn (`c3_server_hook.py`) thay `forkserver.write_signed` hoặc `reduction.recvfds` ngay trong tiến trình server: `die_before_fork` (server tự `SIGKILL` khi nhận yêu cầu đầu, trước khi fork), `die_before_pid` (fork xong rồi `SIGKILL` trước khi báo pid), `stop_before_pid` (fork xong rồi `SIGSTOP`). Mã thư viện chuẩn còn lại nguyên vẹn.
- **Job xác định** (`c3_job.py`, thay `jobs._entry`): mỗi worker **tự ghi** một dòng `started` (job ID, PID, PID cha, `via` = forkserver hay spawn) vào tệp dấu trước khi làm gì khác. "Số lần worker thực sự bắt đầu" là số dòng `started` của một job ID, không phải điều tiến trình cha tin. Sau mỗi kịch bản bộ chạy đếm tiến trình còn sống trong nhóm, `SIGKILL` cả nhóm rồi đếm lại.

**Kết quả** (`evidence/c3_report.json`; macOS, Python 3.13.7; thời gian là tường thời gian của probe):

| Kịch bản | Loại | Lần worker bắt đầu / kết quả | Điều thấy |
|---|---|---|---|
| `sim` (7 loại ngoại lệ) | MÔ PHỎNG | 1 lần mỗi job, đều bằng `spawn` (0,37–0,39 s) | `OSError`, `EOFError`, `RuntimeError`, `ConnectionResetError`, `BrokenPipeError`, `MemoryError`, `ValueError`: cùng một nhánh, cùng cảnh báo, forkserver bị hạ. **Không phân biệt được** "chưa có gì chạy" với "đã chạy" |
| `control_spawn` / `control_forkserver` | THẬT | 1 / 1 | đối chứng: 0,38 s qua `spawn`; 0,73 s qua forkserver (lượt đầu dựng server) |
| `pre_fork_death` | THẬT | **1** (spawn, pid 85903) | server chết trước khi fork → `RuntimeError: did not receive acknowledgement of fd` → dự phòng `spawn` **đúng**: nothing ran, đúng một lần |
| **`post_fork_death`** | THẬT | **2**: J-POST pid 85926 (forkserver) rồi pid 85927 (spawn) | server fork worker rồi bị `SIGKILL` trước khi báo pid → `EOFError: unexpected EOF`; `_launch` coi là "nothing ran", chạy **lại cùng job** bằng `spawn` (0,58 s, `ok`); worker thứ nhất ppid 1, `tracked_by_runner = 0`, sống 6,0 s (đúng `hold` của probe) rồi `answer_lost` (`BrokenPipeError`: không ai đọc); `runner_still_has_forkserver = false` |
| **`post_fork_death_walk_away`** | THẬT | 2 (như trên) | cùng lỗi, tiến trình chủ không dọn gì mà thoát: **thoát chỉ sau ≈ 5,6 s kể từ lúc báo cáo xong** (orphan 6 s) |
| **`post_fork_death_walk_away_long`** | THẬT | 2 (như trên) | orphan 30 s: tiến trình **không thoát trong 11,2 s**, bộ chạy phải `SIGKILL` (mã −9). `sample` macOS: luồng chính ở `os_waitpid`; cây tiến trình lúc đó: probe còn sống, một con của probe `Python -c fro…` (lệnh bị cắt ở 70 ký tự; khớp resource tracker) còn sống, server zombie, orphan ppid 1 |
| `post_fork_death_with_narrow_fix` | THẬT | **1**; J-POST ra `job_crashed` sau 0,25 s | lớp con của probe chỉ thêm một mệnh đề (mục "Sửa nhỏ nhất"): không chạy lại, forkserver **còn dùng được**: job kế J-NEXT chạy qua forkserver mới (server pid 86260 → 86265) và `ok`. Orphan của J-POST vẫn còn (snapshot `running`) |
| `post_fork_stall_resumed` | THẬT | 1; `job_timeout` sau 2,0 s | server dừng sau fork, job bỏ cuộc đúng hạn và **không chạy lại**; server được `SIGCONT` → đường "lượt khởi động đến muộn" dừng và dọn worker (`gone` sau 0,5 s); descriptor 10 → 6, luồng `job-start` hết, `unanswered_starts` 0 |
| `post_fork_stall_killed` | THẬT | 1; `job_timeout` | server dừng rồi bị giết: job không chạy lại; worker đã fork thành orphan tới khi tự hết (`answer_lost`); descriptor 10 → 8 → 6 sau `gc.collect()`, luồng hết, `unanswered_starts` 0 |
| `late_start_stalled_server` | THẬT | J-WARM 1; J-LATE **0** | server dừng **trước** khi nhận yêu cầu (đường có tài liệu): `job_timeout`, **không** có worker nào bắt đầu cho J-LATE; thoát sau 0,02 s: không có worker đến muộn nào làm chậm thoát |

**Kết luận.**
1. **Lỗi xác nhận** ở một đường hẹp: server chết **sau khi fork và trước khi báo pid** → `start()` ném `EOFError` → `_launch` chạy lại cùng job. Hệ quả đo được: (a) job bắt đầu hai lần; (b) worker thứ nhất là orphan **không được theo dõi** (ppid 1) nên không bao giờ bị dừng bởi hạn, `terminate` hay lúc thoát, chỉ dừng khi tự hết; (c) nó **giữ tiến trình chủ không thoát** tới khi nó hết (5,6 s với orphan 6 s; > 11,2 s với orphan 30 s). Cơ chế (c) là điều **suy** từ mã thư viện chuẩn và khớp với `sample` (luồng chính ở `os_waitpid`, resource tracker còn sống): orphan thừa kế đầu ghi ống của resource tracker từ server, nên tracker không thấy EOF; chưa kiểm riêng bằng cách đóng descriptor đó. (d) Cảnh báo "could not start a job; jobs use spawn from now on" sai sự thật và hạ forkserver vĩnh viễn dù lỗi chỉ là tạm.
2. **Không có kết quả sai:** đáp án trả về luôn là của đúng một worker (`spawn`), cùng job ID; kết quả của orphan bị mất (`BrokenPipeError`), không bao giờ đến người gọi. Với job `math.*` là phép tính thuần nên chạy hai lần không tạo tác dụng phụ; hệ quả thật là tài nguyên và việc không thoát được.
3. **Không rò rỉ descriptor hay luồng:** `open_fds` đi từ 4 lên 6 sau một job forkserver (cả ở đối chứng khỏe mạnh) và về lại 6 sau mọi kịch bản lỗi, không tăng thêm sau orphan hay sau `gc.collect()`; tạm thời 8–13 chỉ khi còn một lượt khởi động chưa được trả lời (kèm luồng `job-start`), về 6 khi server trả lời hoặc bị giết; luồng về `['MainThread']`; `_unanswered` về 0.
4. Hai đường còn lại **đúng**: server chết trước fork (dự phòng `spawn` đúng một lần) và server bị dừng trước khi nhận yêu cầu (`job_timeout`, không chạy lại, không worker muộn).

**Sửa nhỏ nhất (chưa áp dụng, theo yêu cầu "chưa sửa `jobs.py`"; đã kiểm bằng lớp con của probe).** Thêm một mệnh đề vào nhánh forkserver của `_launch`, trước `except Exception`:
```python
except EOFError as error:  # the server died after forking and before saying so: the worker may be running, so this job is not started again
    raise JobError("job_crashed", "Bộ xử lý đã dừng trước khi có kết quả") from error
```
`EOFError` ở đây chỉ đến từ việc đọc pid cuối bắt tay (`multiprocessing.forkserver.read_signed`), tức sau khi đã gửi dữ liệu cho worker; cùng mã và thông điệp `job_crashed` mà `run()` đã dùng ở dòng 252. Kết quả kiểm: 1 lần bắt đầu thay vì 2, lỗi trả cấu trúc (`job_crashed`), forkserver không bị hạ và dựng lại ở job kế. Kèm test hồi quy: một ca đơn vị với context giả ném `EOFError` (khẳng định 1 lần bắt đầu và đúng mã) và, nếu muốn bằng chứng thật, một ca dùng module chèn lỗi như `c3_server_hook.py`. Đánh đổi: nếu server chết **giữa lúc xác nhận và lúc fork** thì cũng ra `job_crashed` dù chưa có worker nào (một lỗi không cần thiết nhưng trung thực và thử lại được, không phải kết quả sai).
**Phần còn lại sau sửa:** orphan vẫn tồn tại và vẫn giữ thoát tới khi tự hết. Chặn nó cần một hạn trong chính worker (đổi giới hạn worker trong `jobs.py`, mục "Ask first" của AGENTS §9), nên để chủ dự án quyết.

**Cập nhật (phiên sau, cùng ngày):** sửa một mệnh đề ở trên **đã áp dụng ở `7db20d1`** cùng test hồi quy; probe chạy lại trên mã đã sửa xác nhận 1 lần bắt đầu và `job_crashed`, và **orphan còn nguyên** (không theo dõi, giữ tiến trình chủ không thoát). Xem [bản bàn giao C3-fix](self-study-99-c3-fix-2026-12-19.md). Bảng kết quả ở trên là của mã **trước** sửa.

**Giới hạn của thử nghiệm (đừng đọc quá mức).** (1) Cửa sổ giữa `fork` và ghi pid của server chỉ vài micro giây; lỗi được **chèn** để thấy điều gì xảy ra nếu, không đo được tần suất; chưa gặp thật ở ứng dụng. (2) Chỉ macOS: trên Linux `RLIMIT_CPU` (20 s) có thể chặn một orphan tốn CPU (không chặn orphan chờ hay ngủ), cơ chế tiến trình mồ côi và thoát có thể khác; Windows không có forkserver. (3) Job của probe là giấc ngủ xác định, không phải phép chứng minh Toán thật. (4) Mặc định là `spawn`, nên người dùng hiện hành không chạm đường này; nó chỉ liên quan khi `LESSONAI_JOB_START=forkserver` hoặc trước khi đổi mặc định/`auto`.

## 6. A2 và M10 (đã commit ở `add963f`)
- **A2.** AGENTS.md §10 chỉ nói lượt `math.*` chờ server làm lượt khác "chờ tối đa một hạn (5 s)". Thực tế ở hạn mặc định chính lượt chờ khóa cũng kết thúc bằng `job_timeout` (khi có được khóa thì hạn tính từ lúc vào đã hết; 8 yêu cầu đồng thời đo ra 2 `job_timeout` và 6 `job_busy`, không lượt nào được phục vụ trong 5 s đầu; macOS). Bản bàn giao forkserver mục 9.4 "không dự phòng `spawn`" chỉ đúng với chính lượt đã bỏ cuộc; từ cổng của bản stall-fix, lượt `math.*` mới sang `spawn`. O6 (nhả khóa khi khởi động) vẫn là backlog.
- **M10.** Đột biến sống sót thứ ba không tương đương: là `isinstance(pid, int)` thay cho `type(pid) is int`, không phải "nhận `bool`" (`bool` vẫn bị `<= 1` chặn). Một lớp con `int` lớn hơn 1 qua được chốt kiểu (đo lại: `type(P(4242)) is int` là `False`, `isinstance` là `True`), nhưng `_forkserver_pid` của thư viện chuẩn luôn là `int` thuần nên đột biến **không với tới được** từ stdlib; hai đột biến kia (`os.waitpid(1)` và `os.waitpid(pid của mình)` ném `ChildProcessError`) vẫn tương đương. Sửa ở bản bàn giao stall-fix và PROGRESS.md.

## 7. Lệnh đã chạy và kết quả thật
Tuần tự, mỗi lượt nặng bọc trong `caffeinate -dims`. Backend dùng venv của checkout chính (worktree không có venv), `GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY=` và `LESSONAI_CONFIG_DIR` là thư mục mới.

| Lệnh | Kết quả |
|---|---|
| `pytest -p no:cacheprovider app/backend/tests/test_ac8_report.py` (script ở HEAD) | 24 passed (0,71 s) |
| cùng tệp test, `scripts/quality/ac8_report.py` lấy từ `b950d86` (`git show`, bản sao ngoài kho) | 3 failed, 21 passed (0,72 s): đúng ba ca tổ hợp của A1a đỏ |
| E2E mới (`self-study-scene-open.spec.js`), mã chưa sửa | 9 failed, 4 passed (13 ca lúc đó); sau đó thêm chốt chặn 1440 px (xanh) và ca vùng chạm |
| E2E mới sau sửa | 15 passed (43,8 s) cho 15 ca mới; cả tệp 22 ca nằm trong E2E toàn bộ |
| E2E toàn bộ sau `npm run build` (`LESSONAI_TEST_PORT=18080`, `LESSONAI_TEST_PYTHON=<venv python>`, `LESSONAI_CONFIG_DIR=<thư mục mới>`) | **117 passed** trong 7,8 phút, 0 failed, 0 flaky (trước phiên 102: +15 ca C1); chạy trên mã của `c2fe72a`, từ đó chỉ đổi tài liệu |
| `npm --prefix app/frontend test` | 388 tests, 388 pass, 0 fail (không đổi: spec mới là E2E) |
| `npm --prefix app/frontend run build` | đạt (cảnh báo chunk > 500 kB đã có từ trước) |
| Backend đầy đủ, cách của AGENTS §6: `pytest -c app/backend/pyproject.toml app/backend/tests -m 'not corpus_integration'`, mặc định `spawn` | **961 passed, 3 skipped, 4 deselected** trong 229,78 s (trước phiên: 937 passed, 3 skipped, 4 deselected; thêm 24 ca của `test_ac8_report.py`; 3 ca bỏ qua là ca Linux, lý do ghi cạnh test) |
| `make lint LINT_IMPORTS=<venv>/bin/lint-imports` | 1 kept, 0 broken (124 tệp, 336 phụ thuộc; 1 import được bỏ qua có chủ đích) |
| Đột biến C1 (10) | 10 bị bắt, 0 sống sót (mục 4) |
| Đột biến A1 (10) | 10 bị bắt, 0 sống sót |
| Probe C3, bản cuối (`out-004`) | 11 kịch bản, mọi `alive_after_cleanup = 0`; lệnh chạy lại ở `README.md` của thư mục bằng chứng |

Không chạy lại trong phiên này: backend với `LESSONAI_JOB_START=forkserver` toàn bộ (`jobs.py` và test jobs không đổi so với 937 passed của bản stall-fix), E2E ở Chromium của Playwright (spec mới chỉ chạy ở Chrome hệ thống), Linux.

## 8. Tệp thay đổi
11 tệp (trần 15; đếm bằng `git diff --name-only b950d86` cộng cây làm việc), tất cả thêm theo tên, không `git add -A`:
- **Mã (2):** `app/frontend/src/features/self-study/SelfStudyScenes.jsx`, `app/frontend/src/features/self-study/selfStudy.css`; **script (1):** `scripts/quality/ac8_report.py`.
- **Test (2):** `app/backend/tests/test_ac8_report.py` (mới), `app/frontend/e2e/self-study-scene-open.spec.js` (+15 ca).
- **Tài liệu (6):** `AGENTS.md`, `project-management/PROGRESS.md`, `project-management/handoffs/self-study-99-review-fixes-2026-12-19.md` (mới, bản này), `…/self-study-99-stall-fix-2026-12-18.md`, `…/self-study-99-followup-2026-12-18.md`, `…/self-study-99-forkserver-2026-12-18.md`.
- Bằng chứng cục bộ, không vào Git: `reports/self-study-99-c3-2026-12-19/` và `reports/self-study-99-review-fixes-2026-12-19/`.

Không đổi: `services/jobs.py`, `assessment.py`, `math_spec.py`, `main.py`, `api_contract.json`, workflow CI, dependency, `.gitignore`, hai spec gốc `self-study-learn.spec.js` và `self-study-sources.spec.js`.

## 9. Tự rà soát tại chỗ (không subagent, chưa có review độc lập)
Skill `code-review` của mattpocock chạy hai sub-agent song song, trái yêu cầu "không subagent", nên rà soát được làm tay theo hai trục của skill đó.
- **Tiêu chuẩn.** Commit theo chủ đề, thêm tệp theo tên, tiếng Việt kiểu Conventional Commits, không trailer `Co-Authored-By`; không sửa/xóa/bỏ qua test cũ (G1–G4 và hai spec gốc không đổi); không đổi hợp đồng lỗi hay `api_contract.json`; không thêm dependency. Mã mới ở frontend không dùng `eval`/`Function`; `BasisLine` có dọn dẹp (`disconnect`, `removeEventListener`) và chịu được môi trường không có `ResizeObserver`.
- **Đặc tả.** Mỗi ý của phạm vi có test hoặc bằng chứng ở mục 2; mọi cổng vẫn MISSING; `spawn` vẫn mặc định.
- **Điểm yếu còn lại tôi thấy.** (1) Phần đo "bị cắt" dựa vào `scrollHeight`, đã kiểm ở Chrome nhưng chưa ở Safari/Firefox. (2) Cỡ chữ 13 px của nút được viết tay trong `selfStudy.css` cho khớp cỡ đoạn; nếu đổi cỡ đoạn phải đổi theo (không có test riêng cho điều này). (3) E2E vẫn không chạy trong CI (D6 chưa quyết), nên lưới an toàn của C1 chỉ chạy cục bộ. (4) Ca cảm ứng dùng giả lập, chưa phải thiết bị thật. (5) Chưa thấy sai sót mới trong A1.

## 10. Quyết định cần chủ dự án
1. **C3.** Có áp dụng sửa một mệnh đề `except EOFError → job_crashed` vào `jobs.py` cùng test hồi quy không (nhỏ, nhưng bạn bảo chưa sửa `jobs.py`)? Làm trước khi đổi mặc định hoặc thêm `auto`; không gấp vì mặc định là `spawn`. **[Đã áp dụng ở `7db20d1`, xem [bản bàn giao C3-fix](self-study-99-c3-fix-2026-12-19.md); ý 2 dưới đây (chặn orphan) vẫn chờ quyết định.]**
2. **Chặn orphan** (hạn trong worker) có làm không: đổi giới hạn worker, mục "Ask first" của AGENTS §9; phía Linux cần đo (`RLIMIT_CPU` chỉ chặn CPU).
3. **Đẩy nhánh để CI Ubuntu chạy** AC8 và bộ nhớ (L1–L3) và đưa E2E vào CI (D6): không đổi so với bản stall-fix.
4. **Backlog giữ nguyên:** C2/O6 (nhả khóa khi khởi động, phân loại `EMFILE`) và O7. Thẻ Cảnh tràn ≈ 21 px ở 480 px là việc riêng nếu bạn muốn.

## Bằng chứng
Hai thư mục mới, git-ignored (không vào Git, chỉ có ở máy này):
- `reports/self-study-99-c3-2026-12-19/`: `README.md`, `probe/` (`c3_common.py`, `c3_job.py`, `c3_server_hook.py`, `c3_probe.py`, `run_c3.py`), `evidence/` (`c3_report.json` và các tệp dấu `*.jsonl` của 11 kịch bản).
- `reports/self-study-99-review-fixes-2026-12-19/`: `README.md`; `a1/` (nhật ký đỏ trên script của `b950d86` và xanh ở HEAD, `mutate_ac8.py`); `c1/` (nhật ký đỏ/xanh, `mutate_c1.py`, `mutation_run.log` và 10 nhật ký đột biến, `e2e_full.log`, `build_final.log`, ảnh chụp 480/800/1024 px, số đo tràn ở 480 px); `regression/` (nhật ký backend 961 passed).
