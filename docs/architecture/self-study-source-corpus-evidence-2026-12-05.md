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
- PDF 03: công thức là ảnh nhỏ (377 ảnh, diện tích trung vị ≈ 0,24% trang) nên mỗi ký hiệu thành một "hình" cần đối chiếu. **Đã xử lý ở #94** (xem mục cuối): trang có ảnh nhỏ nằm trong dòng chữ thành `unclear`. Hình vector trong PDF không được tách riêng (cảnh báo có sẵn). Chưa phân loại ảnh-công thức với ảnh-đồ thị.
- PPTX 04: nhiều `vector_group` là khung trang trí hoặc chữ (ví dụ khung "Bài giải"), không phải đồ thị; người đối chiếu loại bỏ. Công thức PPTX nằm trong chữ nên rõ ràng, nhưng bảng biến thiên là ảnh/vector nên cần xác nhận điều kiện.
- Render mỗi tệp PPTX lớn mất ~35 s (một lần, cache theo SHA-256).
- Không có mẫu PDF có vector đồ thị cần tách; không kiểm quét/OCR (ngoài phạm vi #62).

- Nhập lại cùng một tệp trả bản đã lưu (định danh theo owner + SHA-256). Nguồn DOCX đã nhập **trước** bản sửa này giữ kết quả cũ (ảnh chưa định vị, công thức nhúng báo rõ) cho đến khi nhập lại: #95 trích xuất lại nguồn bản cũ khi nhập cùng tệp (mục cuối).

## Trạng thái AC của #77
- AC01 (trích và truy nguồn): đạt trên bốn tệp thật, với giới hạn trên. AC02 (phân trang, một vị trí xác định + một ca nhiều vị trí): đạt (01 xác định; 02 nhiều vị trí). AC03 (evidence thật): có DOCX ảnh/OLE, DOCX ảnh lặp, PDF có hình, PPTX vector; **ghi nhận quyền dùng chưa đầy đủ** nên giữ #77 mở chờ chủ dự án xác nhận quyền dùng và kỳ vọng trục/nhãn/điều kiện từng hình. AC04: công thức, bảng có trạng thái rõ/chưa rõ; công thức ảnh trong PDF và vector chưa rõ như mô tả trên.
- Kỳ vọng đã xác minh chuyển cho #72: 01 hình hộp (trang 2), PDF 03 trang 18 (chóp S.ABCD), PPTX slide 6 (bảng biến thiên cần xác nhận điều kiện ngoài vùng cắt), 02 ảnh lặp (cần chọn vị trí).


## #94 — PDF: trang có thể thiếu công thức dạng ảnh (2026-12-05)

Quy tắc (không OCR, không schema mới): đơn vị trang là `unclear` khi trang có ít nhất một ảnh **nhỏ** (< 1% diện tích trang), **nằm trong dòng chữ** (chia sẻ ≥ 50% chiều cao của cái thấp hơn trong ảnh và dòng, cách chữ ≤ 2% bề rộng trang), và **không phải biểu tượng lặp** (cùng điểm ảnh ≥ 3 lần trên trang). Ảnh đứng riêng một dòng, hình lớn và biểu tượng lặp không tính. Trang không có dấu hiệu giữ `clear`.

Kết quả trên `03_math12_text.pdf`: 22/23 trang `unclear`, chỉ trang 1 (bìa, chỉ ảnh lớn) `clear`. Đã nhìn trang 10: toàn công thức ảnh trong dòng và dòng riêng. Ngưỡng nhạy? Quét diện tích ảnh nhỏ 0,5%/1%/2% và số lần lặp 2/3/5: luôn 22/23 (kết quả không phụ thuộc ngưỡng trên mẫu này). Lần đầu tôi dùng quy tắc "chồng ≥ 50% chiều cao ảnh" và nó bỏ sót 6 trang vì phân số cao hơn dòng chữ (16/23); đã sửa và có trong test.

Nguồn kiểm: **chỉ một PDF Toán có lớp chữ thật** (tệp 03). `SGK-Toan-12.pdf` trong kho dữ liệu dự án là bản quét (0 ký tự), nên không dùng được; PDF xuất của dự án (`export-fixture.pdf`) không có ảnh nhỏ → 7/7 `clear`. Ba ca đối chứng dựng bằng LibreOffice trong test: công thức ảnh trong dòng (unclear), biểu tượng lặp, logo đứng riêng, hình lớn (đều `clear`), và trang độc lập chỉ có chữ giữ `clear`. **Ngưỡng còn tạm thời**: cần thêm PDF Toán thật (ví dụ đề thi/giáo án có công thức Word xuất PDF) từ chủ dự án để xác nhận không bỏ sót công thức ảnh nằm riêng một dòng cạnh lề (khó phân biệt với logo) và không báo thừa ở tài liệu có biểu tượng không lặp.


## #72 trên corpus thật (2026-12-05, sau #94)

Chạy qua HTTP thật (`TestClient`, owner đã ghi danh, LibreOffice 26.8.0.3), không LLM:

| Tệp | Kết quả |
|---|---|
| 02 DOCX ảnh lặp | 14 vị trí, 14 ứng viên có id khác nhau (8 hình có 4 ứng viên, 6 hình có 6; trang 1 và 2). Chọn 14/14 qua `candidate_id` thành công. Chọn lại vùng đã gắn cho hình khác bị `422 source_position_unresolved`. Sau `conditions_confirmed`: `resolved`, vùng cắt 442×248 px (hình hộp ABCD.A′B′C′D′ đủ nhãn, đối chiếu bằng mắt). |
| 01 DOCX phức tạp | hình ở trang 2: `resolved` sau khi xác nhận điều kiện. |
| 04 PPTX vector | hình có vị trí: `resolved` sau xác nhận; 13 vector chưa xác định vùng: `candidate_id` không có hiệu lực (422), vẫn chờ đối chiếu. |
| 03 PDF | hình chọn: `resolved` sau xác nhận; đơn vị văn bản: 22 `unclear`, 1 `clear` (#94). |

Lưu ý: ở tệp 02 tôi chọn ứng viên theo thứ tự xuất hiện chỉ để thử cơ chế; hệ thống không tự suy ra vị trí, và việc ứng viên thứ k ứng với vị trí thứ k trong tài liệu chưa được xác nhận bởi người. Đối chiếu của giáo viên (kỳ vọng từng hình) vẫn thiếu nên **AC03 của #77 giữ MISSING**; **AC05 của #75 giữ MISSING** (không có Bài giảng v2/v3 ẩn danh). Chưa thử trên trình duyệt với corpus thật (chỉ HTTP); e2e dùng tệp tổng hợp.


## #95 — Trích xuất lại nguồn đã nhập (2026-12-05)

**Kiểm thử.** `test_self_study_sources.py` 35 passed (LibreOffice thật). Sáu test mới: nguồn hiện tại không trích xuất lại; nguồn cũ trích xuất lại và giữ hình tương đương, snapshot và vùng cũ vẫn mở được; bảy lỗi tiêm riêng lẻ (vùng lệch, điểm ảnh vùng khác, dấu vân tay hình, căn cứ điều kiện, trang, chữ lân cận, mất hình) đều đưa hình về `needs_*_review`; trích xuất thất bại giữ nguyên bản cũ và báo `source_reextract_failed`; hai lượt nhập đồng thời chỉ trích xuất một lần; nguồn PDF được trích xuất lại, trạng thái trang mới và hình `resolved` giữ nguyên. Kiểm đột biến: bỏ lần lượt kiểm IoU, kiểm ảnh của vùng, kiểm dấu vân tay và khóa thì mỗi test tương ứng đỏ.

**Trên corpus thật** (HTTP `TestClient`, LibreOffice thật, không LLM; xác nhận điều kiện mọi hình có vị trí, hạ `extraction_version` về 0 rồi nhập lại cùng tệp; chạy cả khi có và không có `fingerprints`, kết quả như nhau):

| Tệp | Trước → sau |
|---|---|
| 01 DOCX | 6 `resolved` → 6 `resolved` |
| 02 DOCX ảnh lặp | 14 `resolved` → 14 `resolved` |
| 03 PDF | 377 đơn vị `resolved` → 377 `resolved` |
| 04 PPTX | 73 `resolved` → 71 `resolved` + 2 `needs_condition_review`; 13 vector chưa xác định vùng (script đã bấm xác nhận nhưng chưa thể `resolved`) về `needs_location_review` theo trích xuất mới |

Cả bốn tệp đều có cảnh báo `source_reextracted`. Hai hình của tệp 04 bị yêu cầu đối chiếu lại: xem mục "Nguyên nhân hai hình PPTX" bên dưới (không phải do hình mơ hồ như ghi nhầm lúc đầu).

**Giới hạn.** Ngưỡng IoU 0,9 và Hamming 20 đặt theo ca tổng hợp và bốn tệp này, chưa kiểm trên tài liệu giáo viên khác. Nguồn bản cũ không có `fingerprints` nên dựa vào so ảnh vùng. Danh sách ứng viên vẫn chỉ hiển thị trang và vùng. Ngưỡng aHash không áp dụng được cho ảnh EMF/WMF (xem dưới). **AC03 của #77 và AC05 của #75 vẫn MISSING**; #94 giữ thuật toán, ngưỡng còn tạm thời và đang chờ thêm PDF Toán thật (không OCR, không dependency mới).


### Nguyên nhân hai hình PPTX chuyển `needs_condition_review` (2026-12-05)

Đo bằng cách bọc `_keeps_resolved` và in từng điều kiện cho hai hình bị từ chối (đều ảnh trên slide 1 của tệp 04):

| Điều kiện | Kết quả |
|---|---|
| Cùng slide | có |
| IoU của vùng | 1,0 |
| SHA-256 byte vùng cũ so với vùng mới | **giống hệt** (cũng bằng SHA-256 ảnh trong dấu vân tay mới) |
| `_same_picture` (aHash) | **False** |

Hai ảnh là EMF/WMF (đầu byte `01 00 00 00`). Pillow trên macOS không có bộ đọc: `cannot find loader for this WMF file`, nên `_ahash` trả `None` và `_same_picture` trả `False`. Hai hình còn lại trên slide 1 là PNG và được giữ. Đây là hành vi "không chắc thì đối chiếu lại" đúng thiết kế: không có cách so ảnh thì không tự giữ `resolved`. Giả thuyết trước đó của tôi (hình mơ hồ trên slide có 4 ảnh cùng chữ lân cận) **sai**; con số 71/73 đúng, lý do ghi nhầm.

Theo chỉ đạo của chủ dự án, **không nới validator để đạt 73/73**. Nếu muốn giữ các hình này, phương án cần chủ dự án quyết định (chưa làm): coi byte vùng giống hệt (cùng SHA-256) là bằng chứng "cùng ảnh", dùng aHash chỉ khi byte khác. Phương án này không đổi kết quả với ảnh giải mã được (byte giống thì aHash cũng giống) và chỉ đổi với ảnh Pillow không đọc được; nó mở rộng điều kiện giữ nên cần duyệt riêng. Tính đến nay chưa có tệp DOCX/PDF nào gặp trường hợp này; đồng thời chưa có test cho nó.

### E2E Bài học đã tham chiếu snapshot cũ (#95)

`e2e/self-study-sources.spec.js`, ca "nguồn được trích xuất lại: Bài học đã gắn hình vẫn mở đúng tài liệu, trang và hình cũ trong Learn". Backend thật, trình duyệt thật, LibreOffice thật, tệp DOCX tổng hợp hai hình giống nhau, không LLM. Luồng: nhập, chọn vùng, đối chiếu điều kiện, gắn vào Cảnh, lưu, học (ghi URL và SHA-256 byte của ảnh vùng cắt và ảnh trang gốc qua `page.request`); hạ `meta.json` về dạng trước #95 (bỏ `extraction_version` và `fingerprints`); nhập lại cùng tệp qua giao diện; học lại.

Khẳng định: giao diện hiển thị "Nguồn được trích xuất lại"; phản hồi có `source_reextracted` và snapshot mới khác snapshot cũ (nghĩa là đã trích xuất lại thật); không tài sản cũ nào bị mất khỏi `meta.json`; Learn dẫn đúng tài liệu và "Trang 1"; URL ảnh vùng cắt và ảnh trang **không đổi** và trả HTTP 200 với đúng SHA-256 cũ; ảnh trang của Bài học không phải ảnh trang do lần trích xuất mới tạo.

Kiểm đột biến: xóa tệp vùng cắt và ảnh trang cũ sau khi trích xuất lại thì ca đỏ (`Expected: 200, Received: 500` cho tài sản cũ); mã sạch thì xanh. Lần đầu tôi dùng cách kiểm "ảnh tải được trong trang" và đột biến **vẫn xanh** vì trình duyệt phục vụ ảnh từ bộ nhớ đệm; đã đổi sang `page.request` và kiểm trạng thái HTTP.

Phát hiện ngoài phạm vi (nay đã sửa ở #96, mục dưới): một tài sản có trong `meta.json` nhưng mất tệp trên đĩa trả HTTP 500 thay vì 404.


### #96 — Tài sản mất tệp trả 404 thay vì 500 (2026-12-06)

`read_asset` chỉ bắt `FileNotFoundError` khi đọc tệp tài sản và trả `SourceNotFound` (HTTP 404, mã `not_found`, cùng envelope và `X-Request-ID`). Lỗi I/O khác (quyền, thư mục thay cho tệp, ...) vẫn là lỗi máy chủ, không bị che; kiểm owner, `asset_id` không có trong meta và `api_contract.json` không đổi; không dựng nội dung thay thế.

TDD tại seam HTTP: ca "tài sản có trong meta nhưng mất tệp" đỏ trước (`FileNotFoundError` lọt ra thành 500), xanh sau; kiểm: phản hồi 404 đúng envelope, không lộ đường dẫn đĩa, tài sản khác của cùng nguồn vẫn 200, owner khác vẫn 404. Ca thứ hai (tệp bị thay bằng thư mục, `IsADirectoryError`) giữ 500; đột biến đổi `except FileNotFoundError` thành `except OSError` làm ca này đỏ. `test_self_study_sources` 37 passed; backend `-m 'not corpus_integration'` 434 passed (có `test_openapi_contract`); `lint-imports` 1 kept 0 broken. Không chạy Playwright/Node (không đổi frontend). Không tự phục hồi tài sản mất: nguồn có tài sản mất tệp vẫn cần nhập lại. AC03 của #77 và AC05 của #75 vẫn MISSING.

