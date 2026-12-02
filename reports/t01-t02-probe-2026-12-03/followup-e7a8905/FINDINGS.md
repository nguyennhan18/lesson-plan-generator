# Bổ sung evidence T01/T02 sau `e7a8905`

Ngày 2026-12-03, nhánh `feature/provider-expansion`. Đọc cùng [FINDINGS gốc](../FINDINGS.md). Chỉ chạy ca còn thiếu. Kết quả là đối chiếu kỹ thuật, chưa có giáo viên duyệt.

## #63 · T01

| AC | Kết luận | Evidence |
|---|---|---|
| AC01 | **PARTIAL** | Crop đồ thị PPTX lồng hai cấp thành công trên slide thật. DOCX xác định được trang và vùng của một ảnh inline duy nhất bằng bản render, hai lần dùng lại cùng ảnh vẫn trả vị trí chưa rõ. Chưa có mẫu DOCX thật đủ để xác nhận phương án này trên bố cục có ảnh nổi hoặc dòng chảy phức tạp. Chưa tự liên kết được điều kiện Toán ngoài vùng crop. |
| AC02 | **PASS cho probe** | OMML phân số đúng khớp kỳ vọng, phân số thiếu mẫu số bị từ chối, PUA qua parser hiện hành và bị cổng probe đánh dấu chưa rõ. Bốn bảng DOCX giả lập đọc lại từ tệp cho kết quả đúng, sai dấu, thiếu dấu và thiếu miền xét. Bảng sai dấu vẫn đủ ô. So với kỳ vọng Toán của mẫu mới phát hiện sai. |
| AC03 | **PASS cho probe** | Mẫu, kỳ vọng, phiên bản, lệnh, log và giới hạn có bên dưới. Phụ thuộc sản phẩm chờ T03. |
| AC04 | **PASS** | LibreOffice có sẵn, pypdfium2 5.15.2 trong venv tạm riêng theo phê duyệt đã ghi trong handoff. Trích tài liệu cục bộ. Không gửi nguồn hay gọi LLM. |
| AC05 | **PASS cho bàn giao** | Bản đồ tác động và ước lượng T10 có bên dưới. Việc chốt phạm vi thuộc T03. |

### Đồ thị PPTX và điều kiện nguồn

Mẫu là giáo án Giải tích 12 Tiết 9 của probe cũ, định danh bằng SHA-256 trong log. Dùng hình **khác** ảnh raster đã PASS. Trên slide 3, shape 68 nằm trong group 74. Chuyển box từ trục con sang cha theo `off + (p - chOff) × ext / chExt` trên mỗi trục. Map sang PDF theo tỉ lệ trang và chừa lề cho nét vẽ. Vùng cắt 2155 × 1346 px thu được 7/7 nhãn riêng biệt trong PDF. Đối chiếu bằng mắt với toàn slide xác nhận hai trục, mũi tên, đường cong, các đường chiếu, điểm và miền D đều đọc được. Điều kiện định nghĩa giá trị nhỏ nhất nằm ở khối chữ phía dưới bên trái, ngoài group. Giữ tham chiếu tới toàn slide và yêu cầu đối chiếu khối điều kiện trước khi gắn hình vào cảnh. Ghép tự động giữa hình và đoạn điều kiện vẫn **MISSING**. Ca xoay 90° đưa vào XML trong bộ nhớ trả vị trí chưa rõ. Chưa hỗ trợ xoay, lật, hình vượt khung hoặc nhãn thuộc group khác.

### Ảnh và bảng DOCX

Mẫu ảnh tổng hợp có ba trang chủ động, một ảnh chỉ xuất hiện ở trang 2 và một ảnh lặp trên trang 1 và 3. OOXML liên kết đoạn văn → `a:blip/r:embed` → ảnh. LibreOffice tạo bản PDF 3 trang. Trùng dấu vân tay pixel RGB xác định ảnh duy nhất ở trang 2, kiểm chéo bằng mốc nội dung riêng của trang. Cùng relationship ID cho hai ảnh lặp dẫn tới hai vị trí, vì vậy chưa gán trang theo checksum. Rà metadata `word/document.xml` dưới `data/raw` và `docs/requirements` tìm thấy ba DOCX có drawing inline, đều là hồ sơ dự án, và không có drawing dạng anchor trong các tệp kiểm được. Chưa có mẫu Toán thật cho nhánh ảnh nổi/ảnh inline. T03 cần chọn giữa bổ sung phép đối chiếu theo ngữ cảnh đoạn văn và yêu cầu người dùng xác nhận vị trí khi có nhiều kết quả. Chỉ ghi trang của snapshot render, kèm hash nguồn và phiên bản renderer. Trang có thể lệch giữa Word, LibreOffice hoặc cấu hình font. Chưa thử ảnh nổi, header/footer, ảnh crop hoặc render thay đổi pixel.

Mẫu bảng DOCX tổng hợp dùng dấu đạo hàm của `f(x)=x²` trên `[-1,1]`. Các bảng là bảng native được lưu rồi nạp lại. Kiểm tra tính đầy đủ nhận ra ô và miền xét bị thiếu, còn dấu sai chỉ lộ khi so với hàng kỳ vọng tính từ `f'(x)=2x`. Đây là phép đối chiếu mẫu có kỳ vọng độc lập, chưa có bộ phân tích tổng quát cho bố cục hoặc ý nghĩa của bảng. Ký tự PUA được cổng probe nhận diện qua nhóm Unicode `Co`. Parser hiện hành vẫn có thể xuất ký hiệu sai; chưa có tỷ lệ phát hiện trong corpus và chưa chứng minh có thể suy ra ký hiệu khi font gốc mơ hồ. Đề xuất cho T03/T10 chỉ ánh xạ các cặp font–codepoint đã đối chiếu, giữ nguồn gốc và chặn ký hiệu chưa biết ở đúng phần phụ thuộc. Yêu cầu kiểm tra điều kiện và miền xét trước khi dùng nội dung để tạo cảnh hoặc chấm.

### Tác động và kích thước T10

- **Nhập/truy nguồn**, khoảng 8–10 tệp gồm adapter DOCX/PPTX, render/crop, định vị ảnh, hợp đồng provenance và kiểm thử với mẫu. PDF text đã có bằng chứng trước đó. Chọn giữ PDF trong MVP thì cần duyệt runtime pypdfium2/LibreOffice, bộ cài và font, timeout, thư mục tạm và cách báo lỗi rõ khi thiếu công cụ. OCR nằm ngoài phạm vi #62.
- **Gắn nguồn và đối chiếu trong cảnh**, khoảng 7–9 tệp gồm nối T06, trạng thái vị trí/điều kiện chưa rõ, UI xác nhận, bảo vệ phần độc lập và kiểm thử đường tích hợp. T06 vẫn dùng Cổng toán trong Phạm vi công bố, zero-fallback và khóa sinh ảnh của T05.
- Tổng ước lượng thô **15–19 tệp** và hai nhóm rủi ro khác nhau. Đề xuất T03 tách hai lát hoặc chốt phạm vi khởi đầu gồm PPTX không xoay và DOCX inline khớp duy nhất, với đường xác nhận thủ công cho điều kiện/vị trí chưa rõ. Việc thay đổi phạm vi định dạng và điều kiện T10.AC04 cần chủ dự án chốt. Chưa tạo vé mới.

## #64 · T02

| AC | Kết luận | Evidence |
|---|---|---|
| AC01/02 | **PASS kế thừa** | Kết quả tại `e7a8905`, không chạy lại. |
| AC03 | **PASS cho probe** | Bằng chứng crash trước lưu kế thừa. Probe mới dùng tiến trình OS, còn đúng một lượt có hai lần Retry cạnh tranh trên hai bước khác nhau. Chỉ một được gửi. Retry từ tiến trình mới sau đó vẫn bị từ chối. Lượt đầu, fallback và Retry chiếm 3/3 lượt, khớp số biên nhận provider giả. |
| AC04 | **PASS cho đề xuất** | Đề xuất phân quyền dưới đây bàn giao T03.AC03/06. Chưa có triển khai hay nghiệm thu owner-session thật. |
| AC05 | **PASS** | Lệnh và log ở dưới. Provider giả ghi biên nhận ở kho riêng. Python `sqlite3` chuẩn, không gọi mạng, không đổi giới hạn. |
| AC06 | **PASS cho bàn giao** | Phạm vi T05 và ranh giới tái sử dụng cho T12 ở dưới. |

### Điểm trừ lượt gọi

Probe dùng SQLite để thử một thao tác kiểm tra cap và ghi reservation trong cùng transaction, trên các tiến trình riêng. Mỗi provider attempt bắt buộc qua thao tác này. Hết cap trả `cap_reached` trước khi tạo biên nhận. Crash đã được chứng minh ở probe trước với store JSON. Probe mới không chứng minh crash recovery trên SQLite, độ bền khi mất điện, hay thực thi đúng một lần ở provider. Store JSON đợt trước viết lại tại chỗ dưới lock nên có cửa sổ hỏng JSON nếu bị kill trong lúc ghi. Đề xuất T03 chọn SQLite local và kiểm chứng vận hành, có migration/backup và xử lý `SQLITE_BUSY`. Nếu crash sau khi giữ chỗ nhưng chưa biết đã gửi hay chưa, giữ lượt đã giữ chỗ và ghi kết quả chưa rõ; tránh tự hoàn lượt. Kết quả chỉ ghi khi lease token còn khớp. Giá trị cap, đơn vị và cách cấp thêm là quyết định T03.

### Đề xuất owner-session cho T03 (#65)

- Giữ `lessonai_owner` trong bộ nhớ như cơ chế phiên 24 giờ. Thêm credential phục hồi ngẫu nhiên độc lập cho một hồ sơ trình duyệt local khi đăng ký lần đầu. Dùng cookie riêng `HttpOnly`, `SameSite=Strict`, giới hạn host và đường dẫn theo hợp đồng. Bật `Secure` khi dùng HTTPS. Kho bền chỉ giữ hash credential, `owner_id` ổn định và thông tin hết hạn/thu hồi. Tác vụ gắn với `owner_id` lúc tạo; lease của worker gắn với bước và có vòng đời riêng.
- Sau restart hoặc hết phiên, trình duyệt xin phiên mới qua luồng hiện hành rồi chứng minh credential phục hồi để bind phiên mới vào `owner_id`. List/read/Retry/hủy chỉ chạy trong phạm vi owner đã bind; tra cứu theo `owner_id + task_id` phía server. Phiên mới ở trình duyệt khác, biết task ID, hoặc client tự gửi owner ID đều không cấp quyền. Khi thiếu/hết hạn credential, báo mất quyền phục hồi. Xóa cookie hay đổi hồ sơ sẽ không tự nhận lại tác vụ. Việc chuyển quyền cần luồng xác nhận riêng do T03 quyết định.
- Worker giữ lease và checkpoint khi tab đóng hoặc phiên hết hạn. Trình duyệt kết nối lại chỉ đọc tiến độ đã lưu. Worker có thể tiếp tục hoặc được thu hồi theo lease, còn kết quả về muộn bị loại theo token. T03 cần duyệt thời hạn, thu hồi, giới hạn trên local và thay đổi storage/API nếu có. Acceptance cho T05 gồm restart, TTL, hai tab cùng hồ sơ, hồ sơ trình duyệt khác, credential bị xóa/thu hồi, task ID đoán được và kiểm tra worker tiếp tục trong lúc mất phiên.

### T05 và ranh giới dùng chung cho T12

- **T05 nền server**, khoảng 8–10 tệp gồm lưu tác vụ/bước, lease, budget, bind owner, worker/provider hook, route và kiểm thử. Ghi mỗi bước theo phạm vi tác vụ, ID Bài học và ID bước ổn định. Dùng cùng thao tác claim/giữ lượt trước gửi, đối chiếu và ghi kết quả có điều kiện ở T06/T12.
- **T05 Dàn ý và UI**, khoảng 7–9 tệp gồm nối Dàn ý, kiểm soát capability ảnh, điều khiển và theo dõi trạng thái, kiểm thử qua backend và giao diện. T12 mở tập Bài học và UI tiến độ. Cap dùng chung theo ngân sách của lượt tạo, không reset khi Retry hoặc chạy sang Bài học khác.
- Tổng ước lượng thô **15–19 tệp**. Đề xuất T03 chốt hai lát theo ranh giới trên nếu triển khai vượt 15 tệp/một context. Hoàn thành kiểm thử chuỗi bước với một Bài học ở T05 trước khi T12 thử nhiều Bài học. Chưa tạo vé mới.

## Lệnh và log

Chạy từ root. `<PPTX>` là đường dẫn cục bộ tới đúng mẫu Tiết 9 ở FINDINGS gốc. Tạo thư mục mới, trống và riêng tư cho `<WORK>`; stdout ghi bên ngoài thư mục đó. T01 dùng Python 3.13 với venv probe, pypdfium2 5.15.2, python-pptx 1.0.2, python-docx 1.2.0, LibreOffice 26.8.0.3. T02 dùng Python 3.13.7 và SQLite 3.50.4.

```bash
PYTHONPATH=app/backend/src <PROBE_VENV>/bin/python reports/t01-t02-probe-2026-12-03/followup-e7a8905/t01_source_probe.py --source "<PPTX>" --work "<WORK>"
python3.13 reports/t01-t02-probe-2026-12-03/followup-e7a8905/t02_cap_probe.py
```

Logs [T01](t01_source_output.txt) và [T02](t02_cap_output.txt). PDF, DOCX và ảnh cắt phát sinh ở thư mục tạm cục bộ. Suite sản phẩm, CI và E2E không chạy trong lượt probe.
