# Focused Fix cuối: hai ca E2E đỏ (#98), forkserver không phản hồi (#99), chuẩn bị xác minh Linux — điều tra và đề xuất (2026-12-18)

Nhánh `feature/self-study-mvp`, HEAD lúc bắt đầu `843d71d`, chưa push. Chủ dự án đã chấp nhận triển khai và benchmark #99 trên macOS và giữ `spawn` làm mặc định. Phiên này **chỉ điều tra, khảo sát và đề xuất**: tuần tự, không subagent, không worktree, không gọi LLM thật, không thêm dependency, không push hoặc merge. **Không sửa mã sản phẩm hay test được theo dõi**; mọi bản sửa thử chạy trên bản sao trong thư mục tạm của phiên. Dừng chờ duyệt thiết kế (mục 3.6). Bằng chứng cục bộ: `reports/self-study-99-followup-2026-12-18/` (README ở đó; `reports/*` bị Git bỏ qua theo ADR 0012).

**Kết luận.**
1. **Hai ca E2E đỏ là lỗi sản phẩm do #98, không phải lỗi test và không do #99.** Learn: sự kiện mở Cảnh rơi vào khoảng ≈ 16 ms giữa lúc workspace gắn vào và lúc bộ kiểm có mặt trong state, nên bị bỏ. Sources: mở Cảnh đổi chữ "Căn cứ đáp án" từ 2 dòng (39,0 px) sang 1 dòng (19,5 px), nút dịch lên giữa lúc nhấn và lúc thả nên lần bấm đầu rơi vào `LI` chứ không vào nút. Tái hiện xác định (không phụ thuộc tốc độ của Playwright) ở cả Chrome 159 và Chromium 156. Bản sửa thử (ref + phát lại các lần mở, giữ chiều cao đoạn chữ) làm hai ca xanh 5/5 trên hai trình duyệt, toàn bộ E2E 95/95, **hai spec gốc không sửa**.
2. **Forkserver không phản hồi: đã đo bằng server thật bị `SIGSTOP`** (trước đây chỉ mô phỏng). Mỗi lượt bỏ cuộc để lại 1 luồng và **7 descriptor** (macOS; số "2 descriptor" của bản bàn giao #99 là sai, xem mục 5). Không có chặn trên: tới khi cạn descriptor thì mọi lượt, kể cả `spawn`, ra `OSError` thô (API trả 500 `internal_error`), và tiến trình không thoát được. Đề xuất: một cổng tự lành "khởi động đã bỏ chưa được trả lời" cộng việc dừng server không phản hồi lúc thoát. Bản thử giữ phần tồn đọng ở 1 luồng/7 descriptor và thoát bình thường. **Nó đổi một ca đặc trưng đã duyệt ở #99 và mở rộng điều kiện dùng `spawn`: cần quyết định D2.**
3. **Đề xuất AC (G1–G6, J1–J10, L1–L3), seam TDD (S1–S5), 11–13 tệp (trần 15), 3–4 commit** ở mục 3, và bảy quyết định D1–D7 ở mục 3.6.
4. **Xác minh Linux đã chuẩn bị, chưa chạy.** CI hiện có đã chạy các ca AC8; công cụ đọc kết quả và đo bộ nhớ sẵn ở mục 4. **AC8 vẫn CHƯA XÁC MINH, bộ nhớ trên Linux chưa đo, mặc định chưa đổi, `auto` chưa tồn tại.** M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING; #76 chưa ký.

## 1. Hai ca E2E đỏ: lỗi sản phẩm của #98

### 1.1 Cách điều tra
Bản dựng giao diện **có thiết bị đo** (`patch_probe.py` chỉ thêm `console.log('[probe] <performance.now> …')` vào bản sao), `trace: 'on'`, mỗi `trace.zip` gộp thành một dòng thời gian (hành động của test, console, request `/api/`) trên cùng một đồng hồ. Chạy với Chrome hệ thống 159.0.8154.112 (tự cập nhật lúc 05:27 cùng ngày) và với Chromium 156 đi kèm Playwright 1.64.1. Máy chạy pin, load ≈ 5. Hai spec dùng trong mọi lượt chạy giống từng byte `app/frontend/e2e/` (`cmp`). Không thêm retry, skip hay nới assertion.

### 1.2 Ca Learn (`self-study-learn.spec.js:122`)
Sau "Về workspace", `SelfStudyOutline.jsx` gắn lại `SelfStudyScenes`. `useMachineChecks` (#98) tạo bộ kiểm trong `useEffect` rồi mới đưa vào state; `open()` bỏ sự kiện nếu `checker` (state) còn `null`. Cảnh chỉ được mở bởi `onFocusCapture`/`onClickCapture` của `<li>`, không có đường nào mở lại sau đó.

| Mốc (trace `inst_learn_1`, đồng hồ trang) | ms từ `Learn onClose` |
|---|---|
| `Learn onClose → setLearning(false)` | 0 |
| `hook effect: creating checker` | +2 |
| `focusCapture INPUT` rồi `hook open() … checker present: false` | +10 (**sự kiện bị bỏ**) |
| `checker pump start` (bộ kiểm đã đồng bộ) | +18 |

Các lượt khác: effect +1..+2, focus +8..+10, đồng bộ +15..+18. Không có request `assessment/verify` nào; nhãn "Câu trắc nghiệm · đã kiểm bằng máy" không hiện và `expect` chờ hết 25 s (`SERVER_FIGURE_TIMEOUT`). Lỗi HTTP trong trace (401 `recovery_required`, 409 `visual_needs_review`, 410 `result_payload_removed`) là hành vi thiết kế, không liên quan.

**Tái hiện xác định, không phụ thuộc Playwright (L1/L2).** L1 cho trang tự `focus()` Cảnh trong cùng tác vụ với lần commit của React (qua `MutationObserver`); L2 chờ tin nhắn `checker pump start` rồi mới focus. Trước khi sửa: **L1 nhãn hiện 0/5 ở Chrome 159 và 0/5 ở Chromium 156; L2 5/5 và 5/5** (`rep_L_system.log`, `rep_L_bundled.log`). Spec gốc: 0/5 và 0/3. Người dùng thật khó chạm cửa sổ ≈ 16 ms; công cụ tự động chạm được (và có thể cả công nghệ hỗ trợ, chưa đo). Đây vẫn là lỗi mã (sự kiện của người dùng bị bỏ), nên sửa ở sản phẩm. Test không thể "chờ bộ kiểm sẵn sàng" vì giao diện không có tín hiệu nào cho điều đó, và thêm chờ/retry bị cấm.

### 1.3 Ca Sources (`self-study-sources.spec.js:28`)
Trước #98 đoạn "Căn cứ đáp án" là chữ tĩnh (`machine ? 'Cổng toán kiểm chứng' : 'chưa có phép kiểm máy'`). Từ #98 chữ phụ thuộc trạng thái bộ kiểm: chưa mở (dài, **2 dòng = 39,0 px**) → đang kiểm (**1 dòng = 19,5 px**) → hợp lệ (1 dòng). Mở Cảnh bằng mousedown (focus) làm render lại giữa mousedown và mouseup:

| Mốc (trace `inst_sources_1`) | ms từ `Learn onClose` |
|---|---|
| `focusCapture BUTTON` + `open() … checker present: true` (mousedown) | +67 |
| `clickCapture LI` (mouseup; **đích là `LI`, không phải nút**) | +69 |
| `verify answered ["valid"]` | +81 |

Nút `Đánh dấu hình cần đối chiếu lại` dịch **lên** từ y = 966,0 còn 946,5 (−19,5 px) giữa nhấn và thả; `click` được phát cho tổ tiên chung (`LI`) nên `onClick` của nút không chạy và "Hình nguồn chờ đối chiếu lại" không bao giờ hiện (hết 5 s chờ của spec).

**Điều kiện thật (S3, nhấn bằng chuột kiểu người, nút ở 4 vị trí cuộn):** nút ở đáy vùng cuộn (muốn top 120 và 400 nhưng không cuộn thêm được nên đều là 664; trình duyệt kẹp lại vị trí cuộn khi nội dung co lại nên bù gần hết, giải thích này là suy luận, chưa kiểm riêng): dịch −0,5, đạt, đích `BUTTON`. Nút ở top 700 và 940: **dịch −19,5, không đạt, đích `LI`** (`probe_s3.log`, `pre_S3b.log`). Nên người dùng thật cũng mất lần bấm đầu vào nút nằm dưới đoạn đó khi trang chưa cuộn tới cuối. Đã đo với nút "Đánh dấu hình cần đối chiếu lại"; các nút khác dưới đoạn đó dịch cùng mức theo bố cục nhưng chưa đo riêng. Đối chứng S0b (Cảnh đã mở và ổn định trước khi nhấn): đạt. Cả hai trình duyệt đỏ (0/5 và 0/3).

**Độ cao theo độ rộng cửa sổ (`probe_widths`, trước sửa):** đoạn 39 → 19,5 px ở 800, 1024, 1280, 1440 và 1920 px, tức dịch 19,5 px ở mọi độ rộng đã đo (khung văn bản đo được 768 px ở cửa sổ 1440 px; ở độ rộng khác chỉ đo độ cao đoạn, không đo khung). Đã loại giả thuyết "chữ rộng 781,2 px sát khung 768 px": đổi cửa sổ 1455 và 1500 px vẫn đỏ.

### 1.4 Vì sao lúc #98 xanh 95/95: **chưa xác minh**
Không tái hiện được lượt xanh trên HEAD, trên `jobs.py` gốc, hay ở hai trình duyệt. Khác biệt đã biết: Chrome tự cập nhật sau lượt #98, tải máy, pin. Chrome 156 (đi kèm) cũng đỏ nên không do riêng bản Chrome. Ca Learn là cuộc đua thời gian, ca Sources phụ thuộc vị trí cuộn, nên một lượt xanh cũ là khả dĩ mà không cần lời giải thích khác; tôi không có bằng chứng cho nguyên nhân cụ thể.

### 1.5 Bản sửa thử (chỉ trong thư mục tạm; `e2e/fix_prototype/frontend-fix.applicable.diff` áp được lên HEAD, đã kiểm `git apply -p0 --check`)
- `SelfStudyScenes.jsx` (`useMachineChecks`): `openedRef` (các Cảnh đã mở trước khi bộ kiểm có mặt, phát lại vào bộ kiểm khi tạo) và `checkerRef` (bộ kiểm sống, để handler đọc ngay thay vì chờ React render lại); `open` dùng `checkerRef.current`. `AnswerBasis`: `<p className="ss-basis">`.
- `selfStudy.css`: `.ss-note .ss-basis { min-height: 3em; }` (3em × 13 px = 39 px: chỗ cho hai dòng ở mọi trạng thái).
- Không đổi `machineEvidence.js`, API, schema; không đổi spec.

| Bản | Learn Chrome 159 | Learn Chromium 156 | Sources Chrome 159 | Sources Chromium 156 |
|---|---|---|---|---|
| HEAD | 0/5 | 0/3 | 0/5 | 0/3 |
| v1 (chỉ phát lại trong effect) | 1/5 | 3/5 | 5/5 | 5/5 |
| **v2 (phát lại + `checkerRef`)** | **5/5** | **5/5** | **5/5** | **5/5** |

v1 chưa đủ vì lần mở đến sau khi effect tạo bộ kiểm nhưng trước khi React render lại với bộ kiểm trong state (cùng cửa sổ); `checkerRef` đóng cửa sổ đó. Với v2: L1 nhãn hiện 5/5 và 5/5 (HEAD 0/5, 0/5); S3b dịch **0 px** và đạt ở cả 4 vị trí; đoạn "Căn cứ đáp án" giữ **39 px** ở 800–1920 px (HEAD: 39 → 19,5); **toàn bộ E2E 95 passed trong 6,6 phút** (HEAD: 93 passed, 2 failed, theo bản bàn giao #99 mục 7). Ghi chú: ca L2 trong lượt `fix2_S3b` đỏ vì chờ tin nhắn thiết bị đo mà bản sửa (không gắn thiết bị đo) không phát; đó là giới hạn của bộ thí nghiệm, không phải của sản phẩm.

### 1.6 Giới hạn của bản sửa (cần biết, chưa xử lý)
1. `min-height: 3em` đủ cho chuỗi "chưa mở → đang kiểm → hợp lệ". Trạng thái `unverified` kèm lý do dài của máy chủ hoặc `unreachable` có thể cao hơn 2 dòng và đổi chiều cao khi câu trả lời đến (bất đồng bộ). Provider giả không tạo ra các trạng thái đó nên chưa đo.
2. E2E **không chạy trong CI** (CI chỉ `make test-frontend` và `make build`), nên lưới an toàn của bản sửa này là cục bộ.
3. Mỗi lần về workspace từ Learn, `SelfStudyScenes` gắn lại và tập "đã mở" bắt đầu rỗng (mỗi Cảnh phải mở lại, kiểm lại). Đó là hành vi hiện có, không đổi.
4. Chưa chạy bản `vite dev` (React StrictMode gọi effect hai lần); thiết kế `openedRef`/`checkerRef` được viết để chịu điều đó (cleanup xóa `checkerRef`, effect thứ hai tạo bộ kiểm mới và phát lại), nhưng chưa có lượt chạy chứng minh.

## 2. Forkserver không phản hồi

### 2.1 Đo bằng server thật (macOS, Python 3.13.7; `stall/leak_sigstop.py`, `convoy_sigstop.py`)
Server bị `SIGSTOP`; số descriptor tối đa hạ bằng `ulimit -n 64` ở dòng lệnh có chủ đích (máy này mặc định 1 048 576; launchd mặc định 256). Giá trị 64 không có trong log nhưng khớp số liệu: 5 descriptor nền + 8 lượt × 7 = 61, lượt 9 cần 68 > 64. Số liệu đo từ log trong `stall/logs/`:

| Điều đo | Kết quả |
|---|---|
| Phần tồn đọng mỗi lượt bỏ cuộc | **1 luồng `job-start` + 7 descriptor** (6 đầu ống FIFO + 1 socket), cộng dồn tuyến tính: 8 lượt → 8 luồng, 56 descriptor |
| Mỗi lượt | `job_timeout` đúng hạn (0,30–0,31 s với hạn 0,3 s) |
| Cạn descriptor (lượt 9) | `OSError: [Errno 24] Too many open files` **thô** ở lượt 9–12, kể cả `spawn`; `_launch` còn ghi "jobs use spawn from now on" và hạ forkserver vĩnh viễn vì EMFILE. Qua API sẽ thành 500 `internal_error` (theo `unexpected_error` trong `main.py`; chưa gọi qua API), không phải mã tác vụ |
| Thoát tiến trình | **Treo** (bị chặn cứng 20 s rồi giết): server bị dừng giữ ống của resource tracker nên bước hoàn tất của interpreter chờ `waitpid` mãi |
| Server được thả (`SIGCONT`) sau 6 lượt | thả hết trong **0,06 s** (0 luồng, 0 descriptor); lượt kế **0,03 s** qua forkserver |
| Tắc khóa (`run()` giữ `self._lock` suốt `_launch`) | trong lúc một lượt `math.*` chờ server: `ingest.*` chờ 2,8 s rồi chạy (ra `upload_format` vì dữ liệu thử); hai lượt `math.*` đồng thời nhận `job_busy` sau 1,0 s; lượt đầu `job_timeout` 3,0 s (hạn 3 s) |

Ý nghĩa: một lần mở Học 10 câu có 3 phương án nhiễu công thức tạo 4N = 40 lượt `math.*` (số đo #99); với server đứng im, đó có thể là tới 40 lần chờ 5 s và 280 descriptor (macOS) để lại, vượt 256 là mặc định của launchd (chưa chạy kịch bản này nguyên văn; đây là phép nhân từ số đo mỗi lượt). **Linux chưa đo.** Đọc mã stdlib 3.13: `reduction.ACKNOWLEDGE` chỉ bật ở macOS, nên ở Linux luồng không kẹt trong `sendfds` mà kẹt ở `forkserver.read_signed(sentinel)`; dự kiến ≈ 4 descriptor và 1 luồng mỗi lượt, và vẫn treo khi thoát. Đây là suy luận, không phải số đo.

### 2.2 Các phương án
| | Phương án | Giới hạn tài nguyên | Rủi ro / chi phí | Đề xuất |
|---|---|---|---|---|
| O1 | Không làm gì, ghi tài liệu | Không có | Cạn descriptor, treo khi thoát, `OSError` thô | Không |
| **O2** | **Cổng tự lành "có lượt khởi động đã bỏ cuộc mà server chưa trả lời" (module-level, vì forkserver là singleton của tiến trình): trong lúc đó `math.*` mới dùng `spawn`; cổng đóng khi lượt bỏ dở hoàn tất.** Lượt đã timeout không chạy lại | **≤ 1 luồng, ≤ 7 descriptor** (macOS) cả khi server chết hẳn; `_launch` chạy trong khóa nên hai lượt không cùng bỏ cuộc | Mở rộng điều kiện dùng `spawn` (D2); đổi 1 ca đặc trưng; lượt đầu tiên của cơn đứng vẫn mất đủ hạn | **Có** |
| O3 | Bộ ngắt mạch theo ngưỡng N lần liên tiếp + thời gian nguội + lượt thăm dò | Như O2 | Cần đồng hồ và trạng thái bán mở; lượt bỏ dở đã là "lượt thăm dò" tự nhiên | Không (không thêm giá trị so với O2) |
| O4 | Giết server ngay khi bỏ cuộc rồi dựng lại | Thả ngay | Máy tải nặng làm bước nạp sẵn vượt hạn thì server không bao giờ dựng xong (vòng lặp); đọc thuộc tính riêng của stdlib | Không |
| **O5** | **Lúc thoát, nếu sau 2 s kiên nhẫn của `_settle_starts` luồng khởi động còn sống thì dừng (SIGKILL) server không phản hồi** | Hết treo khi thoát | Đọc `multiprocessing.forkserver._forkserver._forkserver_pid` (thuộc tính riêng; có `getattr`, `try/except`, test hợp đồng J9) | **Có (D3)** |
| O6 | Nhả `self._lock` khi `_launch` (hết tắc khóa) | Không | Đổi cấu trúc khóa, phải kiểm lại `close()`/`_closed`, nguy cơ đua; sau O2 chỉ còn ≤ 1 lần mỗi tiến trình | Hoãn |
| O7 | Phân loại `OSError(EMFILE/ENFILE)` thành mã tác vụ có cấu trúc, không hạ forkserver vĩnh viễn vì EMFILE | Không | Đụng phân loại lỗi (quyết định #99-7: giữ nguyên) | Hoãn, ghi nhận |
| O8 | Tự chạy lại lượt đã timeout bằng `spawn` | — | **Bị cấm** theo chỉ đạo | Không |
| O9 | Khởi động trước server khi ứng dụng bật | — | Đã loại ở #99 (quyết định 4: không sửa `main.py`) | Không |

### 2.3 Bản thử của O2 + O5 (bản sao; `stall/proto/jobs-prototype.applicable.diff` áp được lên HEAD)
Cùng kịch bản server bị dừng, ulimit 64:

| | HEAD (12 lượt) | Bản thử (30 lượt) |
|---|---|---|
| Chuỗi lượt liên tiếp | lượt 1–8 `job_timeout`, lượt 9–12 `OSError` thô | lượt 1 `job_timeout` (0,30 s), **lượt 2–30 `ok`** (0,21–0,32 s qua `spawn`) |
| Phần tồn đọng | tăng tuyến tính tới 8 luồng, 56 descriptor | **cố định 1 luồng, 7 descriptor** từ lượt 1 đến 30 |
| Thoát | **treo** (giết sau 20 s) | **mã 0** (9,7 s cả lần chạy, gồm 30 lượt); log "never answered a start; stopping it so the process can exit" |
| Cảnh báo | — | đúng một lần ("has not answered an earlier start; math jobs use spawn until it does") |
| `SIGCONT` sau 6 lượt | thả hết 0,06 s | lượt 1 `job_timeout` (1,01 s), lượt 2–6 `ok`, thả hết **0,06 s**, lượt kế **0,03 s** (forkserver trở lại) |

### 2.4 Va chạm với bộ test hiện có
Chạy `tests/test_jobs_runner.py` và `tests/test_math_gate_start_methods.py` (50 ca) với bản thử trên bản sao: **1 đỏ, 47 đạt, 2 bỏ qua** (hai ca Linux), `stall/logs/proto_vs_existing_tests.log`. Ca đỏ: `test_a_forkserver_that_is_slow_to_answer_cannot_hold_a_job_past_its_deadline_and_is_not_given_up_on`, dòng 355: ngay sau lượt bỏ cuộc (lượt khởi động còn chạy 1 s nữa) lượt kế được kỳ vọng "vẫn fork từ server (`sympy_loaded` True)"; với cổng nó chạy bằng `spawn` (`sympy_loaded` False). Ý định của ca đó ("chậm không phải hỏng, không bỏ server vĩnh viễn") vẫn đúng với O2: cổng đóng ngay khi server trả lời. Chỉ khoảng thời gian trong lúc lượt bỏ dở còn treo là khác. Sửa ca đó (chờ lượt bỏ dở xong rồi mới kỳ vọng forkserver, giữ nguyên các assert còn lại) và thêm ca riêng cho khoảng thời gian có cổng là **thay đổi đặc trưng đã duyệt ở #99**, nên cần D2; không phải làm yếu test. Phương án khác: ngưỡng 2 lượt bỏ dở sẽ giữ nguyên ca cũ (suy luận từ mã, chưa chạy) nhưng để lượt thứ hai mất thêm 5 s và tồn đọng gấp đôi.

## 3. Đề xuất (chờ duyệt; chưa triển khai)

### 3.1 Acceptance Criteria
**Giao diện (#98).**
- **G1.** Mở Cảnh (focus hoặc bấm) ngay khi workspace vừa gắn vào, kể cả trong cùng tác vụ với lần commit của React, không bị mất: Cảnh được mở, máy chủ được hỏi **đúng một lần** cho mỗi câu, nhãn hiện khi và chỉ khi `valid`.
- **G2.** `self-study-learn.spec.js:122` đạt **không đổi spec** (5/5 ở Chrome hệ thống và Chromium đi kèm).
- **G3.** Mở Cảnh không đổi chiều cao đoạn "Căn cứ đáp án" (chưa mở → đang kiểm → hợp lệ) ở 800–1920 px.
- **G4.** Lần nhấn đầu vào nút trong Cảnh chưa mở hoạt động ở mọi vị trí cuộn (nút dịch 0 px, `flagged` ở 4 vị trí).
- **G5.** `self-study-sources.spec.js:28` đạt **không đổi spec** (5/5 ở hai trình duyệt).
- **G6.** Không đổi gì khác: `npm --prefix app/frontend test`, `npm --prefix app/frontend run build` và toàn bộ E2E (95) đạt; không đổi `machineEvidence.js`, API, schema; hai spec gốc nguyên vẹn.

**Cổng khởi động bỏ dở (#99).**
- **J1.** Sau một lượt `job_timeout` do server không trả lời, lượt `math.*` kế (lúc lượt bỏ dở chưa xong) **không chờ server**: chạy `spawn`, ra đúng phán quyết Cổng toán, trong thời gian bình thường của `spawn` (không phải 5 s). Lượt đã timeout không bao giờ chạy lại (worker của lượt đó được khởi động đúng 1 lần).
- **J2.** Phần tồn đọng có trần: với server im lặng, ≥ 10 lượt `math.*` liên tiếp để lại không nhiều hơn 1 luồng `job-start` và số descriptor không lớn hơn sau lượt đầu (không tăng theo số lượt).
- **J3.** Tự lành: khi server trả lời lượt bỏ dở, worker đến muộn bị dừng và đóng (như hiện nay), cổng đóng, lượt `math.*` kế dùng lại forkserver (`sympy_loaded` True).
- **J4.** Trong lúc cổng mở, `ingest.*` vẫn `spawn` với môi trường lúc gọi; hạn 5 s, 2 chỗ, hàng đợi 10, mã lỗi, cache `_PROVEN` không đổi; mọi ca đặc trưng `spawn` hiện có đạt không đổi.
- **J5.** Dưới áp lực descriptor (`RLIMIT_NOFILE` thấp trong tiến trình con) với server **thật** bị dừng, 30 lượt `math.*` đều ra kết quả có cấu trúc (`ok` hoặc `job_timeout`), không `OSError` thô, và forkserver không bị hạ vĩnh viễn (server trả lời thì lượt sau dùng lại nó).
- **J6.** Thoát có chặn: với server thật bị dừng và một lượt bỏ dở, tiến trình thoát mã 0 trong ≤ 10 s; server bị dừng đó không còn (`ProcessLookupError`); nếu server đã trả lời trước hạn thì không bị giết.
- **J7.** Một cảnh báo mỗi lần cổng mở (không mỗi lượt) và một dòng thông tin khi đóng; không log ở chế độ `spawn`.
- **J8.** `spawn` mặc định không đổi: không luồng, không trạng thái cổng; `LESSONAI_JOB_START` giữ ngữ nghĩa (`auto` vẫn là giá trị lạ → `spawn` kèm cảnh báo).
- **J9.** Hợp đồng stdlib: test hỏng rõ ràng nếu `multiprocessing.forkserver._forkserver._forkserver_pid` biến mất hay đổi kiểu (để việc dừng server lúc thoát không im lặng mất tác dụng).
- **J10.** Không đổi `api_contract.json`, route, schema, quy tắc Toán, dependency; `make lint` đạt; import `jobs.py` vẫn không khởi động tiến trình; ≤ 15 tệp.

**Linux.**
- **L1.** Khi nhánh được đẩy (việc của chủ dự án), CI Ubuntu chạy các ca AC8 và `python linux/ac8_reader.py backend-tests.xml` thoát **0**. Thoát 3 (bỏ qua hoặc thiếu) hay 1 (hỏng) nghĩa là AC8 **không** đạt; bỏ qua không phải đạt.
- **L2.** Đo bộ nhớ trên Ubuntu bằng `probe_job_memory.py` (PSS, so tổng PSS của server + 2 worker với 2 worker `spawn`, và server rảnh sau lượt). Ngưỡng chấp nhận do chủ dự án chốt trước khi xét `auto`.
- **L3.** Chạy trên Ubuntu cùng bộ `leak_sigstop.py` để thay số "dự kiến" ở mục 2.1 bằng số đo; J2 và J6 phải đạt trên Linux. Mặc định chưa đổi.

### 3.2 Seam TDD (cần duyệt trước khi viết test nào)
| Seam | Bắt gì | Bỏ sót gì |
|---|---|---|
| **S1.** E2E trình duyệt thật: spec mới `self-study-scene-open.spec.js` (G1, G3, G4) cùng hai spec gốc (G2, G5) | Mất sự kiện mở (mở trong cùng tác vụ với commit), dịch bố cục khi nhấn người-thật ở vị trí cuộn không ở đáy, số request `verify` | Không chạy trong CI; chữ `unverified`/`unreachable` dài |
| **S2.** `JobRunner.run()` công khai với worker giả và khởi động bị chặn (thay `forkserver.connect_to_new_process`, như `test_jobs_runner.py` đang làm): J1–J4, J7, J8 | Hành vi cổng, tự lành, `ingest.*`, log, `spawn` không đổi | Không phải server thật; số descriptor tuyệt đối khác thật, nên chỉ so "không tăng" |
| **S3.** Tiến trình con với server **thật** bị `SIGSTOP` (như hai ca thoát hiện có): J5 (`RLIMIT_NOFILE` thấp), J6 | Cạn descriptor thật, thoát thật, server mồ côi | Chỉ nền tảng đang chạy (macOS ≠ Linux ở điểm chặn); cần chạy ở CI Ubuntu |
| **S4.** Hợp đồng stdlib (`_forkserver_pid`): J9 | Python đổi tên thuộc tính | Không biết hành vi mới |
| **S5.** Bộ có sẵn (ca đặc trưng `spawn`, 40 mệnh đề, toàn bộ backend, E2E 95) | Hồi quy hành vi | Không bắt lỗi mới; một ca phải đổi (D2) |

### 3.3 Thứ tự TDD (từng lát dọc: một test đỏ, một sửa tối thiểu)
Giao diện: (1) viết ca L1 trong spec mới, xác nhận **đỏ trên HEAD**, sửa hook, xanh; (2) viết ca nhấn ở vị trí cuộn giữa, đỏ, thêm `ss-basis` và CSS, xanh; (3) chạy hai spec gốc 5/5 hai trình duyệt và toàn bộ E2E. Backend: (1) đổi ca đặc trưng cũ theo D2 (phải **vẫn xanh trên HEAD**), (2) J1 đỏ → cổng, (3) J2, J3, J4, J7, J8, (4) J5, J6, J9 bằng tiến trình con, (5) regression đầy đủ ở `spawn` và `forkserver`, đột biến lại phần mới (#99: 44/49 bị bắt).

### 3.4 Tệp (trần 15; ước 11–13)
| # | Tệp | Việc |
|---|---|---|
| 1 | `app/frontend/src/features/self-study/SelfStudyScenes.jsx` | `openedRef`/`checkerRef`, `className="ss-basis"` |
| 2 | `app/frontend/src/features/self-study/selfStudy.css` | `.ss-note .ss-basis { min-height: 3em; }` |
| 3 | `app/frontend/e2e/self-study-scene-open.spec.js` (mới) | G1, G3, G4 xác định |
| 4 | `app/backend/src/lessonai/services/jobs.py` | cổng + dừng server không phản hồi lúc thoát |
| 5 | `app/backend/tests/test_jobs_runner.py` | J1–J4, J7, J8; đổi 1 ca đặc trưng (D2) |
| 6 | `app/backend/tests/test_jobs_stalled_forkserver.py` (mới) | J5, J6, J9 với `SIGSTOP` thật |
| 7 | `app/backend/tests/job_entries.py` | chỉ nếu cần worker giả mới |
| 8 | `AGENTS.md` | §10: gotcha #99 (cổng, thoát) |
| 9 | `project-management/PROGRESS.md` | trạng thái, Known Issues, Update Log |
| 10 | `project-management/handoffs/self-study-99-stall-fix-<ngày>.md` (mới) | bản bàn giao triển khai |
| 11 | `docs/architecture/repository.md` | chỉ nếu mô tả `jobs.py` đổi |
| 12–13 | `scripts/quality/job_memory_probe.py`, `scripts/quality/ac8_report.py` | tùy chọn (D5c): đưa công cụ Linux vào Git |

### 3.5 Commit (mỗi chủ đề một commit, thông điệp tiếng Việt; không thêm trailer Co-Authored-By theo ghi chú của chủ dự án)
(1) `fix(self-study): mở Cảnh trước khi bộ kiểm có mặt không bị mất; ghi chú căn cứ giữ chiều cao khi mở (hai ca E2E đỏ của #98)`; (2) `fix(jobs): không khởi động forkserver mới khi một lượt đã bỏ chưa được trả lời; dừng server không phản hồi khi thoát (#99)`; (3) `docs: …`; (4) tùy chọn `chore(scripts): …`.

### 3.6 Quyết định cần chủ dự án
| # | Quyết định | Khuyến nghị |
|---|---|---|
| **D1** | Duyệt cách sửa giao diện (v2: `openedRef` + `checkerRef` + `min-height: 3em`), thêm một spec E2E xác định, và chấp nhận giới hạn mục 1.6 | **Duyệt** |
| **D2** | Mở rộng điều kiện dùng `spawn` (ngoài "không hỗ trợ / không khởi tạo được" của #99-6): trong lúc có lượt khởi động đã bỏ cuộc mà server chưa trả lời, `math.*` mới dùng `spawn`; vẫn không chạy lại lượt đã timeout hay crash; đổi 1 ca đặc trưng | **Duyệt ngưỡng 1.** Ngưỡng 2 giữ ca cũ nhưng mất thêm 5 s và tồn đọng gấp đôi |
| **D3** | Dừng server không phản hồi lúc thoát qua thuộc tính riêng `_forkserver_pid` (có bảo vệ và test hợp đồng J9), hay chỉ ghi tài liệu việc treo khi thoát | **Dừng lúc thoát** |
| **D4** | Hoãn tắc khóa (O6) và phân loại EMFILE (O7) vào backlog | **Hoãn** |
| **D5** | (a) Chủ dự án đẩy nhánh để CI chạy AC8; (b) cho phép bản nháp job `workflow_dispatch` ở mục 4 (sửa workflow cần quyền riêng); (c) đưa hai công cụ Linux vào `scripts/quality/` | (a) có; (b), (c) theo ý chủ dự án |
| **D6** | E2E không chạy trong CI, nên hai lỗi này lọt qua; có đưa E2E vào CI hay không (ngoài phạm vi, cần quyền sửa workflow) | Ghi nhận, quyết riêng |
| **D7** | Vé: gắn hai lỗi E2E vào #98 (mở lại) hay vé mới; tôi không tự tạo hay đóng vé | Theo ý chủ dự án |

## 4. Chuẩn bị xác minh AC8 và bộ nhớ trên Ubuntu (chưa chạy trên Linux)
- **CI đã sẵn sàng cho AC8.** `.github/workflows/ci.yml` (on: push, pull_request; ubuntu-latest, Python 3.13) chạy `make test-backend … -m 'not corpus_integration' --junitxml=backend-tests.xml` và đăng artifact `backend-test-results` (if: always). Các ca AC8 của #99 đã được theo dõi trong Git và sẽ chạy khi nhánh được đẩy: hai ca chỉ Linux `test_on_linux_a_worker_still_gets_its_memory_and_cpu_ceilings[spawn|forkserver]` (macOS bỏ qua), cùng `test_a_math_job_returns_the_workers_verdict[forkserver]` và ca 40 mệnh đề ở `test_math_gate_start_methods.py` (chạy mọi nơi, nhưng trên Linux `_entry` đặt `RLIMIT_AS`/`RLIMIT_CPU` cho từng worker nên chúng chạy dưới trần). Tôi không đẩy nhánh.
- **Đọc kết quả:** tải artifact rồi `python3 reports/self-study-99-followup-2026-12-18/linux/ac8_reader.py backend-tests.xml`. Thoát 0 = đạt trên nền tảng của lượt chạy; 3 = chưa xác minh; 1 = hỏng. Đã thử trên junit của macOS: R1, R2 `skipped`, R3 `passed`, R4 `passed (1 cases)`, **"AC8: NOT VERIFIED", thoát 3**; thử tổng hợp cho đạt và hỏng cũng ra đúng 0 và 1.
- **Đo bộ nhớ:** `PYTHONPATH=app/backend/src python3 reports/…/linux/probe_job_memory.py --workers 2 --hold 2.0 > memory-linux.json`. Trên Linux đọc `/proc` (RSS, VmSize, PSS từ `smaps_rollup`; tổng PSS là dấu chân thật vì chia đều trang copy-on-write). macOS (chỉ để định cỡ, `ps`): `spawn` 2 worker ≈ 122,3 MiB RSS; `forkserver` 2 worker ≈ 37,0 + 37,2 và server ≈ 56,7 (cộng RSS 130,9 MiB, **đếm trùng trang dùng chung nên không so được**). Cần PSS trên Linux.
- **Đo điểm chặn và phần tồn đọng trên Linux** (script đọc `forkserver._forkserver._forkserver_pid` và `/dev/fd`, đúng cho Python 3.13 trên Linux; `pgrep` cần có). Cạn descriptor, có trần cứng: `( ulimit -n 64; PYTHONPATH=app/backend/src python3 reports/…/stall/run_capped.py 25 python3 reports/…/stall/leak_sigstop.py 12 0.3 0 )`; thả bằng `SIGCONT`: `PYTHONPATH=app/backend/src python3 reports/…/stall/leak_sigstop.py 6 1.0 1`. Bản thử: thêm `reports/…/stall/proto` vào `PYTHONPATH` và đặt `JOBS_MODULE=jobs_proto`. Số của macOS ở mục 2.1 đo bằng cùng script với số lượt và hạn này (trần cứng 20 s ở lượt có trần).
- **Điều kiện đề xuất trước khi xét `auto`** (chủ dự án chốt; chưa có ngưỡng số vì chưa có số đo Linux): (a) `ac8_reader.py` thoát 0 trên ubuntu-latest; (b) J2 và J6 đạt trên Linux; (c) L2 đo xong và được chấp nhận; (d) đổi mặc định là một thay đổi riêng (gotcha AGENTS, `infra/env.example`, bản bàn giao), không gộp vào đợt này.
- **Bản nháp job đo thủ công (CHƯA ÁP DỤNG, chưa chạy ở đâu; sửa workflow cần quyền của chủ dự án):** thêm `workflow_dispatch` vào `on:` và một job ubuntu-latest cài như job `backend`, chạy `probe_job_memory.py` và `leak_sigstop.py`, đăng artifact `job-linux-measurements`. Cần đưa hai tập lệnh vào Git (D5c) vì `reports/*` không có trong checkout của CI.
- Docker CLI có trên máy nhưng daemon tắt; tôi không bật nó và không dùng để thay CI.

## 5. Phát hiện ngoài phạm vi (không xử lý)
1. **Đính chính bản bàn giao #99 (mục 9.4):** "1 luồng và 2 descriptor mỗi lượt bỏ cuộc" là số mô phỏng và sai: đo bằng server thật là **7 descriptor** trên macOS (đã thêm đính chính vào bản bàn giao đó và PROGRESS).
2. `_launch` hạ forkserver vĩnh viễn khi `start()` ném bất kỳ `Exception`, kể cả `OSError(EMFILE)` do máy hết descriptor vì lý do khác (O7).
3. `OSError` thô từ khởi động tiến trình thành 500 `internal_error`, không phải mã tác vụ có cấu trúc (O7).
4. Tắc khóa `self._lock` khi `_launch` chờ server (O6): sau O2 chỉ còn ≤ 1 lần mỗi tiến trình, hiện tối đa một hạn (5 s) cho mọi lượt khác kể cả `ingest.*`. *[Bổ sung 2026-12-19, review `aa0c025..b950d86` (C2): ở hạn mặc định, chính lượt chờ khóa cũng kết thúc `job_timeout`, vì khi có được khóa thì hạn tính từ lúc vào đã hết. Đo: 8 yêu cầu đồng thời, mặc định 5 s và 1 s: 2 `job_timeout` (5,00 s và 5,11 s), 6 `job_busy` (≈ 1,0 s), 0 lượt được phục vụ trong 5 s đầu, sau đó các lượt kế chạy `spawn` ≈ 0,3 s. Vẫn là backlog (O6), thuộc mục "Ask first" của `jobs.py`.]*
5. E2E không chạy trong CI (D6).
6. 7 commit trên nhánh (gồm `57738de`, `82a47b6`, `ac4db30`) mang trailer `Co-Authored-By: Claude`, trái ghi chú "không thêm" của chủ dự án; sửa phải viết lại lịch sử (rebase), AGENTS cấm nên không đụng; chủ dự án quyết.
7. Việc `unverified`/`unreachable` có thể cao hơn hai dòng (mục 1.6.1).
8. Nguyên nhân lượt xanh 95/95 lúc #98 không giải thích được (mục 1.4).

## 6. Lệnh đã chạy, kết quả thật, và điều chưa làm
| Lệnh / việc | Kết quả |
|---|---|
| Playwright, bản dựng có thiết bị đo, `--repeat-each` (`e2e/logs/rep_*`) | Learn: 0/5 (Chrome 159), 0/3 (Chromium 156); Sources 0/5 và 0/3; L1 0/5 và 0/5, L2 5/5 và 5/5 (`rep_L_*`) |
| S0/S0b, S3, `probe_widths` (`probe0*`, `probe_s3*`, `pre_S3b`, `widths_pre`) | S0 đỏ, S0b xanh; S3 dịch −0,5/−0,5/−19,5/−19,5 px, đạt/đạt/**không**/**không**; đoạn 39 → 19,5 px ở 5 độ rộng |
| Bản sửa thử v1 (`fix_*`) rồi v2 (`fix2_*`), `--repeat-each=5` | v1 Learn 1/5 và 3/5; v2 Learn 5/5, 5/5, Sources 5/5, 5/5, L1 5/5, 5/5 |
| `fix2_S3b`, `widths_fix` | dịch 0 px, đạt ở 4 vị trí; đoạn 39 px ở 5 độ rộng; L2 đỏ chỉ vì thiếu thiết bị đo (mục 1.5) |
| Toàn bộ E2E với bản sửa thử v2 (`fix2_full.log`) | **95 passed, 6,6 phút** |
| `cmp` hai spec gốc trong lượt chạy với `app/frontend/e2e/` | giống từng byte |
| `leak_sigstop.py`, `convoy_sigstop.py` trên HEAD (server thật bị `SIGSTOP`) | mục 2.1; có trần cứng 20 s: thoát treo |
| Cùng kịch bản với bản thử `jobs.py` (`proto_exhaust`, `proto_resume`) | mục 2.3; thoát 0 trong 9,7 s |
| `pytest tests/test_jobs_runner.py tests/test_math_gate_start_methods.py` với bản thử (bản sao; `GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LESSONAI_CONFIG_DIR=<tmp>`) | **1 failed, 47 passed, 2 skipped** trong 35,76 s |
| `git apply -p0 --check` hai bản `.applicable.diff` | cả hai áp được lên HEAD |
| `ac8_reader.py` trên junit macOS | NOT VERIFIED, thoát 3 |
| `probe_job_memory.py` trên macOS | số ở mục 4 |

**Không chạy / không làm:** bộ backend đầy đủ và `npm test` ở HEAD (không đổi mã sản phẩm; số 901 passed của #99 mục 7 là từ phiên trước, chưa chạy lại); mọi thứ trên Linux hoặc CI; Docker; bản `vite dev`; đột biến (chưa có mã mới); đẩy nhánh; tạo hay đóng vé; sửa workflow. Không có tệp được theo dõi nào ngoài tài liệu bị đổi: tệp thay đổi của phiên là bản bàn giao này, `PROGRESS.md` và một đính chính nhỏ ở bản bàn giao #99.

## Bằng chứng
`reports/self-study-99-followup-2026-12-18/` (xem `README.md` ở đó): `environment.txt`; `e2e/` (cấu hình, kịch bản, spec thí nghiệm, log, trace, bản sửa thử); `stall/` (đo `SIGSTOP`, bản thử `jobs.py`, log); `linux/` (`ac8_reader.py`, `probe_job_memory.py`, kết quả mẫu macOS).
