# Focused Fix cuối: sửa hai ca E2E đỏ (#98) và chặn forkserver không phản hồi (#99) (2026-12-18)

Nhánh `feature/self-study-mvp`, chưa push. Chủ dự án duyệt D1–D7 trên [bản đề xuất](self-study-99-followup-2026-12-18.md) (điều tra, số đo, phương án O1–O9). Tuần tự, không subagent, không LLM thật, không dependency, không push hoặc merge, không đổi workflow, `api_contract.json`, route, schema, quy tắc Toán. Mặc định vẫn `spawn`.

**Kết luận.** Mã và test xong trên macOS: G1–G5 và J1–J10 đạt (bảng 2), L1–L3 **chưa xác minh được** (cần Linux/CI; công cụ đã vào `scripts/quality/`). Phần "Chưa chạy" ở mục 4 ghi đúng những bước chưa thực hiện lúc viết. **M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING; #76 chưa ký; AC8 CHƯA XÁC MINH.**

## 1. Commit (không trailer Co-Authored-By, theo ghi chú của chủ dự án)
| Commit | Nội dung |
|---|---|
| `4db8829` | `fix(self-study)`: `openedRef`/`checkerRef` trong `useMachineChecks`, `.ss-note .ss-basis { min-height: 3em }`, spec mới `e2e/self-study-scene-open.spec.js` (D1) |
| `a9e85f2` | `fix(jobs)`: cổng "lượt khởi động bỏ dở chưa được trả lời" (ngưỡng 1) và dừng server không phản hồi lúc thoát (D2, D3); `test_jobs_runner.py`, `test_jobs_stalled_forkserver.py` mới |
| `ffb45cb` | `chore(scripts)`: `ac8_report.py`, `job_memory_probe.py` (D5) |
| (commit tài liệu) | AGENTS.md §5 và §10, `infra/env.example`, PROGRESS.md, bản này |

Tệp đổi (12, trần 15): `SelfStudyScenes.jsx`, `selfStudy.css`, `e2e/self-study-scene-open.spec.js` (mới), `services/jobs.py`, `tests/test_jobs_runner.py`, `tests/test_jobs_stalled_forkserver.py` (mới), `scripts/quality/ac8_report.py` (mới), `scripts/quality/job_memory_probe.py` (mới), `AGENTS.md`, `infra/env.example`, `PROGRESS.md`, bản này (mới). `job_entries.py` không cần đổi.

## 2. Acceptance Criteria → test → bằng chứng (macOS, Python 3.13.7, Chrome 159.0.8154.112 và Chromium 156 đi kèm Playwright 1.64.1)
| AC | Test (seam) | Trước khi sửa (HEAD) | Sau khi sửa |
|---|---|---|---|
| G1 mở Cảnh trong cùng tác vụ với commit không bị mất; máy chủ được hỏi đúng một lần; nhãn chỉ khi `valid` | `self-study-scene-open.spec.js` ca 1 (S1) | đỏ: nhãn không hiện sau 25 s (29,8 s) | xanh 4,3 s; ×5: 5/5 Chrome, 5/5 Chromium |
| G2 `self-study-learn.spec.js:122` không đổi spec | tệp gốc, không sửa | đỏ (điều tra) | 5/5 Chrome, 5/5 Chromium |
| G3 mở Cảnh không đổi chiều cao "Căn cứ đáp án" ở 800/1440/1920 px | spec mới, 3 ca | đỏ: 19,5 px thay vì 39 ở cả ba | xanh; ×5 hai trình duyệt |
| G4 lần nhấn đầu vào nút của Cảnh chưa mở không bị mất | spec mới, 3 vị trí (≈400 là đáy vùng cuộn nên nút bị kẹp, 700, 940 px) | đỏ: nút dịch 0,5 / 19,5 / 19,5 px; ở 700 và 940 lần nhấn đầu rơi vào `LI` ("Hình nguồn chờ đối chiếu lại" không hiện) | xanh; ×5 hai trình duyệt |
| G5 `self-study-sources.spec.js:28` không đổi spec | tệp gốc, không sửa | đỏ (điều tra) | 5/5 Chrome, 5/5 Chromium |
| G6 không đổi gì khác | `npm test`, build, E2E toàn bộ | — | xem mục 3 |
| J1 lượt `math.*` kế không chờ server, ra đúng kết quả qua `spawn`; lượt đã timeout không chạy lại | `test_while_a_start_the_job_gave_up_on_is_unanswered_…` (S2) | đỏ: lượt kế chờ hết hạn `job_timeout` | xanh |
| J2 tồn đọng có trần (kể cả nhiều yêu cầu đồng thời, nhiều runner) | `test_a_silent_server_leaves_one_start_behind_…`, `test_many_math_jobs_at_once_…` (12 luồng), `test_the_gate_belongs_to_the_server_…` (S2) | đỏ | xanh: 1 luồng, ≤ 2 descriptor, 1 yêu cầu tới server, mọi kết quả có cấu trúc |
| J3 tự lành | `test_when_the_server_answers_…` và ca đặc trưng `…slow_to_answer…` (S2) | đỏ | xanh |
| J4 ingest và mọi ca đặc trưng không đổi khi cổng mở | 12 ca đặc trưng chạy thêm ở biến thể fixture `forkserver-while-unanswered`; `test_while_a_start_is_unanswered_other_jobs_spawn_…` (S2/S5) | 9 đỏ (cần cổng), 3 biến thể và ca ingest xanh | xanh |
| J5 `RLIMIT_NOFILE` thấp (64), server thật bị `SIGSTOP`, 30 lượt | `test_thirty_math_jobs_against_a_stopped_server_…` (S3) | đỏ (`OSError` thô từ lượt 9) | xanh: lượt 1 `job_timeout`, 29 lượt `verified`, server dùng lại sau `SIGCONT` |
| J6 thoát ≤ 10 s, server dừng bị gỡ; server đã trả lời thì không bị giết | `test_leaving_with_an_unanswered_start_…`, `test_a_server_that_answered_before_the_process_left_is_not_stopped` (S3) | ca 1 đỏ (treo > 20 s); ca 2 xanh (chưa có gì để giết) | xanh |
| J7 một cảnh báo mỗi lần cổng mở, một dòng thông tin khi đóng | `test_the_gate_is_warned_about_once_per_opening_…` (S2) | đỏ | xanh |
| J8 `spawn` mặc định không đổi | `test_in_spawn_mode_nothing_consults_the_gate_…` và các ca `LESSONAI_JOB_START` có sẵn (S2/S5) | xanh (đặc trưng) | xanh; đột biến, mục 3 |
| J9 hợp đồng với thư viện chuẩn và an toàn pid (D3) | `test_the_standard_library_still_keeps_…` + 11 ca `_our_forkserver` (S4) | đỏ | xanh; bản thô (đọc thẳng thuộc tính rồi `SIGKILL`) đỏ ở 10 ca: để lọt pid 0, 1, −1, `True`, chuỗi, số thực, chính tiến trình, tiến trình cha, pid đã dọn, và thuộc tính bị xóa |
| J10 không đổi hợp đồng ngoài | `make lint`: 1 kept, 0 broken; import `jobs.py` không khởi động tiến trình; 12 tệp | — | đạt |
| L1 CI Ubuntu chạy AC8, `ac8_report.py` thoát 0 | `scripts/quality/ac8_report.py backend-tests.xml` | — | **KHÔNG XÁC MINH ĐƯỢC ở đây** (không push, không có Linux); trên junit macOS: R1, R2 `skipped` → thoát 3 |
| L2 đo bộ nhớ trên Ubuntu | `scripts/quality/job_memory_probe.py` | — | **CHƯA ĐO**; macOS (`ps`, RSS đếm trùng): `spawn` 2 worker ≈ 121,6 MiB; `forkserver` 2 worker + server ≈ 130,1 (server 56,0) |
| L3 đo lại số Linux | J2, J5, J6 nằm sẵn trong bộ test nên CI Ubuntu sẽ chạy; `ac8_report.py` in trạng thái của chúng | — | **CHƯA XÁC MINH**; mặc định vẫn `spawn`, `auto` chưa tồn tại |

**Red trên HEAD.** Hai tệp test backend mới đặt trên bản sao `jobs.py` ở HEAD (`git archive`): **29 failed, 51 passed, 3 skipped** (143,7 s). 51 ca xanh gồm các ca có sẵn (spawn, forkserver), 3 biến thể không cần cổng, ca ingest (J4), ca spawn (J8) và ca "server đã trả lời không bị giết" (J6b); chúng được chứng minh bằng đột biến ở mục 3, không bằng đỏ trên HEAD.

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
| `pytest tests/test_jobs_runner.py tests/test_jobs_stalled_forkserver.py tests/test_math_gate_start_methods.py` | 83 passed, 3 skipped (ca Linux ×3) trong 67,0 s |
| `make lint LINT_IMPORTS=<venv>/bin/lint-imports` | 1 kept, 0 broken |
| `scripts/quality/ac8_report.py` trên junit tổng hợp đạt / hỏng / junit macOS thật | thoát 0 / 1 / 3 |
| `scripts/quality/job_memory_probe.py --workers 2 --hold 2.0` (2 lần) | cả hai: mọi lượt `verified`, 2 worker được đo cả hai cách |

**Chưa chạy lúc viết bản này (cập nhật bên dưới khi chạy):** bộ backend đầy đủ (`spawn` và `LESSONAI_JOB_START=forkserver`), `npm test`, `npm run build`, E2E toàn bộ, đột biến phần mới, kiểm `pmset -g log` về giấc ngủ của máy. Pin còn 17% (ước 0:37) lúc bắt đầu bước này nên tài liệu được ghi trước. Không chạy: Linux/CI, `vite dev` (StrictMode), Docker.

## 5. Quyết định D1–D7 và việc để lại
- **D1, D2, D3, D5:** thực hiện như trên. **D4 (backlog, không làm):** (O6) `run()` giữ `self._lock` suốt `_launch`, nên lượt `math.*` đang chờ server làm lượt khác (kể cả `ingest.*`) chờ tối đa một hạn ở lần bỏ cuộc đầu; (O7) `OSError(EMFILE)` do hết descriptor vì lý do khác vẫn hạ forkserver vĩnh viễn và ra lỗi thô thay vì mã tác vụ. **D6:** đưa E2E vào CI là phiên riêng (cần quyền sửa workflow); hiện lưới an toàn của #98 chỉ cục bộ. **D7:** xem mục 6.
- Phát hiện ngoài phạm vi: các commit `ac4db30`, `82a47b6`, `57738de`, `ce76a8d`, `93267f1`, `ccd868a`, `c0b865c` mang trailer `Co-Authored-By` trái ghi chú của chủ dự án; không viết lại lịch sử (bị cấm).
- Quyết định cần con người: đẩy nhánh để CI Ubuntu chạy AC8 và J2/J5/J6 (L1, L3); ngưỡng bộ nhớ trước khi xét `auto` (L2); hai việc ngoài phạm vi trên.

## 6. D7: vé
(Cập nhật sau khi ghi chú lên #98 và #99.)
