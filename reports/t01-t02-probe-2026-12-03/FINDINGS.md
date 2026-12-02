# T01 + T02 — Probe công nghệ trước implementation

Ngày: 2026-12-03. HEAD khi chạy: `7bb1e90`. Bằng chứng cho T01 (#63) và T02 (#64) của #62. Chưa sửa mã sản phẩm nào. Đợt 2 (này) mở rộng đợt 1 theo 6 quyết định chủ dự án đã duyệt: LibreOffice headless, pypdfium2 (môi trường probe riêng, không sửa `requirements-lock.txt`), kiểm tra độ chính xác công thức (không chỉ tỷ lệ chuyển đổi), và T02 bằng tiến trình OS thật thay vì chỉ HTML simulation.

**Công cụ môi trường probe (KHÔNG trong `requirements-lock.txt`, KHÔNG dùng cho sản phẩm):**
- LibreOffice (`soffice`, đã cài sẵn trên máy qua Homebrew — không cài mới).
- `pypdfium2==5.15.2`, cài trong venv probe cô lập `t01-probe/probe_venv/` (tạo bằng `python3.13 -m venv`), không đụng `app/backend/venv`.

## T01 — Trích tài liệu Toán và truy nguồn hình

### 1. Công thức OMML→LaTeX — PASS tỷ lệ chuyển đổi, MISSING độ chính xác ký hiệu đặc biệt

**Tỷ lệ chuyển đổi:** 259/259 và 187/187 node `<m:oMath>` chuyển thành công, 0 exception, trên 446 công thức thật của 2 giáo án (`t01_probe_extraction.py` → `t01_probe_output.json`).

**Kiểm tra độ chính xác (không chỉ tỷ lệ) — phát hiện lỗi thật:**
Liệt kê toàn bộ LaTeX duy nhất kèm slide gốc để đối chiếu bằng mắt (lệnh: `app/backend/venv/bin/python` script liệt kê `omml_to_latex` theo từng node, xem log phiên làm việc). Tìm thấy:

```
slide 3: '⇒{ 3x}^{3}-5{x}^{2}+8=0 ⇒ x=-1'
```

(ký tự thật trong file là U+F0DB, một codepoint Private Use Area — ký hiệu "⇒" được gõ bằng font `Symbol` kiểu cũ của Office, KHÔNG phải Unicode ⇒ U+21D2 thật). Đối chiếu mã nguồn `app/backend/src/lessonai/parsers/office_math.py`: `MATH_MAP` (dòng 8-48) **đã có** `'⇒': r'\Rightarrow '` cho Unicode U+21D2 thật — và nó hoạt động đúng ở chỗ khác (`\Leftrightarrow` trên cùng slide 3 convert đúng). Nhưng **không có entry nào cho dải PUA U+F0xx mà font `Symbol` cũ dùng**, nên U+F0DB đi qua `tag == 't'` (dòng ~128-140) mà không bị `MATH_MAP` thay, không nằm trong `forbidden = {'$', '_', '#'}` nên cũng không bị chặn — kết quả: ký tự lỗi lọt thẳng vào LaTeX output, trông "hợp lệ" (không crash) nhưng sai nội dung toán khi render.

**Verdict T01.AC02/AC03: MISSING một phần.** Tỷ lệ "không crash" cao (259/259, 187/187) nhưng KHÔNG đồng nghĩa nội dung đúng — đúng như AC02 yêu cầu phải phân biệt "chưa rõ" với "đã đúng". Ít nhất 1 trường hợp xác nhận sai trong mẫu thật, tần suất chưa đếm hết. **Đề xuất (chưa làm):** thêm bảng ánh xạ byte 0xF020–0xF0FF của font `Symbol`/`Wingdings` sang Unicode/LaTeX tương ứng vào `MATH_MAP`, và đổi `forbidden` hoặc thêm một "unknown codepoint" check để các ký tự PUA không map được tự báo "chưa rõ" thay vì lọt qua im lặng — đây là thay đổi mã sản phẩm, cần ticket riêng (đề xuất gắn vào T06 hoặc một ticket con của T01, chủ dự án quyết).

### 2. Ảnh/đồ thị vector — xác nhận bằng render thật, PHÁT HIỆN thêm giới hạn tọa độ nhóm

**Đếm shape (đệ quy) trên giáo án Tiết-9 (31 slide):** `FREEFORM: 435, AUTO_SHAPE: 287, GROUP: 171, TEXT_BOX: 106, PICTURE (raster): 15`. Đồ thị/BBT thật chủ yếu là shape vector native PowerPoint, không phải ảnh nhúng.

**Render+crop bằng LibreOffice → PDF → pypdfium2 (lệnh thật, không giả định):**
```
soffice --headless --convert-to pdf --outdir <out> "<file>.pptx"
pypdfium2: page.render(scale=4.0) rồi crop theo bounding box EMU
```

- **Crop ảnh raster top-level (không lồng trong group):** chính xác tuyệt đối. Crop slide 6 bằng box của `Picture 2` (shape KHÔNG lồng trong group) tái tạo đúng bảng biến thiên (BBT) đầy đủ trục, mũi tên, nhãn `x, f'(x), f(x), -∞, +∞, 0, 2, 1, -1` — không cắt lẹm, không nhiễu (`slide6_picture2_crop.png` trong thư mục này). **PASS.**
- **Crop shape lồng trong GROUP: THẤT BẠI ở lần thử đầu, đã xác định đúng nguyên nhân.** Thử crop theo box của `Group 47/Group 30` (chứa 11 FREEFORM — nghi là đồ thị) ra kết quả SAI hoàn toàn: cắt trúng banner trang trí "HOẠT ĐỘNG KHỞI ĐỘNG:", không phải đồ thị. Nguyên nhân xác định chính xác: `python-pptx` trả `shape.left/top/width/height` của shape lồng trong `GROUP` theo **hệ tọa độ con (child coordinate space) của group** (`chOff`/`chExt` trong OOXML), KHÔNG phải tọa độ tuyệt đối trên slide — bằng chứng: `Group 47/Group 30` có `top=1515168` < `top=1567608` của chính `Group 47` cha nó, một shape con không thể nằm "phía trên" khung cha nếu tọa độ cùng hệ quy chiếu. `python-pptx` không có hàm dựng sẵn để cộng dồn phép biến đổi qua nhiều cấp group.

**Verdict T01.AC01: PASS cho ảnh/shape top-level; MISSING cho shape lồng trong group (phần lớn đồ thị thật nằm ở đây).** Đây là giới hạn kỹ thuật cụ thể, không phải chưa thử: cần viết hàm cộng dồn `xfrm`/`chOff`/`chExt` qua từng cấp group trước khi T06/T10 có thể crop đúng đồ thị lồng nhau — việc này chưa có trong bất kỳ thư viện đã duyệt nào, cần viết mới (service code, không phải dependency mới).

### 3. DOCX — không đổi so với đợt 1, xác nhận lại bằng cơ chế cụ thể hơn

Không có gì mới để kiểm thêm (mẫu không có ảnh); giữ nguyên kết luận đợt 1: `python-docx` lộ ảnh qua package relationships, không gắn đoạn văn, không có số trang trong XML.

### 4. PDF — kiểm được nhánh "có lớp text", xác nhận CHÍNH XÁC nhánh "scan" bị loại khỏi phạm vi

- **`data/raw/SGK-Toan-12.pdf` (SGK thật, 103 trang): KHÔNG có lớp văn bản.** Dùng `pypdfium2` đọc `get_textpage().get_text_range()` trên 10 trang mẫu rải đều (0,1,5,10,20,30,50,70,90,102): **0 ký tự văn bản trích được trên MỌI trang**, mỗi trang chỉ có đúng 1 object loại ảnh (`FPDF_PAGEOBJ_IMAGE`). Đây là PDF scan thuần túy — đúng mục "PDF scan/OCR" đã bị liệt **Out of Scope** trong spec #62. **Không cần OCR cho file này; file này tự loại mình khỏi phạm vi T01, không phải lỗi công cụ.**
- **Kiểm `pypdfium2` trên PDF có lớp text thật:** chuyển `docs/requirements/archive/GA_test_5512.docx` → PDF bằng LibreOffice (giáo án thật, có công thức `un=u1+(n−1)d`), rồi đọc bằng `pypdfium2`: **5 trang, trích đúng 1095/1571/1300/1536/785 ký tự/trang, tiếng Việt có dấu nguyên vẹn, công thức giữ nguyên dạng ký tự** (không có cấu trúc LaTeX như OMML — PDF chỉ có glyph đã đặt vị trí, không có cây công thức ngữ nghĩa). **PASS cho trích văn bản + số trang thật** (PDF có khái niệm trang rõ ràng, khác hẳn giới hạn của DOCX ở mục 3).
- **Giới hạn đã xác nhận, không phải giả định:** PDF không cho công thức dạng OMML có cấu trúc — công thức trong PDF chỉ là text/glyph phẳng, muốn LaTeX có cấu trúc (phân số, mũ...) phải tự suy luận từ vị trí ký tự, phức tạp hơn nhiều so với đọc OMML trực tiếp từ DOCX/PPTX. Bảng/hình trong PDF (OOXML gốc render ra) chưa kiểm — ngoài phạm vi đợt này.

### Verdict T01 tổng hợp

| Hạng mục | Trạng thái | Bằng chứng |
|---|---|---|
| OMML→LaTeX (PPTX/DOCX) — không crash | **PASS** | 446/446, `t01_probe_output.json` |
| OMML→LaTeX — đúng nội dung | **MISSING một phần** | lỗi PUA U+F0DB xác nhận trên slide 3, nguồn gốc đã định vị chính xác trong `office_math.py` |
| Ảnh raster top-level (PPTX) — truy nguồn tài liệu/trang/vị trí | **PASS** | `slide6_picture2_crop.png`, crop pixel-perfect |
| Ảnh/đồ thị vector lồng trong group (PPTX) — phần lớn trường hợp thật | **MISSING** | nguyên nhân đã xác định (chOff/chExt), cần code mới |
| DOCX — ảnh + số trang | **MISSING** (không có công cụ giải quyết) | không đổi từ đợt 1 |
| PDF có lớp text — trích văn bản + số trang | **PASS** | 5 trang thật, ký tự khớp nội dung |
| PDF scan (SGK-Toan-12.pdf) | **Ngoài phạm vi** (đúng theo spec #62) | 0/10 trang có text layer |

### Đề xuất ADR / quyết định cần chủ dự án chốt trước T06/T10

1. **Không thêm `pypdfium2` vào `requirements-lock.txt` dựa trên kết quả này một mình** — probe xác nhận nó hoạt động đúng cho nhánh PDF có lớp text, nhưng quyết định "có dùng PDF trong MVP hay để P4" vẫn là quyết định sản phẩm, không phải quyết định kỹ thuật thuần túy. Đề xuất: nếu duyệt dùng, ghi vào ADR thay thế phần 5512 của ADR 0002 (T03.AC05) kèm rõ: pypdfium2 dùng cho text+render, không dùng cho OCR.
2. **Thuật toán cộng dồn tọa độ group (chOff/chExt) là việc bắt buộc phải làm trước T06/T10** nếu muốn ảnh/đồ thị lồng-trong-group được truy nguồn đúng vị trí — không có thư viện nào làm sẵn việc này, phải viết. Đây là ước lượng phạm vi T06/T10 cần điều chỉnh lại theo đúng yêu cầu "rà soát lại kích thước T05/T10 sau các probe".
3. **Lỗi PUA font Symbol trong `office_math.py` cần một ticket sửa riêng** (không phải việc của T01/T02) trước khi công thức AI-deepened hoặc trích từ tài liệu cũ được tin tưởng mù quáng.

## T02 — Checkpoint, worker ownership, bộ đếm lượt gọi

### Đợt 1 (HTML simulation) — vẫn giữ làm tài liệu thiết kế, KHÔNG còn là bằng chứng chính

File `t02_task_recovery_prototype.html` (LOGIC.md prototype, JS thuần `TaskRecoveryModel`) vẫn hữu ích để một người không phải dev bấm thử và hiểu state machine — nhưng theo đúng yêu cầu chủ dự án, đây không còn được tính là bằng chứng đủ cho AC01-03; bằng chứng chính giờ là mục dưới.

### Đợt 2 (tiến trình OS thật) — PASS cả 3 kịch bản, bằng chứng chạy thật

**Cơ chế:** `t02_store.py` — store JSON dùng `fcntl.flock` (exclusive lock khi ghi, shared lock khi đọc) + revision lạc quan (giống đúng pattern `lessonai.core.provider_settings.ConfigConflict` đã có trong sản phẩm, không phải pattern tự bịa). `t02_worker.py` — một tiến trình OS thật (`subprocess.Popen`, PID thật) claim bước, tăng counter TRƯỚC khi "gọi provider" (provider giả = `time.sleep`), rồi mới thử lưu. `t02_run_probe.py` — điều phối 3 kịch bản bằng tiến trình thật, có `os.kill(pid, SIGKILL)` thật. Log đầy đủ: `t02_probe_output.txt`. Lệnh chạy: `/usr/bin/python3 t02_run_probe.py`.

1. **Crash THẬT (SIGKILL) sau khi gửi, trước khi lưu.** Worker A claim `s1`, counter→1, bị `kill -9` thật giữa lúc "chờ provider". `reconcile()` (quét PID còn sống bằng `os.kill(pid, 0)`) phát hiện PID 10901 đã chết, đưa `s1` về `pending`. Worker A2 claim lại, counter→2, lưu xong. **Khẳng định bằng số liệu thật:** `final["counter"] == 2` (lượt đã gửi trước khi chết VẪN tính), `final["steps"]["s1"]["status"] == "done"` đúng 1 lần (không chạy trùng). **PASS — khớp T02.AC01, AC03.**

2. **Hai tiến trình OS thật tranh một bước cùng lúc.** `subprocess.Popen` A và B khởi chạy đồng thời nhắm cùng `s1`. Đúng 1 tiến trình claim được (`returncode=0`), tiến trình kia bị từ chối ngay ở bước claim (`returncode=2`, `"LOST RACE"`) — **không hề gửi provider, không tăng counter**: `final["counter"] == 1` xác nhận điều này bằng số thật, không phải suy luận. **PASS — khớp T02.AC02** (một worker sở hữu một bước, không có chuyện cả hai cùng gửi).

3. **Worker chậm nhưng CÒN SỐNG, bị thu hồi quyền theo TTL, kết quả muộn bị bỏ.** Đây là ca khác case 1: không kill, worker A vẫn chạy thật (`sleep(6)`), nhưng `reconcile(lease_ttl_sec=1.0)` coi lease quá hạn và thu hồi cho dù PID còn sống — mô phỏng đúng "mất kết nối" theo nghĩa logic, không chỉ theo nghĩa tiến trình chết. Worker B claim lại, lưu xong (`result-by-B`). Khi A tỉnh dậy và thử lưu, `save_result_if_still_owner` phát hiện `lease_token` không còn khớp → từ chối, `returncode=3`. **Khẳng định bằng số liệu thật:** `final["steps"]["s1"]["result"] == "result-by-B"`, `procA.returncode == 3`. **PASS — khớp T02.AC02, AC03** (kết quả đến muộn từ worker cũ, dù worker đó không hề chết, vẫn bị loại đúng).

### Điều probe KHÔNG trả lời (ngoài phạm vi, cần quyết định riêng ở T03)

- **Owner session (cookie 24h) khác worker/task ownership** — chưa mô phỏng việc owner session hết hạn/đổi giữa lúc tác vụ chạy. T02.AC04 vẫn MISSING, cần quyết định thiết kế riêng, không tự suy ra từ probe này.
- **Công nghệ lưu bền thật cho sản phẩm** — probe dùng 1 file JSON + `fcntl` để CHỨNG MINH mô hình đúng, không phải đề xuất rằng sản phẩm phải dùng đúng JSON+fcntl; SQLite hay cơ chế khác vẫn là lựa chọn mở cho T03/T05.
- **Multi-step thật (nhiều bước nối tiếp trong một Bài học)** — probe chỉ dùng 1 step (`s1`) cho mỗi kịch bản để giữ phạm vi gọn; T05 cần tự kiểm với chuỗi nhiều bước.

### Verdict T02 tổng hợp

| AC | Trạng thái | Bằng chứng |
|---|---|---|
| AC01 (mất kết nối/restart trước-sau gửi/lưu) | **PASS** | kịch bản 1, `t02_probe_output.txt` |
| AC02 (một worker sở hữu một bước; late result bị bỏ) | **PASS** | kịch bản 2 + 3 |
| AC03 (counter bền qua crash, tính cả lượt chưa lưu, Retry không reset) | **PASS một phần** — counter bền+tính đúng đã chứng minh; nhánh "Retry không reset khi chạm cap" ở đợt 1 chỉ có bằng chứng HTML, CHƯA re-test bằng tiến trình thật | kịch bản 1/3 (counter); cap/Retry: MISSING bằng chứng thật, cần thêm |
| AC04 (owner-session vs task-ownership) | **MISSING** | chưa probe, cần quyết định thiết kế T03 trước |

### Đề xuất ADR

State machine (`pending → in_flight → done`, thu hồi theo PID-chết HOẶC TTL-hết-hạn, revision lạc quan kiểu `provider_settings.py`) đã được CHỨNG MINH bằng tiến trình thật, không còn là thiết kế trên giấy. Đề xuất T03.AC01/AC03 chốt thẳng mô hình này (2 cơ chế thu hồi lease: chết tiến trình HOẶC hết TTL) làm cơ sở ADR, thay vì chỉ liệt kê yêu cầu rồi để T05 tự thiết kế lại từ đầu.

## Việc KHÔNG làm trong probe này

- Không sửa mã sản phẩm (kể cả lỗi PUA đã tìm thấy trong `office_math.py` — chỉ báo cáo, không tự sửa).
- Không thêm `pypdfium2` vào `requirements-lock.txt`; chỉ cài trong `t01-probe/probe_venv/` (không commit, không thuộc repo).
- Không coi AC nào là "xong" khi bằng chứng còn thiếu — xem bảng Verdict, các dòng MISSING vẫn mở.
- Không đóng #63/#64; không tự ký reviewer/sign-off; không đụng M1–M5.
