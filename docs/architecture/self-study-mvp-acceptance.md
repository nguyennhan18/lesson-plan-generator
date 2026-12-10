# Nghiệm thu tích hợp MVP tự học Toán (T14, #76)

Nhánh `feature/self-study-mvp`, spec cha #62 (không đóng, không sửa). Tài liệu này ghi điều đã chạy thật ở lượt tích hợp cuối và điều còn thiếu. Test xanh không thay cho các cổng người thật (M1–M5, giáo viên ký, thiết bị): các mục đó vẫn `MISSING`.

## 1. Ba kịch bản bắt buộc (Playwright, backend thật, provider thử nghiệm, không gọi LLM)

Tệp: `app/frontend/e2e/self-study-acceptance.spec.js`. Chạy bằng `LESSONAI_TEST_PYTHON=<python của venv> LESSONAI_TEST_PORT=18080 npx playwright test e2e/self-study-acceptance.spec.js` sau `npm run build`.

| Kịch bản | Điều kiện đạt quan sát được | Kết quả lần chạy cuối |
| --- | --- | --- |
| 1. Tự tạo và học | Dàn ý xác nhận → tạo Cảnh → học → làm câu hỏi. Trước khi làm câu nào ghi "Chưa trả lời câu đánh giá nào", không có "0%". Câu có Cổng toán chứng minh vào Đánh giá; câu tương đương chưa xác minh là "Luyện tập", không vào mẫu số. Về workspace rồi mở lại: đúng bước 3/3; tải lại trang rồi mở lại: vẫn đúng bước. | đạt |
| 2. Tạo từ tài liệu | Nhập PPTX: hình truy về "Slide 2", mở nguồn gốc thấy slide, chưa đối chiếu điều kiện thì không có nút "Gắn hình"; sau đối chiếu gắn vào Cảnh, trong Learn mở lại đúng slide gốc; chữ nguồn đọc rõ thêm được vào Cảnh. Toàn bộ yêu cầu ghi (không phải GET) chỉ đến `/api/v1/self-study/*` và `/api/v1/session`, không có đường nào có chữ image/imagen/illustrat/picture. | đạt |
| 2b. Hình vector | Nhóm hình vector được cắt từ bản dựng LibreOffice, có vùng cắt thật (ảnh tải được, rộng hơn 50 px), mở nguồn thấy slide dựng. Cần `soffice`; không có thì ca tự bỏ qua kèm lý do ghi trong test. | đạt (`soffice` có trên máy chạy) |
| 3. Gián đoạn | Backend tự khởi động riêng bị `SIGKILL` khi Mục B đang chạy (provider thử nghiệm giữ mỗi bước 4 giây), UI báo mất kết nối, khởi động lại trên cùng thư mục dữ liệu: Mục A, B, C đều "Xong", "đã dùng 4 / N lượt" (3 bước + 1 lượt đã gửi trước khi kill vẫn được tính), đúng một yêu cầu tạo tác vụ, áp dụng được cho cả ba Mục. | đạt |

Các ca bổ sung ở tầng service (không thay thế E2E): mốc crash trước giữ chỗ, sau giữ chỗ, trước/sau commit, lease cũ gửi muộn, hai worker tranh bước (`test_self_study_tasks.py`); nhiều Bài học, trần dùng chung, tiếp quản và không chạy trùng (`test_self_study_course_run.py`); Retry không reset bộ đếm (`test_self_study_tasks.py`, `e2e/self-study-course.spec.js`). "Bộ đếm zero lượt sinh ảnh AI": mô hình ảnh bị loại khỏi route và chặn bằng mã `image_generation_blocked` kèm log cảnh báo (`test_self_study_scenes.py`, `test_self_study_outline_executor.py`); chưa có bộ đếm bền riêng cho lượt ảnh, nên E2E chứng minh ở biên mạng (không có yêu cầu tới đường ảnh) và test backend chứng minh ở biên executor.

## 2. Đo lượt gọi, token, thời gian chờ, lỗi, tạo lại, Cảnh bỏ

Không tìm thấy hồ sơ đường cơ sở Đợt 0 có số lượt gọi/token/thời gian chờ trong repo (`reports/t01-t02-probe-2026-12-03` là bằng chứng kiểm chứng công nghệ, không đo chi phí) và phiên này không có khóa nhà cung cấp, nên không so sánh được và không tuyên bố tiết kiệm.

| Ca | Lượt gọi provider thử nghiệm | Token | Thời gian chờ | Tỉ lệ lỗi | Tạo lại | Cảnh bỏ |
| --- | --- | --- | --- | --- | --- | --- |
| 1 Mục, tạo Cảnh (kịch bản 1, 2) | 1 (một lượt cho mỗi Mục, ước lượng đúng) | chưa xác định | chưa xác định | 0/1 (provider giả) | 0 | 0 |
| 3 Mục, bị kill giữa chừng (kịch bản 3) | 4 (3 + 1 tiếp quản) | chưa xác định | chưa xác định | 0/4 (không có lỗi provider) | 0 | 0 |
| 2 Bài học, trần 2/3 (`e2e/self-study-course.spec.js`) | 3 sau khi cấp thêm 1 lượt | chưa xác định | chưa xác định | 0/3 | 0 | 0 |

Số lượt là số thật đếm qua bộ đếm của tác vụ. Mọi số của mô hình thật (token, độ trễ, tỉ lệ lỗi, chi phí) là **chưa xác định**: provider thử nghiệm trả token cố định nên không dùng làm số liệu.

## 3. Bảng 24 user story

Trạng thái: **Đạt** = có tính năng và bằng chứng tự động; **Một phần** = làm một phần, phần còn lại nêu rõ; **MISSING** = chưa làm hoặc chưa có bằng chứng người thật.

Final Code Review ngày 2026-12-06 tìm được lỗi đã tái hiện làm một số dòng dưới đây **không còn đúng**: các dòng đó đang bị treo cho tới khi gói khắc phục tương ứng xong, xem mục 5. Bảng này chỉ được sửa lại khi gói W13 chạy, và không dòng `MISSING` nào được nâng lên.

| US | Ticket / AC | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| 1 Tạo Bài học từ chủ đề hoặc tài liệu | T04, T05.2 (#67), T10.1 (#77), T10.2 (#72) | Một phần | Từ chủ đề: có (Dàn ý nhập tay hoặc do AI). Từ tài liệu: nhập nguồn rồi gắn hình/chữ vào Cảnh; chưa có luồng tự dựng Dàn ý từ tài liệu. |
| 2 Khai báo mục tiêu, trình độ, kiến thức đã biết, ngôn ngữ | T04 | Đạt | Trường `goals`, `prerequisite_notes`, `duration_minutes`, `language`. |
| 3 Kiểm tra nền tảng ngắn và sửa giả định | T05.2 | Đạt | Tùy chọn `foundation_check`, giả định hiển thị để sửa. |
| 4 Xem, sửa, xác nhận Dàn ý | T04 | Đạt | Xác nhận khóa bản, "Sửa tiếp" tạo bản nháp mới. |
| 5 Bài học độc lập hoặc Khóa học có thứ tự và tiên quyết | — | MISSING | Chưa có thực thể Khóa học, thứ tự hay tiên quyết ràng buộc; `prerequisite_notes` chỉ là ghi chú chữ. Bản sao lưu để `courses: []`. |
| 6 Tạo một bài, nhóm bài, toàn bộ; tạo lại riêng một Cảnh | T06 (#68), T12 (#74) | Đạt | "Toàn khóa học" là tất cả Bài học đã xác nhận Dàn ý trên máy. |
| 7 Trực quan → định nghĩa → ví dụ → luyện tập → vận dụng | T06 | Đạt | Thứ tự mặc định, người tạo đổi được. |
| 8 Chủ động chuyển phần, gợi ý từng mức, lời giải, thử lại | T07 (#69) | Đạt | |
| 9 Quay lại đúng phần/bước | T07, kịch bản 1 | Đạt | Sau workspace và sau tải lại trang. |
| 10 Lưu từng lượt trả lời, mở gợi ý/lời giải | T07 | Đạt | Kho lịch sử riêng, chỉ thêm vào. |
| 11 Câu tương đương | T07, T08 | Đạt | Mở sau khi xem lời giải câu gốc. |
| 12 Chỉ được đánh giá bằng đáp án có căn cứ | T08 (#70) | Đạt, có giới hạn | Máy chỉ chứng minh mệnh đề gắn với đáp án, chưa tự biết mệnh đề đó có đúng là đáp án của đề; UI nêu nguyên văn điều đã chứng minh. |
| 13 Luyện câu chưa xác minh, không đúng/sai/0 điểm | T08 | Đạt | |
| 14 Tách Đánh giá khỏi Luyện tập | T08 | Đạt | |
| 15 Biết bài do AI tạo và giáo viên đã duyệt chưa | T09 (#71) | Đạt, có giới hạn | Chưa có vai trò giáo viên riêng; phiên chủ máy cục bộ là "giáo viên". |
| 16 Hình nguồn truy về tài liệu và trang gốc | T10.1, T10.2 | Một phần | Có và kiểm bằng tệp tổng hợp (PPTX ảnh nhúng và vector, DOCX hình lặp). **MISSING**: mẫu DOCX Toán thật và PDF thật có hình; PDF không phát hiện hình vector. |
| 17 Đối chiếu công thức chưa rõ trước khi dùng | T10.1, T10.2 | Một phần | Đoạn "Chưa rõ" chỉ vào Cảnh sau khi người dùng sửa theo nguồn; kiểm bằng tệp tổng hợp, chưa có mẫu thật. |
| 18 Xác nhận hàm, miền xét, điều kiện trước khi tính | T11 (#73) | Đạt, có giới hạn | Miền xét được ghi lại; Cổng toán chỉ xét đa thức/phân thức theo x trên ℝ. |
| 19 Tách trạng thái xác nhận đề và kết quả máy | T11 | Đạt | |
| 20 Tự nối lại theo dõi tác vụ | T05.2 (#67), kịch bản 3 | Đạt | |
| 21 Tiếp quản sau restart, giữ bài đã xong | T05.1, T12, kịch bản 3 | Đạt | |
| 22 Thấy giới hạn lượt và lý do tạm dừng | T05.2, T12 | Đạt | |
| 23 Duyệt đúng nội dung hiện tại, thu hồi khi đổi | T09 | Đạt, có giới hạn | Chưa cấu hình khóa công khai giáo viên của chủ dự án, chưa có thu hồi thủ công mà không sửa nội dung. |
| 24 Mở, xuất hoặc chuyển Bài giảng v2/v3 giữ bản gốc | T13 (#75) | Một phần | Mở/xuất bản cũ không đổi; chuyển tạo bản sao mới kèm báo cáo, kho cũ chỉ đọc. **MISSING**: dữ liệu giáo viên thật ẩn danh; quota và nhiều tab mới thử bằng IndexedDB giả. |

## 4. Còn MISSING và quyết định cần chủ dự án

- Cổng người thật vẫn mở và không được đánh PASS ở đây: M1–M5, giáo viên ký toán/sư phạm, nghiệm thu thiết bị thật, người duyệt nguồn RAG.
- Mẫu thật: DOCX Toán có ảnh nổi/neo, PDF có lớp chữ kèm hình, Bài giảng v2/v3 giáo viên đã ẩn danh. Thiếu mẫu nên AC05 của T10.2/T13 chạy trên tệp tổng hợp.
- Số đo của mô hình thật (token, độ trễ, lỗi, chi phí) và hồ sơ đường cơ sở Đợt 0: chưa có.
- Khóa học có thứ tự/tiên quyết (US5) và dựng Dàn ý từ tài liệu (US1): chủ dự án quyết định có nằm trong MVP hay tách vé mới.
- Nguồn tài liệu lưu ở `config_dir()/self_study_sources` và lịch sử học (`lessonai-self-study-history`) chưa nằm trong gói sao lưu JSON; mất thư mục nguồn thì ảnh nguồn của Cảnh cũ không mở được (UI báo lỗi, không dựng ảnh giả).
- Bộ đếm bền riêng cho lượt sinh ảnh AI (hiện chỉ chặn và log).
- Cấu hình khóa công khai giáo viên và thu hồi thủ công (T09).

## 5. Findings chặn nghiệm thu (Final Code Review 2026-12-06)

Review toàn bộ MVP tự học trên `feature/self-study-mvp` tại `fad9220`. Danh sách đầy đủ, nguyên nhân, bằng chứng và kế hoạch khắc phục W1–W13 nằm ở [quyết định 2026-12-06](../../project-management/decisions/self-study-review-fixes-2026-12-06.md). Mục này chỉ ghi phần ảnh hưởng tới nghiệm thu. Không dòng nào ở mục 3 được nâng trạng thái vì mục này.

**Nghiệm thu tích hợp (#76) không được ký khi các gói P0–P2 chưa xong.** Lý do: các lỗi dưới đây làm nội dung sai được trình bày như đã kiểm chứng, nên "đạt" của kịch bản tự động hiện không phản ánh hành vi thật.

| Dòng US bị treo | Finding | Điều đã quan sát được |
| --- | --- | --- |
| US12, US13, US14 (đang ghi "Đạt") | R1 (W2) | `assess_question` bỏ qua phương án nhiễu **không khai mệnh đề**, nên câu có hai đáp án đúng vẫn được cấp bằng chứng máy và vào Đánh giá. Cùng lỗi đó bị chặn khi phương án có khai mệnh đề. |
| US12, US15, US19, US23 (đang ghi "Đạt" hoặc "Đạt, có giới hạn") | B2 (W1) | `updateQuestion` xoá `blocked`/`problems` khi sửa tay, mở lại đường nộp đáp án và Xác nhận chuyên môn cho câu đã bị chứng minh sai. |
| US16, US17 (đang ghi "Một phần") | B1 (W10) | Số mũ và chỉ số dưới của DOCX/PPTX bị san phẳng nhưng đoạn vẫn `clear`, nên dữ kiện sai về mặt toán vào prompt và vào Learn như chữ gốc. |
| US4, US9, US10 (đang ghi "Đạt") | B6 (W7) | "Sửa tiếp" làm mất đường vào Learn của bản đã xác nhận; lịch sử học của bản cũ không mở lại được. |
| US1, US16, US17 (đang ghi "Một phần") | B3 (W8/W9) | Căn cước nguồn gắn owner và căn cước dữ kiện sinh mới mỗi lần trích xuất: khôi phục sang owner khác hoặc trích xuất lại làm cả yêu cầu bị từ chối `422`, chưa có nút gỡ nguồn khỏi Mục. |
| US20, US21, US22 (đang ghi "Đạt") | B4, B5, R5 (W3–W6) | Áp dụng kết quả không lọc theo loại bước (ghi sai chỗ, mất payload); `resolve` đọc–sửa–ghi ngoài khoá (`FileNotFoundError` thật); `get_service` không khoá nên có thể tốn thêm lượt gọi sau restart. |
| Mục 4 (sao lưu) | R2 (W11) | Gói sao lưu không có trần dung lượng và ghi tệp trước khi báo nguồn thiếu. Trần đã duyệt: 24 MiB mỗi nguồn, 48 MiB toàn gói, kèm xác nhận của người dùng trước khi ghi gói không đầy đủ. **Đã làm ở S6 (`47ffd9e`, 2026-12-09)**: `too_large` qua kênh `missing`, kiểm độ dài base64 trước khi giải mã, hộp thoại xác nhận ở cả hai đường xuất; chi tiết và hạn chế ở PROGRESS. |

**Không đổi bởi review này:** mọi cổng do người thật ký (M1–M5, chữ ký giáo viên Toán/sư phạm, nghiệm thu thiết bị, người duyệt nguồn RAG) vẫn `MISSING`; AC03 của #77, AC05 của #72/#75 và ngưỡng #94 trên PDF thật thứ hai vẫn `MISSING` vì chưa có tài liệu giáo viên thật. Ca E2E nhiều tab của #87 đã được điều tra ở S7 (W12, `f4bf8a1`, 2026-12-11): đua trong chính test, không mất dữ liệu; test đã sửa, chi tiết ở PROGRESS.
