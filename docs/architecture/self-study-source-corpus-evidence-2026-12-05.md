# Nghiệm thu nhập nguồn #77 trên tài liệu thật — 2026-12-05

Nhánh `feature/self-study-mvp`. Đây là evidence kỹ thuật của lớp nhập (không gọi LLM, không phải ký nhận của giáo viên và không đóng M1–M5).
Bốn tệp do chủ dự án cung cấp ở `self-study-corpus/` (bị `.gitignore` chặn, không commit; chỉ ghi định danh bên dưới).
**Quyền dùng và nguồn gốc xuất bản của từng tệp chưa được ghi lại**: chủ dự án cần bổ sung trước khi trích hình sang tài liệu công khai.

| Tệp | Định dạng | Byte | SHA-256 |
|---|---|---|---|
| `01_math12_complex.docx` | docx | 949240 | `237b0a1e1fd817bdd6c2bae4a994dd6ce511cf17281c349960be6cb7e6c3c1b2` |
| `02_math12_duplicate.docx` | docx | 133129 | `870fd2ff39666baa8a40f35e4327cfc481bf79ca522b890083e0825f58a3eba5` |
| `03_math12_text.pdf` | pdf | 933402 | `fbfc69dd7087cef8ba1654f6216821b2000773e50ed787359b48b1cccc1dbd86` |
| `04_math12_vector.pptx` | pptx | 3426812 | `13366c035fbc3cf8b4209671526d2c39b974311043a1b7bd49cbb889f95fab80` |

Lệnh: `import_source(owner, tên, byte)` (đường nhập thật, LibreOffice 26.8.0.3, pypdfium2), `LESSONAI_CONFIG_DIR` tạm, khóa API rỗng.

## Kết quả (sau sửa)

| Tệp | Tham chiếu hình | Vị trí xác định + vùng cắt | Cần chọn vị trí | Đơn vị văn bản |
|---|---|---|---|---|
| 01 DOCX phức tạp | 6 raster | 6 (`needs_condition_review`, trang + vùng) | 0 | 172: 141 chưa rõ, 31 rõ |
| 02 DOCX ảnh lặp | 14 vị trí của 3 ảnh | 0 | 14 (`needs_location_review`, kèm trang ứng viên) | 0 (chỉ có ảnh) |
| 03 PDF có lớp chữ | 377 raster trên 23 trang | 377 (trang + vùng) | 0 | 23 đoạn (mỗi trang một đơn vị), rõ |
| 04 PPTX vector | 58 vector có vùng + 15 raster | 73 có vùng cắt | 13 vector (nhãn trong hình không khớp vùng cắt) | 162, rõ |

Đối chiếu bằng mắt với bản gốc: cắt DOCX 01 (hình hộp có đủ nhãn A, B, C, D, A′, B′, C′, D′ và nét đứt), cắt PDF 03 trang 18 (chóp S.ABCD có trục x, y, z và nhãn), slide PPTX 04 số 6 (bảng biến thiên nằm ngoài vùng cắt nên đúng là `needs_condition_review`: điều kiện đề bài ở ngoài crop, đường dẫn tới trang/slide gốc được giữ).

## Lỗi thật tìm thấy và đã sửa (TDD, test đỏ trước)

1. **DOCX: 0/14 ảnh được định vị** (trước sửa: 01 chỉ 1/6; 02 0/14). Cấu hình xuất PDF mặc định của LibreOffice nén lại ảnh (JPEG, giảm độ phân giải) nên đối chiếu điểm ảnh với bản render không bao giờ khớp. Sửa: bộ lọc `writer_pdf_Export` với `UseLosslessCompression=true`, `ReduceImageResolution=false` chỉ cho DOCX (`parsers/office_render.py`). Sau sửa 01: 6/6; 02: 14 vị trí của 3 ảnh trở thành ca nhiều vị trí đúng nghĩa (có trang ứng viên, không tự chọn). Test: `test_real_docx_pictures_survive_the_render_so_they_are_located_or_listed_with_candidates`.
2. **DOCX: công thức MathType nhúng (đối tượng OLE) bị báo `clear` hoặc biến mất.** Tệp 01 có 150/271 đoạn chứa `w:object` (426 WMF); trước sửa chỉ 2/171 đơn vị `unclear`, đoạn chỉ có công thức bị bỏ khỏi danh sách. Sau sửa: các đơn vị đó là `unclear` kèm lý do cần đối chiếu nguồn, đoạn chỉ có công thức vẫn có một đơn vị. Test: `test_embedded_equation_objects_are_never_reported_clear_nor_dropped`.

## Giới hạn còn lại (ghi nhận, không sửa trong #77)

- Ca nhiều vị trí chỉ liệt kê **trang** ứng viên; ảnh lặp nhiều lần trên cùng trang (02: `[1,1,1,1]`) không phân biệt được bằng trang. Người dùng chọn trang, chưa chọn vùng; ảnh mơ hồ không có vùng cắt nên chưa dùng được trong Cảnh (đúng hợp đồng). Cần quyết định của chủ dự án nếu muốn chọn theo vùng (đổi hợp đồng).
- PDF 03: công thức là ảnh nhỏ (377 ảnh, diện tích trung vị ≈ 0,24% trang) nên mỗi ký hiệu thành một "hình" cần đối chiếu; lớp chữ không chứa công thức nhưng đơn vị vẫn `clear`. Hình vector trong PDF không được tách riêng (cảnh báo có sẵn). Chưa phân loại ảnh-công thức với ảnh-đồ thị.
- PPTX 04: nhiều `vector_group` là khung trang trí hoặc chữ (ví dụ khung "Bài giải"), không phải đồ thị; người đối chiếu loại bỏ. Công thức PPTX nằm trong chữ nên rõ ràng, nhưng bảng biến thiên là ảnh/vector nên cần xác nhận điều kiện.
- Render mỗi tệp PPTX lớn mất ~35 s (một lần, cache theo SHA-256).
- Không có mẫu PDF có vector đồ thị cần tách; không kiểm quét/OCR (ngoài phạm vi #62).

- Nhập lại cùng một tệp trả bản đã lưu (định danh theo owner + SHA-256). Nguồn DOCX đã nhập **trước** bản sửa này giữ kết quả cũ (ảnh chưa định vị, công thức nhúng báo rõ) cho đến khi xóa thư mục nguồn của owner; chưa có thao tác nhập lại có chủ đích (cần quyết định riêng).

## Trạng thái AC của #77
- AC01 (trích và truy nguồn): đạt trên bốn tệp thật, với giới hạn trên. AC02 (phân trang, một vị trí xác định + một ca nhiều vị trí): đạt (01 xác định; 02 nhiều vị trí). AC03 (evidence thật): có DOCX ảnh/OLE, DOCX ảnh lặp, PDF có hình, PPTX vector; **ghi nhận quyền dùng chưa đầy đủ** nên giữ #77 mở chờ chủ dự án xác nhận quyền dùng và kỳ vọng trục/nhãn/điều kiện từng hình. AC04: công thức, bảng có trạng thái rõ/chưa rõ; công thức ảnh trong PDF và vector chưa rõ như mô tả trên.
- Kỳ vọng đã xác minh chuyển cho #72: 01 hình hộp (trang 2), PDF 03 trang 18 (chóp S.ABCD), PPTX slide 6 (bảng biến thiên cần xác nhận điều kiện ngoài vùng cắt), 02 ảnh lặp (cần chọn vị trí).
