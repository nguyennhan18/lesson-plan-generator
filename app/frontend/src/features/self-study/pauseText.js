/** Why a task is paused, in words, by the server's `pause_reason`. */
const PAUSE_TEXT = {
  user: 'Bạn đã tạm dừng.',
  cap_reached: 'Đã hết lượt gọi AI trong hạn mức. Cấp thêm lượt rồi bấm Retry.',
  provider_error: 'Nhà cung cấp AI đang lỗi hoặc quá tải. Chưa có nội dung nào bị thay đổi.',
  invalid_output: 'AI trả kết quả sai cấu trúc. Chưa có nội dung nào bị thay đổi.',
  recovery_exhausted: 'Một lần gọi bị mất dấu. Lượt đó vẫn được tính. Bấm Retry để thử lại.',
  configuration_error: 'Thiếu hoặc sai cấu hình AI (khóa API, model). Kiểm tra rồi bấm Retry.',
  source_changed: 'Dữ kiện nguồn lưu trong tác vụ không còn khớp nguồn trên máy chủ (mã lỗi ở từng bước), nên bước đó chưa chạy và chưa tốn lượt gọi. Nếu chữ nguồn đã đổi: Hủy tác vụ, cập nhật dữ kiện của Mục rồi tạo yêu cầu mới. Nếu chỉ cần đối chiếu lại hình hoặc nhập lại tệp nguồn: làm việc đó rồi bấm Retry.',
};

/** The demo replays recorded answers (services/self_study/replay.py) and has none for this request: the setup is fine, and Retry can only stop again. */
export const notRecorded = task => task.pause_reason === 'configuration_error' && task.steps.some(step => step.error_code === 'replay_not_recorded');

export const pauseText = task => (notRecorded(task)
  ? 'Bản demo không có câu trả lời AI ghi sẵn cho nội dung này. Chưa có nội dung nào bị thay đổi. Bấm «Hủy tác vụ» rồi tự soạn; muốn xem AI soạn, mở «Bài học mẫu (demo)» ở danh sách.'
  : PAUSE_TEXT[task.pause_reason]);
