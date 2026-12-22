---
status: accepted
---

# Dàn ý tự học là nguồn của Cảnh và tác vụ tạo có thể phục hồi

MVP tự học xây Bài học từ Dàn ý đã xác nhận và dữ kiện nguồn đã đối chiếu. Bài học có ID riêng, có thể học độc lập hoặc được Khóa học tham chiếu. Luồng tự học dùng Mục và Cảnh linh hoạt để tổ chức giải thích, thực hành và đánh giá. Điều này thay thế giả định về đầu ra 5512 của [ADR 0002](0002-dan-y-la-nguon-chung.md) trong phạm vi tự học. Bài giảng cũ vẫn theo ADR 0002 trong giai đoạn tương thích.

Tác vụ chạy độc lập với tab. SQLite cục bộ lưu quyền phục hồi, checkpoint, lease và lượt gọi. IndexedDB lưu nội dung Bài học và lịch sử Learn. Ranh giới này giữ được tác vụ qua restart mà vẫn để trình duyệt sở hữu chỉnh sửa và lịch sử học. Server giữ kết quả chưa được nhận; trình duyệt chỉ xác nhận nhận sau khi đã ghi nội dung phù hợp.

## Các phương án đã cân nhắc

- Dùng mô hình bốn Hoạt động và Slide của 5512 cho tự học. Mô hình đó phục vụ hồ sơ và tiến trình tiết dạy, gây ràng buộc không phù hợp với bài học độc lập và câu hỏi tương tác.
- Giữ tác vụ trong bộ nhớ hoặc ghi đè JSON dưới khóa như probe đầu. Bộ nhớ mất qua restart. JSON ghi tại chỗ có cửa sổ hỏng tệp khi dừng giữa lần ghi. Thiết kế chọn transaction SQLite để cập nhật đồng thời quyền bước, hạn mức và checkpoint.
- Dùng phiên 24 giờ làm định danh chủ tác vụ. Phiên mất khi server khởi động lại. Cookie phục hồi có vòng đời riêng cho phép gắn phiên mới vào đúng tác vụ đã lưu mà worker vẫn giữ lease độc lập.

## Hệ quả

- Bỏ bước tự bổ sung kiến thức chưa kiểm chứng theo ADR 0014 khỏi luồng tự học. Phần diễn giải AI vẫn là bản nháp. Căn cứ tính điểm đi theo đúng phiên bản câu. Learn kiểm chữ ký bằng khóa công khai do chủ dự án quản lý và kiểm bản ghi thu hồi theo quy trình duyệt.
- Ngân sách đếm lượt đã giữ chỗ, kể cả khi sau gián đoạn chưa rõ nhà cung cấp có nhận. Khi kết quả về muộn, worker đã mất quyền không thể ghi đè kết quả mới.
- [ADR 0001](0001-zero-fallback-khi-ai-that-bai.md), [ADR 0008](0008-verified-chi-do-may-chung-minh.md) và [ADR 0011](0011-luat-tang-do-may-cuong-che.md) tiếp tục áp dụng. T03 chỉ chốt thiết kế. Thời điểm nghỉ đường sinh mới KHBD 5512 cần quyết định riêng sau nghiệm thu tương thích.
- [Thiết kế T03](../architecture/self-study-mvp-t03.md) ghi hợp đồng triển khai, kiểm thử cần thiết và phạm vi các lát.
