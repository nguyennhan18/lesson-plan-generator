# Đặc tả MVP tự học Toán trên web local

## Problem Statement

Học sinh cần tự tạo và học nội dung Toán theo trình độ, nhận giải thích từ cơ bản đến nâng cao và tiếp tục đúng chỗ sau khi rời bài. Giáo viên vẫn cần chuẩn bị, chỉnh sửa và duyệt nội dung. Sản phẩm hiện thiên về soạn một tiết 45 phút theo bốn Hoạt động 5512 và trình chiếu; bình chọn của lớp chưa phải lịch sử học cá nhân, còn tạo bài phụ thuộc vào phản hồi của một yêu cầu HTTP.

Người học cũng chưa có cách phân biệt kết quả đủ căn cứ với đáp án AI chưa xác minh. Lỗi trích công thức, mất kết nối hoặc khởi động lại máy chủ có thể khiến phải làm lại hoặc gọi AI thêm mà chưa kiểm soát được số lượt.

## Solution

Mở rộng Bàn làm việc hiện có thành trải nghiệm tự học Toán: xác nhận Dàn ý linh hoạt, chọn phạm vi tạo, xem trước trong workspace, mở toàn màn hình mặc định ở Learn và quay lại mà giữ vị trí/ngữ cảnh. Dùng chung nội dung và renderer; không tạo một hệ Khóa học hoặc trình phát thứ hai.

Bản đầu dành cho một người học trên một trình duyệt, chạy web local. Nghiệm thu nội dung bằng đạo hàm và ứng dụng Toán 12; không cam kết chất lượng môn khác. Tài liệu nguồn, kiểm chứng đáp án, lịch sử học và tác vụ tạo có phục hồi thuộc điều kiện hoàn tất MVP.

## User Stories

1. Là học sinh, tôi muốn tạo Bài học từ chủ đề hoặc tài liệu, để học đúng nhu cầu của mình.
2. Là học sinh, tôi muốn khai báo mục tiêu, trình độ, kiến thức đã biết và ngôn ngữ, để nội dung có điểm bắt đầu phù hợp.
3. Là học sinh chưa biết bắt đầu ở đâu, tôi muốn được đề xuất kiểm tra nền tảng ngắn và sửa giả định, để chọn lộ trình phù hợp.
4. Là người tạo, tôi muốn xem, sửa và xác nhận Dàn ý trước khi tạo nội dung, để kiểm soát mục tiêu và phạm vi.
5. Là người tạo, tôi muốn tổ chức Bài học độc lập hoặc Khóa học có thứ tự và tiên quyết, để học ngắn hoặc học theo chuỗi.
6. Là người tạo, tôi muốn chọn tạo một bài, nhóm bài hoặc toàn khóa học và tạo lại riêng một cảnh, để không sinh lại phần không đổi.
7. Là người học, tôi muốn đi từ trực quan đến định nghĩa/công thức, ví dụ, luyện tập và vận dụng, để hiểu bài trước khi tăng độ khó.
8. Là người học, tôi muốn chủ động chuyển phần, xem gợi ý từng mức, đối chiếu lời giải và thử lại, để học theo nhịp của mình.
9. Là người học, tôi muốn trở lại Learn đúng phần/bước đang học sau khi vào workspace hoặc mở lại bài, để không mất ngữ cảnh.
10. Là người học, tôi muốn được lưu từng lượt trả lời và hành động mở gợi ý/lời giải thực tế, để nhìn lại quá trình học.
11. Là người học, tôi muốn có câu tương đương để kiểm tra lại, để phân biệt tự giải được với trả lời sau khi xem lời giải.
12. Là người học, tôi muốn chỉ được đánh giá bằng đáp án có căn cứ, để không bị chấm sai bởi đáp án AI.
13. Là người học, tôi muốn vẫn luyện câu có đáp án chưa xác minh mà không bị tính đúng/sai/0 điểm, để tiếp tục học khi chưa đủ bằng chứng.
14. Là người học, tôi muốn tách kết quả đánh giá khỏi số câu luyện chưa xác minh, để hiểu đúng kết quả của mình.
15. Là người học, tôi muốn biết bài do Trợ giảng AI tạo và đã được giáo viên duyệt hay chưa, để hiểu trạng thái nội dung.
16. Là người tạo, tôi muốn hình nguồn truy về tài liệu và trang gốc, để kiểm tra ý nghĩa và dữ kiện của hình.
17. Là người tạo, tôi muốn đối chiếu công thức trích chưa rõ trước khi dùng, để tránh truyền dữ kiện sai vào bài và đáp án.
18. Là người học, tôi muốn xác nhận hàm số, miền xét và điều kiện trước khi tính, để bảo đảm hệ thống hiểu đúng đề bài.
19. Là người học, tôi muốn xem riêng trạng thái xác nhận đề bài và kết quả máy kiểm chứng, để không nhầm hai loại căn cứ.
20. Là người tạo, tôi muốn tự nối lại theo dõi tác vụ sau mất kết nối, để không gửi thêm yêu cầu tạo trùng.
21. Là người tạo, tôi muốn máy chủ tiếp quản phần chưa lưu sau restart và giữ bài đã xong, để không phải làm lại cả khóa học.
22. Là người tạo, tôi muốn thấy giới hạn lượt gọi và lý do tạm dừng, để kiểm soát thử lại và ngân sách.
23. Là giáo viên, tôi muốn duyệt đúng nội dung hiện tại và thu hồi hiệu lực duyệt khi nội dung đổi, để xác nhận không bị dùng sai phiên bản.
24. Là người có dữ liệu v2/v3, tôi muốn mở xem, xuất lại hoặc chuyển thành bản sao mới mà giữ bản gốc, để bảo toàn công việc đã làm.

## Implementation Decisions

### 1. Mô hình nội dung và hợp đồng

- Tổ chức Khóa học → Bài học → Mục dàn ý → Cảnh. Bài học không bắt buộc có Khóa học cha; có mục tiêu, kiến thức đầu vào và thời lượng mong muốn có thể bỏ trống.
- Dàn ý bỏ ràng buộc bốn Hoạt động, 45 phút và số slide cố định. Cho phép thêm/xóa/sửa/sắp thứ tự; kiểm tra ID trùng, liên kết hỏng và vòng tiên quyết.
- Giữ ID ổn định và dấu vân tay đầu vào cho từng đơn vị. Chỉ áp dụng kết quả tạo khi còn khớp nội dung/phiên bản yêu cầu; sửa một Mục đánh dấu đúng phần phụ thuộc là Cần xem lại, không xóa nội dung sửa tay.
- Nội dung bản đầu gồm giải thích, định nghĩa/công thức có ký hiệu và điều kiện, ví dụ từng bước, câu hỏi có gợi ý/lời giải và các hình Toán hiện có trong phạm vi hỗ trợ.
- Tái dùng các ranh giới hiện có của bộ sinh Dàn ý, bộ dựng nội dung theo Mục, renderer, lưu dự án và Cổng toán. Cảnh độc lập và Tác vụ tạo bài cần hợp đồng riêng; chưa chốt tên endpoint hoặc phiên bản schema mới.
- Hợp đồng tác vụ phải hỗ trợ tạo phạm vi đã chọn, đọc trạng thái/kết quả và yêu cầu Retry trên cùng tác vụ. Chốt chi tiết request/response, quyền sở hữu và tương thích trước khi đổi API đã khóa; giữ envelope lỗi hiện hành.

### 2. Learn và dữ liệu học

- Luồng: xem trước trong workspace → Learn toàn màn hình → trở lại workspace. Nội dung ổn định trong lúc học; tương tác học không sửa bài gốc.
- Tiến trình mặc định theo cụm kiến thức: trực quan → định nghĩa/công thức → ví dụ có hướng dẫn → luyện cơ bản → vận dụng → nâng cao tùy chọn. Không khóa chuyển phần bằng ngưỡng điểm chưa được chốt.
- Lưu nội dung và lịch sử học cục bộ, tách theo mục đích. Gắn Lượt trả lời với đúng câu/nội dung đã học; giữ vị trí/phần/bước và khôi phục khi chuyển chế độ hoặc mở lại.
- Lịch sử gồm các lượt trả lời, trạng thái nộp, kết quả có căn cứ và sự kiện mở gợi ý/lời giải. Không suy ra đã xem từ đã chấm, đã render hoặc đã nộp; không suy ra hiểu bài từ thời gian mở trang.
- Trắc nghiệm bản đầu là A–D, đúng một đáp án; tự luận chỉ tự làm/đối chiếu. Gợi ý và lời giải lưu cùng bài; chuẩn bị câu tương đương để kiểm tra lại.
- Giữ chống ghi đè nhiều tab và xử lý quota. Lỗi lưu giữ nội dung đang mở, hiển thị chưa lưu và cho sao lưu; không âm thầm báo đã lưu.

### 3. Chất lượng, duyệt và đánh giá

- Tách nguồn tạo bởi Trợ giảng AI, giáo viên duyệt, trạng thái kiểm chứng máy và tiến độ học. Bài AI chưa được giáo viên duyệt vẫn học được với nhãn rõ ràng; không gọi cả bài là `verified`.
- Chỉ tính trắc nghiệm vào đánh giá khi đáp án được máy kiểm chứng trong Phạm vi công bố hoặc có giáo viên duyệt. Đúng schema hay so với answer key không chứng minh answer key đúng toán.
- Câu còn lại mang “Đáp án chưa xác minh”: lưu lựa chọn nhưng không gán đúng/sai/0 điểm, không đưa vào mẫu số hoặc điểm tổng. Hiển thị riêng Đánh giá và Luyện tập; không có câu đủ căn cứ thì “Chưa đủ dữ liệu đánh giá”, không hiện 0%.
- Kiểm tra đề, đáp án và giải thích theo vai trò; không chặn cả câu chỉ vì phương án nhiễu cố ý sai. Lỗi toán đã phát hiện phải sửa hoặc chặn phần lỗi; phần độc lập tiếp tục học được.
- Xác nhận chuyên môn gắn với dấu vân tay và phạm vi nội dung; sửa nội dung làm mất hiệu lực xác nhận cũ. Không tự tạo reviewer hoặc nâng trạng thái duyệt.
- Hình tính bằng máy có hai bước riêng: người học xác nhận hàm/miền/điều kiện; máy kiểm tra kết quả trong phạm vi hỗ trợ. Hiển thị “Đã xác nhận đề bài” và “Kết quả đã được máy kiểm chứng” độc lập. Không dùng xác nhận người học như giáo viên duyệt; không lan bằng chứng từ một mệnh đề sang toàn hình/lời giải.

### 4. Tài liệu và hình nguồn

- Nhận DOCX/PPTX và PDF có lớp văn bản. Giữ tài liệu, trang và ảnh gốc hoặc vùng cắt; hình cắt phải giữ đủ trục, nhãn và điều kiện để đối chiếu.
- Ưu tiên hình nguồn phù hợp. Mỗi hình nguồn dùng trong kịch bản nghiệm thu phải truy về tài liệu/trang; nguồn hoặc vị trí chưa rõ không được bịa. Với định dạng không có phân trang sẵn, cách xác định trang là đầu ra bắt buộc của đợt kiểm chứng.
- Công thức/dữ kiện phát hiện chưa rõ phải đối chiếu/sửa trước khi đưa vào nội dung hoặc đáp án. Chặn phần phụ thuộc, giữ phần độc lập; không để AI tự điền dữ kiện thiếu.
- Tắt năng lực sinh ảnh AI ở mọi đường gọi bằng cơ chế cưỡng chế, không chỉ prompt. Không có lượt sinh ảnh AI trong MVP; không dùng ảnh AI hoặc placeholder để che lỗi trích/render.
- Ảnh nguồn không tự được coi là đúng toán. Chính sách ảnh AI về sau là nhãn minh họa và đối chiếu dữ kiện; không triển khai sinh ảnh ở đặc tả này.

### 5. Tác vụ tạo và phục hồi

- Tách thực thi tác vụ khỏi thời gian sống kết nối trình duyệt. Server giữ trạng thái, checkpoint/kết quả từng bước và thông tin lượt gọi; tiến độ học vẫn ở trình duyệt.
- Giao diện đọc các phần hoàn tất/đang tạo/chưa tạo/chưa rõ kết quả. Mất kết nối rồi mở lại thì nối lại theo dõi, không gửi thêm yêu cầu tạo nếu tác vụ đang chạy.
- Sau restart hiển thị “Đang đối chiếu trạng thái”; đọc checkpoint và tự tiếp quản từ bước chưa lưu. Bảo đảm chỉ một worker sở hữu quyền xử lý một bước, không tạo lại phần hoàn tất hoặc áp dụng kết quả cũ vào đầu vào mới.
- Lượt đã gửi nhưng chưa lưu kết quả vẫn được ghi vào bộ đếm phía server. Sau đối chiếu, có thể tự thử lại bước chưa lưu trong số lần đã công bố; không cam kết chỉ có một lần gọi provider cho mỗi kết quả được lưu.
- Lỗi không phục hồi được hoặc chạm giới hạn thì tạm dừng, báo rõ và chờ Retry. Trước Retry đọc lại trạng thái; không reset bộ đếm, không chạy lại phần đã xong và không vượt hạn mức hiện tại.

### 6. Lượt gọi và ngân sách

- Hiển thị phạm vi bài/cảnh và lượt gọi dự kiến trước khi tạo. Kiểm tra hạn mức phía server trước mọi lần gửi, tính cả retry/fallback và phục hồi sau crash.
- Bộ đếm phải lưu bền và chống vượt hạn mức khi nhiều yêu cầu cùng đến. Chỉ bật cam kết không vượt ngân sách sau khi cơ chế cưỡng chế đã được kiểm chứng; tracing không thay thế bộ đếm này.
- Ghi provider/model, lần gọi, trạng thái, token khi có; tiền chỉ tính khi có bảng giá cấu hình phù hợp. Chi phí chưa biết ghi “chưa xác định”; không hứa hủy đồng nghĩa chưa phát sinh phí.
- Chưa chốt con số cap, cách cấp thêm lượt hoặc đơn vị ngân sách tiền. Retry khi hết lượt không tự cho phép gọi mới; hành vi cấp thêm ngân sách cần được đặc tả trước tích hợp.

### 7. Tương thích và thứ tự thực hiện

- Mở xem/xuất lại/chuyển bản sao v2/v3, giữ bản gốc và dữ liệu sửa tay. Phần chưa chuyển được là Cần xem lại; lỗi chuyển không sửa bản gốc, không tự nâng xác nhận.
- Nội dung mới theo Bài học linh hoạt. Kiểm kê và chốt hợp đồng trước nghỉ hưu luồng sinh KHBD 5512; không khôi phục endpoint đã retired hoặc xóa tệp giáo viên đã xuất.
- Thực hiện đợt kiểm chứng kỹ thuật trước: chất lượng trích công thức/bảng/hình/vị trí nguồn; lưu checkpoint/bộ đếm, restart và tiếp quản. Đầu ra gồm bằng chứng, đề xuất giải pháp/phụ thuộc/vận hành/giới hạn.
- Chưa chọn thư viện trích tài liệu, kho tác vụ, cơ chế owner phục hồi hoặc schema/API mới. Lựa chọn phải dựa trên đợt kiểm chứng; thư viện/dịch vụ mới và thay đổi hợp đồng cần chốt trước tích hợp.
- Sau kiểm chứng: chốt ADR/thuật ngữ/hợp đồng → dữ liệu và tương thích → tạo có kiểm chứng/checkpoint/ngân sách → Learn/lịch sử → nguồn và chuỗi nhiều bài. Chỉ nghiệm thu MVP khi đủ cả ba kịch bản; chất lượng và ngân sách không để sang đợt sau MVP.

## Testing Decisions

**Trục nghiệm thu chính:** Playwright qua web local và backend thật, kế thừa các ca Bàn làm việc hiện có. Đây là ranh giới kiểm thử xuyên suốt đã được chủ dự án xác nhận ở Q34; không thêm một bộ harness cho từng thành phần. Kiểm tra hành vi nhìn thấy, dữ liệu bền và số lời gọi, không ràng test vào tên hàm hoặc cấu trúc nội bộ.

| Kịch bản | Điều kiện đạt quan sát được |
| --- | --- |
| Tự tạo và học | Xác nhận Dàn ý, tạo/học/làm câu hỏi; quay lại workspace rồi mở tiếp đúng phần/bước và khôi phục sau đóng/mở. Chỉ câu đủ căn cứ vào đánh giá; câu khác vào luyện tập; không đủ dữ liệu không hiện 0%. |
| Tạo từ tài liệu | Hình truy về tài liệu/trang, gồm ca hình vector cần vùng cắt. Công thức nghi ngờ được đối chiếu trước khi xuất hiện trong nội dung/đáp án. Log/bộ đếm ghi nhận zero lượt sinh ảnh AI ở mọi đường gọi. |
| Gián đoạn | Ngắt kết nối/restart tại các điểm trước/sau gửi provider và lưu checkpoint. Giữ nguyên bài hoàn tất, chỉ tiếp quản bước thiếu, không chạy trùng; lượt đã gửi vẫn tính hạn mức. Chạm cap tạm dừng/báo rõ/chờ Retry; Retry không reset counter. |

Các kiểm tra hẹp chỉ bổ sung khi E2E không đủ chứng minh tính đúng:

- **Service/API tạo và Cổng toán:** ca mệnh đề đúng/sai/ngoài phạm vi, đáp án AI sai nhưng schema hợp lệ, phương án nhiễu, sai phiên bản, thu hồi xác nhận. Kế thừa test hợp đồng Dàn ý/slide và phép kiểm toán hiện có.
- **Kho tác vụ/bộ đếm qua ranh giới service:** phát lỗi có chủ đích quanh checkpoint/gửi provider; nhiều tab/yêu cầu cùng nối lại; crash không mất bộ đếm hoặc cho hai worker tiếp quản. Dùng provider giả xác định để đo lời gọi thực sự, không gọi LLM thật trong regression suite.
- **Lưu trữ/di trú:** dùng test dữ liệu v3 hiện có làm tiền lệ; bổ sung v2/v3 sửa tay, ảnh/token cũ, dữ liệu hỏng, quota và xung đột nhiều tab. Đối chiếu bản gốc trước/sau; kiểm tra lượt trả lời và sự kiện xem không bị trộn/mất.
- **Trích tài liệu:** bộ mẫu Toán có kỳ vọng đối chiếu được cho chữ/công thức/bảng/hình/trang và ca thiếu dữ kiện. Kết quả trích hoặc nguồn có sẵn không tự chứng minh nội dung đúng.
- **Rà soát thật:** giáo viên đánh giá Toán/sư phạm, đối chiếu hình và công thức nguồn; ghi đúng snapshot, thiết bị/trình duyệt và dữ liệu đã thử. Test xanh không ký thay người thật.

Không đặt ngưỡng chất lượng, thời gian hoặc chi phí chưa đo. Mỗi bằng chứng phải gắn phiên bản mã, đầu vào và kết quả thực tế; không sửa/loosen test hiện có để hợp thức hóa thay đổi hành vi.

## Out of Scope

- Môn khác, hỗ trợ toàn bộ Toán học ngay, hoặc thêm loại hình 3D/Oxyz ngoài phạm vi hiện có.
- Hội thoại Trợ giảng trong Learn: thành viên khác tích hợp sau; chỉ chuẩn bị ranh giới/ngữ cảnh phù hợp, không dùng quyền sửa bài cho hỏi đáp.
- Lộ trình tự thích nghi, ngưỡng thành thạo, chấm tự luận/biểu thức tự do bằng AI, AI teacher, giọng nói và PBL.
- Sinh ảnh AI, mô phỏng mới, thực thi HTML/JavaScript tùy ý do AI tạo, PDF scan/OCR.
- Nhiều hồ sơ trên một trình duyệt, tài khoản, chia sẻ/giao bài/đồng bộ, triển khai qua URL từ xa, cam kết hỗ trợ điện thoại hoặc offline đầy đủ.
- Giao diện lịch sử/chuyển phiên bản bài đang học và gói xuất tương tác mới. Vẫn phải giữ nội dung đúng danh tính và khả năng đọc/xuất dữ liệu cũ.
- Tự duyệt nguồn RAG, tự ghi reviewer/sign-off, đóng M1–M5 hoặc các cổng nghiệm thu con người.

## Further Notes

- Căn cứ là 36 quyết định trong hội thoại ngày 02–03/12/2026 và khảo sát LessonAI ở HEAD `56eb91f`, khác baseline handbook `5bec533`. Workspace có thay đổi chưa commit; không coi kết quả khảo sát là bằng chứng riêng cho commit HEAD.
- Mã hiện có tái dùng được renderer, Cổng toán, sinh theo Mục và lưu dự án. Chưa có tác vụ tạo lưu bền, lịch sử học cá nhân hoặc luồng tự chọn hình nguồn hoàn chỉnh; các phần này là yêu cầu xây mới/mở rộng.
- Giữ ADR 0001 về bảo toàn Bản soạn khi lỗi và ADR 0008 về phạm vi `verified`. Trước triển khai, ghi quyết định thay thế phần 5512 của ADR 0002 và xem lại giả định giáo viên soát nội dung làm giàu chưa kiểm chứng của ADR 0014.
- OpenMAIC ở `e583e163` là tham chiếu cách khóa capability ảnh, liên kết ảnh nguồn và lưu lượt quiz; không sao chép giả định kiểm chứng từ việc so answer key, LLM chấm hoặc JavaScript chạy được. Trạng thái `reviewed` của quiz không chứng minh đã xem lời giải.
- Đây là đặc tả tổng thể; nhãn ready-for-agent cho phép bắt đầu từ đợt kiểm chứng đã chốt, không bỏ qua các cổng đổi schema/API, dependencies, owner storage, CI, worker/upload hoặc App state. Tách nhiệm vụ theo chủ đề và giới hạn tệp của repo trước triển khai sản phẩm.
- Đặc tả này chưa được triển khai hoặc chạy nghiệm thu. Các báo cáo test cũ không phải bằng chứng PASS cho MVP này.
