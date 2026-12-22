# Khảo sát #99: chi phí kiểm lại bằng chứng máy, phương án tối ưu nhỏ nhất (2026-12-18)

> **Trạng thái (cập nhật 2026-12-18):** chủ dự án đã duyệt phương án B (`forkserver` nạp sẵn SymPy, chỉ `math.*`) với bảy quyết định (mặc định `spawn`, bật bằng `LESSONAI_JOB_START`, không khởi động trước, không gom lượt, dự phòng `spawn` chỉ khi không khởi tạo được). Đã triển khai và đo: [self-study-99-forkserver-2026-12-18.md](self-study-99-forkserver-2026-12-18.md). Phần dưới giữ nguyên như lúc khảo sát; chỗ khác với bản triển khai: mặc định là `spawn` (không còn `auto`), không khởi động trước server.

Nhánh `feature/self-study-mvp`, HEAD lúc đo `82a47b6`, chưa push. **Phiên này chỉ khảo sát và đề xuất: không sửa mã sản phẩm, không đổi test, không đổi quy tắc kiểm chứng, phân loại câu hỏi hay phạm vi Toán.** Mọi bản thử nằm trong `reports/self-study-99-survey-2026-12-18/` (git-ignored, đường dẫn mới theo AGENTS §9). Không gọi LLM thật, không subagent, không worktree, không dependency.

Máy đo: macOS, Python 3.13.7, load average 8–13 suốt phiên (máy đang bận). Số tuyệt đối thiên cao; so sánh chỉ có nghĩa khi đo cạnh nhau trong cùng một lượt (E2).

## 1. Nguyên nhân đã xác minh
Mỗi lượt Cổng toán là `JobRunner.run` → một tiến trình `spawn` mới → `import` worker → `import sympy` → tính. Trung vị 7 lần mỗi mục, mỗi lần một trình thông dịch mới (`e1_result.json`):

| Bước | Trung vị |
| --- | --- |
| Python trống | 0,029 s |
| `import lessonai.services.jobs` / `math_worker` (chưa có sympy) | 0,071 / 0,077 s |
| `import sympy` | 0,317 s |
| Trong một tiến trình đã nạp: lượt `math.derivative` đầu / thứ hai / thứ ba | 0,022 / 0,001 / 0,001 s |
| Một lượt `JobRunner.run` đầy đủ (E2, 8 lần) | **0,375 s** (0,34–0,50) |

**Kết luận.** Khoảng 90% mỗi lượt là khởi động trình thông dịch và nạp sympy; phép tính thật chỉ 1–22 ms. Giả thuyết của #99 đúng.

**Giả thuyết số đo FF1.2 (~7 s mỗi câu, 1,7 s mỗi lượt) nay được xác minh** (`e4_result.json`): spawn nạp lại `__main__` của tiến trình cha. Với script có `import lessonai.main` ở đầu tệp, một lượt tăng từ 0,35 s lên 2,0 s (6 lượt, trung vị). Đó là sản phẩm của cách đo, không phải của server chạy bằng `python -m uvicorn`: `multiprocessing.spawn._fixup_main_from_name` bỏ qua mọi module tên `*.__main__`, và số đo trình duyệt ở bản bàn giao trước (≈ 0,36 s mỗi lượt) khớp trường hợp này. **Cảnh báo cho mọi phương án:** cách khởi chạy khác (script console `uvicorn`, một script có import nặng ở đầu tệp) khiến mỗi tiến trình con chạy lại `__main__`, kể cả với forkserver (1,6 s mỗi lượt, đo cùng lượt). Lệnh chạy chuẩn của AGENTS §6, `Makefile` và Playwright đều dùng `python -m uvicorn`.

## 2. Số đo gốc giữ để so sánh (trình duyệt thật + `uvicorn` thật, 2 lượt lặp, load 10–15)
Lạnh = lần mở Học đầu sau khi khởi động máy chủ; ấm = mở lại ngay sau. `f3` = đáp án + 3 phương án nhiễu công thức (4 lượt Cổng toán mỗi câu), `f0` = 3 phương án nhiễu bằng lời (1 lượt mỗi câu).

| Số câu | `f3` lạnh (s) | `f3` ấm (ms) | `f0` lạnh (s) | `f0` ấm (ms) | Lượt Cổng toán lạnh (`f3` / `f0`) |
| --- | --- | --- | --- | --- | --- |
| 1 | 1,93 / 1,99 | 21–127 | 0,89 / 0,87 | 38–75 | 4 / 1 |
| 5 | 6,93 / 8,00 | 21–127 | 1,88 / 1,88 | 38–75 | 20 / 5 |
| 10 | 14,53 / 14,53 | 21–127 | 4,38 / 3,90 | 38–75 | 40 / 10 |

Khi ấm: 0 lượt Cổng toán (bộ nhớ đệm `_PROVEN` của tiến trình). Số này **chưa đo lại ở phiên này**; kế hoạch §6 đo lại cả hai nhánh cạnh nhau.

## 3. Các phương án so sánh (E2, cùng lượt, cùng máy)
| Phương án | Ý tưởng | Đo được | Giữ cách ly từng lượt | Chạm vào |
| --- | --- | --- | --- | --- |
| **0. Hiện tại** | một `spawn` mỗi lượt | 0,375 s mỗi lượt; 4 lượt nối tiếp 1,47–1,73 s; 4 lượt song song (2 chỗ) 0,81 s | có | không |
| **A. Gom lượt trong một tiến trình** | một tiến trình chạy cả các lượt của một câu | 4 lượt trong 1 tiến trình 0,38–0,42 s (≈ 3,8× nhanh hơn 4 tiến trình); một lượt lỗi không kéo lượt khác (đã thử: lượt đọc không được trả `expression_invalid`, hai lượt kia vẫn `failed`) | **không**: một lượt treo giết cả lô, hạn 5 s phải tính theo lô, phải chạy lại từng lượt còn lại | `assessment.py` (đổi từ gọi `check_claim` rải rác sang gom trước rồi chạy: vòng `_distractor_verdict` thoát sớm khi gặp `double`), `math_spec.py`, `jobs.py` |
| **B. `forkserver` nạp sẵn sympy** | cùng `JobRunner`, cùng một tiến trình mỗi lượt, chỉ đổi cách khởi động: tiến trình con được `fork` từ một server đã `import sympy` và worker | **0,047 s mỗi lượt** (trung vị 8 lần, 0,038–0,052), **~8× nhanh hơn**; 4 lượt song song 0,10 s (so 0,81 s); kết quả giống hệt `spawn`; lượt đầu 0,31 s (khởi động server một lần) | **có**: mỗi lượt vẫn là một tiến trình riêng, fork từ server sạch không chạy việc nào | chỉ `jobs.py` |
| **C. Pool worker sống lâu** | tiến trình giữ sympy, nhận nhiều lượt | không đo (loại) | **không**: trạng thái và bộ nhớ rò giữa các lượt, treo phải giết rồi dựng lại cả worker | `jobs.py`, mô hình lỗi |
| **D. Đệm bền qua khởi động lại** | ghi `_PROVEN` ra đĩa | không đo (loại) | n/a | đổi mô hình tin cậy (một kết luận cũ thay cho lượt chạy hiện tại), khóa phải gồm phiên bản quy tắc và phép kiểm; cần quyết định riêng |
| **E. Chạy song song ở phía gọi** | 2 câu hoặc 2 phương án nhiễu cùng lúc | tối đa ~1,8–2× (hai chỗ); `wait_timeout=1` của `JobRunner` biến tranh chấp thành `job_busy` → `gate_unavailable` → "chưa xác minh" | có | `assessment.py`/Learn |

**Đề xuất: phương án B, phạm vi chỉ `math.*`.** Lý do: nhỏ nhất (một tệp sản phẩm), nhanh hơn A gấp 2 lần trên mỗi câu và nhanh với mọi lượt (kể cả Bảng biến thiên 5 tiến trình nối tiếp), không đổi dòng nào ở `assessment.py`/`math_spec.py`/`math_worker.py`, giữ nguyên mô hình "một tiến trình, một lượt, có hạn, giết được". A+B cộng lại chỉ tiết kiệm thêm ~0,14 s mỗi câu 4 lượt, không đáng.

## 4. Đánh giá phương án B theo từng tiêu chí
Kết quả thử ở `e3_result.json`, `e2_result.json`.

| Tiêu chí | Hiện tại (`spawn`) | Phương án B | Bằng chứng / còn thiếu |
| --- | --- | --- | --- |
| **Timeout** | hạn 5 s tính từ lúc `start`, `poll` rồi `terminate`/`kill` | không đổi; phần hạn dành cho tính toán tăng (thôi mất 0,3–2 s nạp sympy dưới tải), nên bớt `job_timeout` giả | treo vô hạn → `job_timeout` sau 1,1 s với hạn 1 s (đã đo); con bị `terminate()` trong 3 ms |
| **Cách ly lỗi** | mỗi lượt một tiến trình | như cũ: server không bao giờ chạy việc, chỉ giữ module đã nạp; con crash → `job_crashed` (đã đo, `os._exit`) | sympy cache toàn cục nằm trong con, không rò sang lượt sau (server chưa tính gì) |
| **Bộ nhớ** | ~54 MiB đỉnh mỗi tiến trình (có sympy) | thêm một server thường trực giữ sympy (~27 MiB RSS trên macOS, số `ps` nén nên **chưa đáng tin**); con dùng chung trang copy-on-write | **chưa đo trên Linux.** `RLIMIT_AS = 1,5 GiB` đặt ở `_entry` trong con trên Linux: con kế thừa không gian ảo của server, cần xác nhận không chạm trần. CI Ubuntu là nơi đo |
| **Cache** | `_PROVEN` trong tiến trình, tối đa 256, chỉ lưu kết luận chắc chắn | **không đổi** (không đệm bền, không đổi khóa) | lạnh sau mỗi lần khởi động vẫn đúng như hiện tại; lượt đầu thêm ~0,3 s dựng server (một lần) |
| **Concurrency** | 2 chỗ, hàng đợi 10, `wait_timeout=1` | **không đổi** | 4 lượt song song 0,10 s, tất cả `failed` đúng |
| **Phục hồi** | mỗi lượt độc lập | server bị `SIGKILL` → lượt kế tự dựng lại server và vẫn `verified` (0,30 s); thêm nhánh dự phòng: `start` lỗi thì dùng `spawn` cho lượt đó | đã đo; không còn tiến trình mồ côi sau khi script thoát |
| **Môi trường** | con thừa kế môi trường hiện tại của cha | **con thừa kế môi trường lúc server khởi động** (đã chứng minh: biến đặt sau không thấy được) | worker `math.*` không đọc biến môi trường (đã kiểm), nhưng `ingest.*` có thể; vì vậy **chỉ `math.*` dùng forkserver, `ingest.*` giữ `spawn`** |
| **Nền tảng** | mọi nơi | `forkserver` không có trên Windows | dự phòng `spawn` khi `forkserver` không có trong `get_all_start_methods()`; công tắc `LESSONAI_JOB_START=spawn` |
| **Test hiện có** | **không có test nào cho `JobRunner`** (timeout, crash, kill, busy) | phải viết trước để chốt hành vi cũ | xem §5 |

## 5. Đề xuất nhỏ nhất, Acceptance Criteria, seam TDD
**Thay đổi.** Chỉ `app/backend/src/lessonai/services/jobs.py`: `JobRunner` nhận cách khởi động (`auto` | `spawn` | `forkserver`, mặc định `auto`, ghi đè bằng `LESSONAI_JOB_START`); `auto` dùng `forkserver` cho tác vụ `math.*` khi có, `spawn` cho `ingest.*` và khi thiếu hoặc lỗi; nạp sẵn `lessonai.services.math.math_worker` và `sympy` ở server. Không đụng quy tắc, `api_contract.json`, frontend, schema. Khởi động trước server lúc ứng dụng chạy (bỏ 0,3 s của lượt đầu) là bước tùy chọn thứ hai, để quyết định riêng.

**Acceptance Criteria.**
1. Kết luận giống hệt: với một bộ ≥ 30 mệnh đề đủ chín loại, đủ `verified`/`failed`/`unverified` (ngoài phạm vi, đọc không được, không có phép kiểm), `verify_claim` trả cùng từng trường dưới `spawn` và `forkserver`.
2. Cách ly: hai lượt liên tiếp là hai tiến trình khác nhau; trạng thái toàn cục một lượt đổi không thấy ở lượt sau.
3. Hạn: treo → `job_timeout` trong hạn cộng ≤ 0,5 s và không còn tiến trình con; crash → `job_crashed`; lỗi worker → cùng `code` như `spawn`.
4. Phục hồi: giết server thì lượt kế vẫn ra đúng kết luận (dựng lại hoặc dự phòng `spawn`), không bao giờ ra kết luận sai hay treo.
5. Dự phòng và công tắc: thiếu `forkserver` hoặc `LESSONAI_JOB_START=spawn` thì dùng `spawn` và kết quả như AC1.
6. `ingest.*` luôn `spawn` (môi trường mới nhất của cha).
7. Hàng đợi và chỗ giữ nguyên: quá `capacity` vẫn `job_busy`, `concurrency=2`.
8. Trên Linux (CI): trần `RLIMIT_AS`/`RLIMIT_CPU` vẫn được đặt trong con. Ca này đánh dấu chỉ chạy trên Linux, kèm lý do bỏ qua ở macOS (AGENTS §7).
9. Hiệu năng (đo ở §6): trung vị một lượt giảm ≥ 5× cùng lượt đo; mở Học lạnh 10 câu `f3` ≤ 30% của nhánh `spawn` đo cạnh nhau; lượt ấm không chậm hơn quá 20 ms.
10. Số lượt Cổng toán không đổi (4N lạnh `f3`, N lạnh `f0`, 0 ấm); `assessment.py`, `math_spec.py`, `math_worker.py`, `api_contract.json` và frontend không có thay đổi trong diff.

**Seam TDD** (theo `tdd`: chỉ test tại ranh giới đã thống nhất, từng lát dọc đỏ → xanh).
| Seam | Bắt được | Không bắt được |
| --- | --- | --- |
| S1. `JobRunner.run` với `entry` thay được (hàm giả: treo, crash, báo lỗi, báo pid/môi trường) và tham số cách khởi động. Lát 0: **test đặc trưng cho `spawn` hiện tại** (AC3, AC7: hiện chưa có), đạt ngay. Lát 1..n: cùng test chạy cho `forkserver`, rồi `auto`/dự phòng/công tắc | AC2–AC7, kể cả ca giết server | Linux thật, kết quả Toán |
| S2. `math_spec.verify_claim` trên bộ mệnh đề cố định, so hai cách khởi động | AC1 | cách ly và hạn |
| S3. `POST /assessment/verify` hiện có (`test_self_study_*`) chạy lại nguyên | không hồi quy API, AC10 | hiệu năng |
| S4. Test chỉ chạy Linux cho `RLIMIT_*` | AC8 | macOS |
| S5. Benchmark (không phải test đơn vị) | AC9 | đúng đắn |

Đột biến cần bắt: tắt dự phòng khi `start` lỗi; cho `ingest.*` đi `forkserver`; bỏ nạp sẵn (test hiệu năng đỏ); nới hạn; mất `terminate`.

## 6. Kế hoạch benchmark trước/sau
- Một mã, hai nhánh bằng `LESSONAI_JOB_START=spawn|forkserver`; đo **xen kẽ** (spawn, fork, spawn, fork…) trong cùng một giờ để cùng điều kiện tải; ghi `uptime` trước và sau mỗi mục.
- **Vi đo** (như `e2_options.py`): một lượt `JobRunner.run`, 8 lần, trung vị và biên; 4 lượt song song.
- **Mở Học** (như `zz-probe99.spec.js`): 1, 5, 10 câu × `f3`/`f0` × lạnh (máy chủ mới) / ấm, **≥ 5 lượt lặp mỗi ô** (bản gốc chỉ 2), báo trung vị và khoảng; đếm lượt Cổng toán bằng cách bọc `assessment.verify_claim`.
- Giữ bảng §2 làm bản gốc; ghi cùng ô sau tối ưu cạnh bản gốc, không ghi đè.
- Ước tính (không phải số đo) từ vi đo: `f3` 10 câu lạnh ≈ 40 × 0,05 s ≈ 2 s (từ 14,5 s); `f0` 10 câu ≈ 0,5–0,8 s; lượt ấm không đổi.
- Trên Linux CI: RSS của server forkserver và của con, kèm AC8. Không thể đo ở máy này.

## 7. Điều chỉ chủ dự án quyết định
1. Duyệt chạm `jobs.py` (AGENTS §9 "Ask first": giới hạn tiến trình/worker) với phương án B, phạm vi `math.*`.
2. Mặc định `auto` (nhanh, có dự phòng) hay mặc định `spawn` với `forkserver` chỉ bật bằng biến môi trường.
3. Có khởi động trước server khi ứng dụng chạy (thêm một chỗ vào `main.py`) hay để lượt đầu trả 0,3 s.
4. Chấp nhận rằng AC8 chỉ được xác nhận trên CI Ubuntu, không ở máy macOS này.
5. Đệm bền (phương án D) và gộp lượt (A) giữ ngoài phạm vi, trừ khi bạn nêu lý do.

## 8. Không làm trong phiên
Không sửa mã sản phẩm, test hay tài liệu hợp đồng ngoài hồ sơ này và `PROGRESS.md`. Không đổi trạng thái M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 (vẫn MISSING), #76 chưa ký.

## Bằng chứng
`reports/self-study-99-survey-2026-12-18/`: `e1_breakdown.py`/`e1_result.json` (thành phần chi phí), `e2_options.py`/`e2_result.json` (so sánh `spawn`, gom lượt, `forkserver`), `e3_robustness.py`/`e3_result.json` (treo, crash, giết server, môi trường), `e4_main_reimport.py`/`e4_result.json` (ảnh hưởng của `__main__` nặng). Bản đo gốc: `reports/self-study-99-probe-2026-12-18/`.
