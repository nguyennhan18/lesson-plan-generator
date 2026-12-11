# LessonAI-5512

**Tự học Toán 12 theo chủ đề.** LessonAI-5512 đang phát triển một công cụ để học sinh gửi yêu cầu tạo **Bài học** theo chủ đề mình cần học. Mỗi Bài học hướng tới việc giúp học sinh hiểu kiến thức, theo dõi ví dụ có hướng dẫn và tự luyện tập.

![Học sinh tự học Toán tại bàn với máy tính và vở ghi đồ thị](docs/images/readme/self-study-cover.webp)

**Trạng thái dự án.** Trải nghiệm Tự học đang phát triển. Bản hiện tại chạy trên máy cá nhân và mở Bàn làm việc dành cho giáo viên. [Đặc tả Tự học](https://github.com/nguyennhan18/lesson-plan-generator/blob/8b0d729402eb1b65334b60b1b4658ecd8cde8ad4/project-management/phases/spec_self_study_mvp_2026-12-03.md) · [Tiến độ dự án](project-management/PROGRESS.md)

## Một Bài học sẽ diễn ra như thế nào?

> Em muốn học cách tìm cực trị của hàm số. Em đã biết tính đạo hàm nhưng còn lúng túng khi xét dấu.

![GIF lần lượt làm nổi bật ba bước: chọn chủ đề, xem đồ thị hàm số và tự làm bài tập](docs/images/readme/self-study-workflow.gif)

*Minh họa trải nghiệm Tự học dự kiến.* [Xem ảnh tĩnh](docs/images/readme/self-study-workflow.webp)

1. **Chọn nội dung cần học.** Học sinh gửi yêu cầu, xem và xác nhận Dàn ý trước khi tạo Bài học.
2. **Hiểu qua ví dụ.** Bài học minh họa cực trị bằng đồ thị, rồi hướng dẫn từng bước tính đạo hàm và xét sự đổi dấu để xác định cực trị.
3. **Tự luyện và xem phản hồi.** Học sinh làm một bài tương tự, có thể mở gợi ý hoặc xem lời giải. Chỉ câu có đáp án được máy kiểm chứng trong phạm vi hỗ trợ hoặc được giáo viên duyệt mới được tính vào kết quả đánh giá.
4. **Học tiếp khi quay lại.** Tiến độ học giúp học sinh trở lại đúng phần đang học dở.

Dự án hướng tới các chủ đề **Toán 12**. Phiên bản Tự học đầu tiên dự kiến được nghiệm thu với nhóm chủ đề **đạo hàm và ứng dụng**. [Phạm vi và tiêu chí nghiệm thu](https://github.com/nguyennhan18/lesson-plan-generator/blob/8b0d729402eb1b65334b60b1b4658ecd8cde8ad4/project-management/phases/spec_self_study_mvp_2026-12-03.md)

## Có thể dùng hôm nay

Trong **Bàn làm việc**, giáo viên có thể soạn Dàn ý và dùng Dàn ý đã duyệt để dựng Kế hoạch bài dạy theo Công văn 5512 và Bộ slide 16:9. Giáo viên có thể chỉnh sửa, xác nhận chuyên môn, trình chiếu hoặc xuất Word (`.docx`), PowerPoint (`.pptx`) và gói đôi (`.zip`).

Nội dung do AI tạo là bản nháp để giáo viên kiểm tra. Bài giảng được lưu trong trình duyệt và có thể sao lưu thành tệp JSON. Khi thao tác tạo nội dung gặp lỗi, ứng dụng báo lỗi và giữ bản soạn đang mở.

### Demo Bàn làm việc

Mở slide **Cực trị của hàm số** trong một Bài giảng đã nhập từ JSON, vào **Trình chiếu** rồi bật **Cực trị** và **Giao với trục** để xem các điểm trên đồ thị của hàm số $y = x^3 - 3x$.

![Demo trên Bàn làm việc: mở slide, trình chiếu đồ thị hàm bậc ba, rồi bật điểm cực trị và giao điểm với trục](docs/images/readme/workbench-demo.gif)

## Chạy trên máy

Các lệnh dưới đây dùng **Python 3.13**, **Node.js 26** kèm npm, Git và Make trên macOS hoặc Linux. Đây là các phiên bản Python và Node.js dùng trong CI.

```bash
git clone https://github.com/nguyennhan18/lesson-plan-generator.git
cd lesson-plan-generator
python3.13 -m venv app/backend/venv
app/backend/venv/bin/python -m pip install -r app/backend/requirements-lock.txt
app/backend/venv/bin/python -m pip install --no-deps -e app/backend
npm --prefix app/frontend ci
make build
make backend
```

Mở `http://127.0.0.1:8000` để vào Bàn làm việc. Để dùng tính năng AI, sao chép `infra/env.example` thành `app/backend/.env`, điền `GEMINI_API_KEY`, `GROQ_API_KEY` hoặc `OPENROUTER_API_KEY` theo nhà cung cấp và khởi động lại backend. Có thể mở Bàn làm việc và biên tập thủ công khi chưa cấu hình khóa. Một số thao tác nhận diện và đổi bài SGK cần tệp chương trình Toán 12 trong thư mục dữ liệu cục bộ. [Cấu hình và dữ liệu](infra/README.md) · [Các vấn đề đã biết](project-management/PROGRESS.md#known-issues--technical-debt-vấn-đề-đã-biết--nợ-kỹ-thuật)

Khi phát triển giao diện, giữ `make backend` chạy, mở terminal khác để chạy `make frontend`, rồi truy cập `http://localhost:5173`.

## Phát triển và đóng góp

Cài bộ phụ thuộc kiểm thử của backend, rồi chạy kiểm thử backend không cần kho học liệu cục bộ, kiểm thử frontend và bản dựng.

```bash
app/backend/venv/bin/python -m pip install -r app/backend/requirements-dev.txt
make test-backend PYTEST_ARGS="-m 'not corpus_integration'"
make test-frontend
make build
```

- Tra cứu cấu trúc backend FastAPI và frontend React. [Bản đồ mã nguồn](docs/architecture/repository.md)
- Xem thuật ngữ về Bài học, Bài giảng và Tiến độ học. [Thuật ngữ dự án](https://github.com/nguyennhan18/lesson-plan-generator/blob/8b0d729402eb1b65334b60b1b4658ecd8cde8ad4/GLOSSARY.md)
- Xem quy ước đóng góp và bằng chứng kiểm thử theo từng mốc. [Hướng dẫn làm việc](AGENTS.md) · [Tiến độ và nghiệm thu](project-management/PROGRESS.md)

Dự án dùng giấy phép MIT. [Giấy phép](LICENSE)
