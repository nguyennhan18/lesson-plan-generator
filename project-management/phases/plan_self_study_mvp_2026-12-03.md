# Kế hoạch MVP tự học Toán trên web local

Ngày: 03/12/2026. Trạng thái: phạm vi và ba kịch bản nghiệm thu đã được chủ dự án thống nhất qua Q1–Q36; chưa triển khai, chưa nghiệm thu. Các lựa chọn công nghệ còn cần đợt kiểm chứng kỹ thuật.

Tài liệu căn cứ: [hồ sơ Q1–Q36 và bằng chứng mã](discussion_flexible_course_generation_2026-12-02.md). [Kế hoạch ngày 02/12](plan_flexible_course_generation_2026-12-02.md) giữ làm tham chiếu định hướng; bản này tổng hợp phạm vi mới đã thống nhất, đặc biệt thứ tự chất lượng, tiến độ học và kiểm soát lượt gọi trong MVP.

Snapshot khảo sát: LessonAI HEAD `56eb91f`, khác baseline handbook `5bec533`; workspace có thay đổi chưa commit được liệt kê trong hồ sơ thảo luận. OpenMAIC được đọc ở `e583e163` để tham khảo cơ chế; các tính năng của OpenMAIC không mặc nhiên tồn tại trong LessonAI.

## 1. Mục tiêu và phạm vi

Làm cho một người học trên một trình duyệt có thể tự tạo, học, luyện tập và tiếp tục một Bài học hoặc chuỗi Bài học, với nội dung giữ ổn định trong lúc học. Sản phẩm vẫn phục vụ giáo viên chuẩn bị bài, nhưng trọng tâm bản đầu là tự học.

- Phạm vi nội dung là Toán học; nghiệm thu đầu tiên bằng đạo hàm và ứng dụng Toán 12 trong Toán THPT. Chưa cam kết chất lượng các môn khác hoặc toàn bộ chủ đề Toán.
- Chạy trên web local: backend trên máy chủ dự án, dùng qua trình duyệt. Chưa triển khai công khai, tài khoản, đồng bộ hoặc giao bài từ xa.
- Không ép bài thành một tiết 45 phút, bốn Hoạt động 5512 hay số slide cố định. Có mục tiêu, kiến thức đầu vào và trình tự học hợp lý; thời lượng mong muốn có thể bỏ trống.
- Khóa học gồm các Bài học có thứ tự/mục tiêu/tiên quyết; Bài học đơn lẻ hợp lệ. Người dùng chọn tạo một bài, nhóm bài hoặc toàn khóa học, có thể xem bài đầu trước khi tạo tiếp.
- Luồng chung: xem trước trong workspace → vào toàn màn hình mặc định ở Learn → quay lại workspace để chỉnh sửa hoặc dùng tích hợp hội thoại sau này. Dùng chung nội dung và renderer, không xây hệ Khóa học hoặc trình phát thứ hai.

## 2. Trải nghiệm học và đánh giá

### Đầu vào và đề cương

Thu thập nhu cầu/chủ đề/tài liệu, mục tiêu, lớp/trình độ, kiến thức đã biết và ngôn ngữ. Khi chưa rõ điểm bắt đầu, đề xuất kiểm tra nền tảng ngắn; không bắt mọi học sinh kiểm tra. Hiển thị giả định để sửa được.

Người dùng xác nhận đề cương trước khi tạo nội dung. Học sinh dùng giao diện xác nhận gọn; giáo viên có công cụ chỉnh chi tiết. Không tự coi điểm kiểm tra đầu vào hoặc một lượt trả lời đúng là bằng chứng thành thạo.

### Tiến trình mặc định theo từng cụm kiến thức

Giải thích trực quan → định nghĩa và công thức → ví dụ có hướng dẫn → luyện cơ bản → vận dụng → nâng cao tùy chọn.

Định nghĩa/công thức phải giải thích ký hiệu, điều kiện áp dụng và nhầm lẫn liên quan; dùng định lý/tính chất khi phù hợp. Học sinh được chuyển phần chủ động, nhận gợi ý từng mức, quay lại phần liên quan, xem lời giải và thử lại; không khóa học tiếp bằng một ngưỡng điểm chưa được chốt.

### Lịch sử học

- Lưu vị trí/phần/bước đang học để quay lại workspace rồi tiếp tục đúng chỗ và mở lại sau.
- Lưu từng lượt trả lời, trạng thái nộp và kết quả đủ căn cứ; giữ lần đầu/lần sau để đánh giá quá trình.
- Chỉ hiện đã xem gợi ý/lời giải khi thực sự ghi nhận hành động mở. Đã chấm hoặc lời giải đã render không đủ chứng minh đã xem hay hiểu.
- Chuẩn bị câu tương đương để kiểm tra lại; cách chọn số câu/mức độ và lượt thử dùng cho tóm tắt cần đặc tả bằng dữ liệu thực tế.

### Quy tắc đánh giá bắt buộc

Chấm tự động trắc nghiệm A–D trong bản đầu; tự luận để người học tự làm và đối chiếu lời giải, không coi là đã được máy chấm đúng.

Với bài học sinh tự tạo, chỉ đưa câu vào đánh giá khi đáp án đã được máy kiểm chứng trong phạm vi hỗ trợ hoặc giáo viên duyệt. Schema có một phương án được đánh dấu đúng chưa chứng minh đáp án đúng về toán học. Không coi phương án nhiễu cố ý sai là lỗi khiến cả câu bị chặn.

Tách hai nhóm, với các con số sau chỉ là ví dụ giao diện:

- Đánh giá: “Đúng 3/4 câu đã xác minh”.
- Luyện tập: “Đã làm thêm 2 câu chưa xác minh”; hiện “Đáp án chưa xác minh”, lưu lựa chọn nhưng không gán đúng/sai/0 điểm và không đưa vào mẫu số/điểm tổng.
- Không có câu đủ căn cứ: “Chưa đủ dữ liệu đánh giá”, không hiện 0%.

Không gắn nhãn thành thạo từ một lượt đúng, không quy thời gian mở trang thành bằng chứng hiểu bài. Phần khác của bài vẫn học được khi một câu chưa xác minh.

## 3. Nội dung, nguồn và hình Toán

### Loại nội dung bản đầu

Giải thích, định nghĩa/công thức, ví dụ từng bước, câu hỏi có gợi ý/lời giải/phản hồi và hình Toán tương tác đã có: đồ thị, Bảng biến thiên, các hình 3D/Oxyz trong phạm vi hỗ trợ. Không mở rộng loại hình hoặc chạy mã mô phỏng AI tùy ý.

AI tạo bản nháp có thể học khi chưa được giáo viên duyệt. Giữ riêng nguồn “Trợ giảng AI tạo” và trạng thái “Chưa được giáo viên duyệt”/“Giáo viên đã duyệt”. Mọi xác nhận chỉ áp dụng cho đúng nội dung/phạm vi đã xem; không tự tạo người duyệt. Sửa nội dung phải làm mất hiệu lực xác nhận cũ cho bản sửa.

### Tài liệu và ảnh nguồn

- Nhập DOCX/PPTX và PDF có lớp văn bản; PDF scan/OCR để sau. Công nghệ giữ công thức, bảng, hình và bố cục phải qua đợt kiểm chứng, không suy ra từ việc lấy được chữ.
- Ưu tiên hình từ tài liệu khi phù hợp. Ảnh nguồn gồm ảnh nhúng và vùng cắt trang gốc; giữ tài liệu/trang, trục/nhãn/điều kiện và cho đối chiếu lại trang gốc. Không bịa số trang khi chưa xác định được.
- Mỗi hình dùng trong kịch bản nghiệm thu phải truy về tài liệu và trang nguồn. Với định dạng không có phân trang sẵn, đợt kỹ thuật phải xác định cách tạo/giữ vị trí đối chiếu; nếu chưa đạt thì chưa tuyên bố đạt tiêu chí.
- Công thức/dữ kiện phát hiện chưa rõ phải đánh dấu và cho đối chiếu/sửa trước khi đưa vào nội dung, đáp án hoặc hình tính toán. Dừng phần phụ thuộc, cho phần độc lập tiếp tục; AI không được tự đoán dữ kiện thiếu.
- Trích nguồn không tự chứng minh hình hay diễn giải đúng. Cần người tạo xem lại trước khi chia sẻ khi tính năng chia sẻ được triển khai.
- Sinh ảnh AI bị khóa ở mọi đường gọi bằng cơ chế cưỡng chế, không chỉ prompt. Không có lượt gọi sinh ảnh AI trong MVP. OpenMAIC có cơ chế slot/lock tham chiếu; không chép các khóa đó sang LessonAI như thể đã hỗ trợ.
- Khi mở ảnh AI ở đợt sau, áp dụng nhãn “Minh họa, cần đối chiếu nguồn” và kiểm tra dữ kiện thể hiện trong hình. Không dùng ảnh AI để che lỗi trích ảnh, không chèn hình giả/placeholder.

### Hai bước riêng cho hình tính bằng máy

1. Người học xem, sửa và xác nhận hàm số, miền xét, điều kiện mà hệ thống hiểu: “Đã xác nhận đề bài”.
2. Bộ tính kiểm tra đạo hàm, điểm tới hạn, khoảng biến thiên và dữ liệu liên quan trong phạm vi hỗ trợ. Hiển thị “Kết quả đã được máy kiểm chứng” chỉ cho đúng kết quả/phạm vi đã chứng minh.

Không gộp hai trạng thái khi thiếu một bước; không biến người học xác nhận đầu vào thành giáo viên duyệt. Kiểm tra JavaScript chạy được không chứng minh đúng toán. `verified` không lan sang văn xuôi, toàn ảnh hoặc toàn bài; giữ ADR 0008.

## 4. Lưu dữ liệu và tương thích

Tách theo mục đích:

| Dữ liệu | Yêu cầu đã chốt |
| --- | --- |
| Nội dung và lịch sử học | Lưu trên trình duyệt của một người học; lịch sử học tách khỏi nội dung. Giữ cơ chế chống ghi đè giữa tab và xử lý quota. |
| Tác vụ tạo bài | Server lưu trạng thái, checkpoint/kết quả từng bước và bộ đếm để tiếp quản/retry; không phụ thuộc việc trình duyệt còn mở. Công nghệ lưu/quyền truy cập chưa chọn. |
| Xác nhận và kiểm chứng | Gắn đúng nội dung/phiên bản/phạm vi. Không dùng nhãn giao diện thay bằng chứng hoặc chữ ký xác nhận. |

Giữ định danh và dấu vân tay đủ để không gán kết quả cũ sang câu/nội dung đã đổi. Giao diện lịch sử/chuyển phiên bản của bài đang học để sau; bản đầu vẫn không được trộn lịch sử với nội dung khác.

Dữ liệu v2/v3 phải mở xem, xuất lại hoặc chuyển thành bản sao mới. Bản gốc giữ nguyên; phần chưa chuyển được là Cần xem lại. Không tự nâng trạng thái xác nhận. Kiểm kê và chốt hợp đồng endpoint trước khi nghỉ hưu luồng sinh KHBD 5512; bảo toàn tệp giáo viên đã xuất.

## 5. Tác vụ tạo, phục hồi và ngân sách

- Mở lại giao diện phải đọc trạng thái đã lưu: hoàn tất, đang tạo, chưa tạo hoặc chưa rõ kết quả. Mất kết nối trình duyệt không tự dừng tác vụ server; nếu còn chạy chỉ theo dõi lại, không tạo yêu cầu trùng.
- Sau restart, hiển thị “Đang đối chiếu trạng thái”; server đọc checkpoint và có thể tự tiếp quản từ bước chưa lưu. Không tạo lại bài/bước đã hoàn tất. Thiết kế phải bảo đảm quyền xử lý để không có hai worker cùng thực hiện một bước.
- Lượt gọi đã gửi nhưng chưa lưu được kết quả vẫn tính vào giới hạn ở server. Đối chiếu trước khi tự thử lại; số lần tự thử lại có giới hạn đã công bố. Mỗi lần gửi mới được tính riêng; chi phí chưa rõ ghi chưa xác định.
- Tạm dừng vì lỗi thì hiện Retry. Khi chạm giới hạn, tạm dừng, báo rõ và chờ người dùng Retry; thao tác Retry không tự xóa bộ đếm hoặc cho vượt giới hạn hiện tại. Cách cấp thêm ngân sách hoặc bắt đầu lượt mới phải đặc tả rõ trước triển khai.
- Kiểm soát trước mỗi lần gọi, tính cả retry/fallback và phục hồi sau crash. Cam kết không vượt ngân sách chỉ được bật khi có bộ đếm/cưỡng chế bền phía server đã kiểm tra được; usage/tracing riêng lẻ chưa đáp ứng yêu cầu đó.
- Hiển thị số bài/cảnh/lượt dự kiến trước khi tạo; ghi provider/model, lượt gọi và token khi provider trả về. Chỉ hiển thị tiền khi có bảng giá cấu hình phù hợp. Hạn mức cụ thể và đơn vị ngân sách cần chốt sau đo thử.
- Lỗi giữ nguyên nội dung đã lưu và bản đang học, không chèn bài mẫu. Không tuyên bố hủy tác vụ đồng nghĩa provider chưa xử lý hoặc chưa tính phí.

## 6. Các đợt thực hiện

| Đợt | Công việc | Đầu ra/điều kiện chuyển tiếp |
| --- | --- | --- |
| 0 — Kiểm chứng kỹ thuật | Thử trích tài liệu Toán đại diện; thử lưu tác vụ/checkpoint/bộ đếm, restart và tiếp quản trong probe tách khỏi sản phẩm. | Báo cáo bằng chứng thật, giới hạn và đề xuất công nghệ/phụ thuộc/vận hành. Giải pháp mới chưa được chọn trước khi có kết quả; thư viện mới/dịch vụ ngoài chốt trước tích hợp. |
| 1 — Chốt đặc tả/hợp đồng | Mô hình Bài học/Khóa học/Cảnh/Lượt trả lời/Tác vụ; trạng thái chất lượng; luồng workspace/Learn; chiến lược định danh và owner phục hồi; di trú. | ADR thay thế quyết định 5512 liên quan trong ADR 0002, cập nhật glossary, danh mục API/schema/endpoint cũ và điều kiện chuyển đổi được chủ dự án duyệt trước thay hợp đồng. |
| 2 — Nền dữ liệu và tương thích | Lưu nội dung/tiến độ local; mở/xuất/chuyển bản sao v2/v3; định danh và liên hệ xác nhận; xử lý quota/nhiều tab. | Không mất bản gốc hoặc tự nâng trạng thái duyệt; lỗi lưu giữ nội dung và cho sao lưu. |
| 3 — Tạo bài có kiểm soát | Đề cương linh hoạt và duyệt gọn; tạo theo phần; tác vụ/checkpoint, đối chiếu/tiếp quản/retry, bộ đếm server; tích hợp kiểm chứng đáp án/hình đúng phạm vi. | Không tạo trùng phần đã xong; giới hạn có hiệu lực qua restart; câu chưa xác minh không bị tính điểm; không có sinh ảnh AI. |
| 4 — Learn và luyện tập | Dùng chung nội dung/renderer; toàn màn hình, quay lại đúng ngữ cảnh; câu hỏi/gợi ý/lời giải, lịch sử thử và hai nhóm kết quả. | Kịch bản tự tạo/học chạy xuyên suốt; không suy ra hành động xem từ trạng thái chấm. |
| 5 — Nguồn và chuỗi nhiều bài | Tích hợp bộ trích đã chọn, tài liệu/trang/ảnh cắt/đối chiếu công thức; tổ chức chuỗi bài, chọn phạm vi tạo và tiếp tục từng phần. | Cả ba kịch bản nghiệm thu đạt bằng chứng trên snapshot cụ thể; kiểm tra tương thích và bảo toàn dữ liệu cũ. |

Các đợt là phân chia triển khai, không phải các bản phát hành đã đủ nghiệm thu. Không phát hành MVP với kiểm tra chất lượng/ngân sách chỉ nằm trên giấy. Mỗi nhiệm vụ không quá 15 tệp nếu chưa có chấp thuận; không đổi branch hoặc đụng các sửa đổi có sẵn ngoài phạm vi.

## 7. Ba kịch bản nghiệm thu đã thống nhất

| Kịch bản | Kết quả quan sát bắt buộc | Bằng chứng cần có |
| --- | --- | --- |
| 1. Tự tạo và học | Xác nhận đề cương; học/làm câu hỏi; quay lại workspace rồi tiếp tục đúng vị trí. Chỉ câu đã xác minh vào đánh giá, câu khác vào luyện tập; không có câu đủ căn cứ hiện đúng thông báo, không 0%. | E2E cùng dữ liệu lịch sử thật của ca thử; kiểm tra chuyển workspace/Learn và đóng/mở lại; ca hỗn hợp/không có câu xác minh. |
| 2. Tạo từ tài liệu | Mỗi hình dùng trong bài truy về tài liệu/trang. Công thức trích chưa rõ được đánh dấu và đối chiếu trước khi dùng trong nội dung/đáp án. Không có lượt gọi sinh ảnh AI. | Tài liệu/ảnh/trang nguồn đối chiếu được; ca công thức nghi ngờ và hình vector; log/counter xác nhận zero image-generation calls ở mọi đường gọi. |
| 3. Gián đoạn | Sau disconnect/restart đọc trạng thái đã lưu; giữ nguyên bài hoàn tất, chỉ tiếp quản bước thiếu. Lượt đã gửi nhưng chưa lưu vẫn tính vào giới hạn server; chạm giới hạn tạm dừng/báo rõ/chờ Retry. | Ca ngắt trước/sau gọi provider, trước/sau lưu checkpoint; đối chiếu ID/kết quả/counter trước-sau restart và khi nhiều tab nối lại; không reset ngân sách bằng Retry. |

Chưa có kịch bản nào được chạy hoặc đánh dấu PASS trong lượt lập kế hoạch. Cần nghiệm thu nội dung Toán/sư phạm bằng người thật; không coi E2E hoặc phép kiểm máy là ký duyệt thay giáo viên.

## 8. Để các đợt sau

Hội thoại hỏi Trợ giảng theo phần học do thành viên khác tích hợp; bản đầu chuẩn bị ranh giới/ngữ cảnh chỉ đọc, không dùng luồng đề xuất sửa slide làm gia sư. Các mục khác để sau gồm lộ trình tự thích nghi, nhiều hồ sơ trên trình duyệt, tài khoản/chia sẻ/đồng bộ/triển khai từ xa, chuyển phiên bản bài đang học, PDF scan/OCR, ảnh AI, mô phỏng mới, mã tương tác AI tùy ý, AI teacher/giọng nói/PBL, chấm tự luận tự động và gói xuất tương tác mới.

Chưa cam kết thiết bị điện thoại hoặc chế độ offline hoàn chỉnh. Đặc tả kiểm thử phải chỉ rõ thiết bị/trình duyệt thực sự được nghiệm thu; không suy ra từ nhãn web application.

## 9. Các lựa chọn kỹ thuật cần bằng chứng trước khi chốt

- Bộ trích/render/cắt PDF; chất lượng công thức/bảng và neo trang của DOCX/PPTX; xử lý vị trí chưa rõ; tiêu chí ảnh phù hợp.
- Kho tác vụ/checkpoint/bộ đếm, quyền tiếp quản, lưu kết quả và hạch toán khi không rõ phản hồi provider; định danh truy cập sau owner session hết hạn/restart.
- Schema/API/phiên bản dữ liệu mới, danh mục endpoint nghỉ hưu và tương thích xuất v2/v3. Chưa chọn số schema_version hay tên endpoint mới.
- Nguồn câu nền tảng/câu tương đương, mức độ/khối lượng mặc định, lượt thử dùng để tóm tắt; ngân sách/cap cụ thể và cách cấp thêm lượt khi đã hết.
- Chỉ tiêu chất lượng/thời gian/chi phí sau đo đường cơ sở. Không tuyên bố tiết kiệm hoặc đặt số liệu không được đo.

Các mục này là đầu ra của đợt 0–1, không phải giả định đã được phê duyệt. Giữ các cổng trong AGENTS.md đối với hợp đồng, dependencies, CI, giới hạn worker/upload, tracking rules và thay đổi App state. Không sửa hoặc đóng M1–M5; các cổng người thật hiện hành tiếp tục là MISSING khi chưa có bằng chứng đúng người ký.

## 10. Trạng thái bằng chứng của bản kế hoạch

Tài liệu này tổng hợp các quyết định đã được trả lời, không phải báo cáo tính năng đã hoàn tất. Trong lượt tổng hợp chỉ cập nhật hồ sơ Q1–Q36 và tạo tệp này; không sửa kế hoạch gốc, mã, glossary, PROGRESS.md hay AGENTS.md; không commit.

Kiểm tra: `git diff --check` và kiểm tra các liên kết tương đối của hai tệp tài liệu. Chưa chạy lại test sản phẩm hoặc thực hiện probe đợt 0. Các kết quả backend/frontend từ lượt khảo sát trước được giữ trong hồ sơ thảo luận và không phải bằng chứng nghiệm thu MVP.
