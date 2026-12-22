# Bàn giao T03 — Thiết kế MVP tự học Toán

Làm việc trên `feature/self-study-mvp`. Phạm vi của [T03 #65](https://github.com/nguyennhan18/lesson-plan-generator/issues/65) là ADR, state machine, hợp đồng và quyết định triển khai. Đặc tả nguồn là [#62](https://github.com/nguyennhan18/lesson-plan-generator/issues/62).

## Trạng thái và bằng chứng

- [T01 #63](https://github.com/nguyennhan18/lesson-plan-generator/issues/63) hoàn tất theo AC01 ở mức probe. Tiêu chí cũ và lý do điều chỉnh lưu trong thân issue. Ảnh raster và đồ thị vector lồng nhóm PPTX đã được đối chiếu với slide gốc. Vùng cắt đồ thị giữ đủ 7/7 nhãn; khối điều kiện ngoài crop nằm trên slide gốc. Ca DOCX tổng hợp minh họa một ảnh inline khớp duy nhất ở trang 2 và ảnh lặp có nhiều ứng viên. PDF có lớp văn bản đã được kiểm trích chữ và số trang.
- [T02 #64](https://github.com/nguyennhan18/lesson-plan-generator/issues/64) hoàn tất probe. Tiến trình OS thật đã kiểm claim, thu hồi và loại kết quả muộn. Probe SQLite với provider giả kiểm transaction giữ lượt, Retry/fallback và hai tiến trình tranh lượt cuối; một tiến trình mới vẫn bị chặn khi hết cap.
- Đọc [FINDINGS gốc](../../reports/t01-t02-probe-2026-12-03/FINDINGS.md) cùng [FINDINGS bổ sung](../../reports/t01-t02-probe-2026-12-03/followup-e7a8905/FINDINGS.md). Hai báo cáo ghi trạng thái tại thời điểm chạy. Các cập nhật checklist và phạm vi nằm trong ticket. Kế thừa evidence PASS. Các dữ liệu giáo viên và ảnh crop thật ở workspace riêng tư.

## Quyết định chủ dự án đã duyệt

- Giữ đủ DOCX, PPTX và PDF có lớp văn bản. Hình crop có tham chiếu slide/trang gốc. Khi điều kiện nằm ngoài crop hoặc vị trí nguồn chưa rõ, đưa người dùng về nguồn để đối chiếu trước khi dùng; không suy đoán điều kiện, trang hoặc tọa độ.
- Giữ owner session 24 giờ, credential phục hồi riêng và worker lease độc lập. T03 chốt vòng đời credential, storage và API, cũng như hành vi khi đổi phiên, đổi hồ sơ trình duyệt hoặc mất quyền phục hồi.
- Ưu tiên đánh giá SQLite cho task storage. Evidence SQLite hiện chỉ bao phủ cap đồng thời và Retry ở tiến trình mới. Evidence crash trước lưu ở probe JSON riêng. T03 cần xác định các bảo đảm và ca kiểm hồi phục còn thiếu.
- Tách T10 thành hai lát đã đăng ký. T05 được duyệt tách hai lát về nguyên tắc; T03 chốt ranh giới và cách cập nhật ticket #67, tối đa 15 tệp/một context mỗi lát.

## Việc T03 cần chốt

- **AC01 và AC03.** Mô tả cả trạng thái tác vụ và bước, chuyển trạng thái trước/sau gửi/lưu, dừng/hủy, mở lại, ghi nhận kết quả chưa rõ, lease/fencing, Retry/fallback và quyền tiếp quản. Chốt điểm giữ lượt trước mỗi lần gửi, chính sách đếm khi chưa biết provider nhận hay chưa, đơn vị/cap tổng và cách cấp thêm. Nếu chọn SQLite, định nghĩa transaction, xung đột ghi, migration/backup và bằng chứng restart ở các ranh giới checkpoint/ghi kết quả. Replay sau gián đoạn phải giữ phần đã hoàn tất.
- **AC02 và AC03.** Chốt hợp đồng Khóa học, Bài học, Mục, Cảnh, câu hỏi, Lượt trả lời, nguồn và tác vụ; ID, phiên bản/dấu vân tay, tương thích và di trú, endpoint nghỉ hưu và envelope lỗi. Đề xuất từ T02 dùng `owner_id` bền với credential ngẫu nhiên độc lập cho cùng hồ sơ local, lưu hash phía server và cấp lại quyền sau restart/hết phiên khi chứng minh credential. Chốt cơ chế đăng ký, thời hạn, cookie, thu hồi, mất credential và việc ràng buộc quyền list/read/Retry/hủy đúng chủ.
- **AC04 và AC05.** Tách đánh giá/luyện tập, căn cứ chấm, hiệu lực xác nhận và thu hồi theo phiên bản, lịch sử gắn đúng câu. Đọc GLOSSARY và ADR 0001, 0002, 0008, 0011, 0014 trước khi ghi quyết định thay thế phần 5512 liên quan. Giữ zero-fallback, Phạm vi công bố và layering; rà giả định giáo viên soát nội dung làm giàu chưa kiểm chứng.
- **AC06.** Xin chủ dự án chốt các cổng schema/API, schema version, runtime trích/render và dependencies, owner storage và App state nếu đề xuất đổi. Với DOCX, định nghĩa trang theo snapshot render và xử lý nhiều ứng viên; giữ điều kiện đối chiếu gốc cho PDF có lớp văn bản. T05 dự kiến nền server/recovery/budget và tích hợp Dàn ý/UI; T12 tái dùng cùng checkpoint/lease/budget cho nhiều Bài học.

## Lát T10 và phụ thuộc

| Vé | Bàn giao cần nghiệm thu | Phụ thuộc |
|---|---|---|
| [#77 · T10.1](https://github.com/nguyennhan18/lesson-plan-generator/issues/77) | Nhập, truy nguồn, định vị và evidence DOCX Toán thật có ảnh/bố cục phức tạp, vị trí mơ hồ, hình trong PDF có lớp văn bản. | #63, #65 |
| [#72 · T10.2](https://github.com/nguyennhan18/lesson-plan-generator/issues/72) | Từ nhập tới cảnh, mở đúng nguồn, giữ trục/nhãn/điều kiện, đối chiếu trước khi dùng và chặn đúng phần phụ thuộc. | #63, #68, #77 |
| [#76 · T14](https://github.com/nguyennhan18/lesson-plan-generator/issues/76) | Nghiệm thu tích hợp theo spec. | Giữ #72 trong các blocker. |

#65 giữ hai dependency #63 và #64 để truy nguồn quyết định. Cả hai đã đóng. Bước tiếp theo là soạn thiết kế T03 và trình các quyết định còn mở cho chủ dự án. Các cổng nghiệm thu do con người ký giữ nguyên.
