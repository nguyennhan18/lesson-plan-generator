# LessonAI-5512

Xưởng soạn bài cho giáo viên Toán 12 THPT (GDPT 2018, Công văn 5512): AI tạo bản nháp, giáo viên duyệt, chỉnh sửa, trình chiếu và xuất bản.

## Sản phẩm

**Bài giảng**:
Gói trọn một tiết dạy, gồm một Dàn ý cùng Kế hoạch bài dạy và Bộ slide dựng từ Dàn ý đó.
_Avoid_: gói kép, dual package (khi nói về khái niệm, không phải định dạng tệp)

**Kế hoạch bài dạy**:
Văn bản tổ chức tiết dạy theo cấu trúc Công văn 5512: mục tiêu, thiết bị, và tiến trình bốn hoạt động.
_Avoid_: giáo án, lesson plan, bài giảng

**Bộ slide**:
Chuỗi Slide dùng để Trình chiếu trên lớp, được dựng từ Dàn ý của cùng Bài giảng.
_Avoid_: slide deck, bài giảng, bài thuyết trình

**Bản soạn**:
Phiên bản Bài giảng mà giáo viên đang làm việc; mọi lỗi của AI hay của hệ thống đều không được làm mất hoặc thay thế nó.
_Avoid_: bản nháp đang mở, active draft

**Phiên bản**:
Một bản lưu cố định của Bản soạn; mỗi lần tạo lại bằng AI sinh ra một Phiên bản mới, các Phiên bản cũ vẫn mở lại được.
_Avoid_: snapshot, bản sao lưu

**Chuẩn tối thiểu**:
Bộ điều kiện nội dung mà Kế hoạch bài dạy phải đạt thì mới được xuất ra DOCX hoặc PPTX.
_Avoid_: hợp lệ 5512, validation (khi nói về nội dung sư phạm)

**Xác nhận chuyên môn**:
Lời xác nhận của giáo viên rằng đã đối chiếu đề, điều kiện, lời giải, nguồn và tiến trình của đúng một phiên bản Bộ slide hoặc Kế hoạch bài dạy. Khác với việc xác nhận dữ kiện của một Yêu cầu trực quan.
_Avoid_: duyệt bài, approve, "xác nhận" (khi không rõ là loại nào)

**Bản nháp**:
Bộ slide hoặc Kế hoạch bài dạy chưa có Xác nhận chuyên môn cho phiên bản hiện tại.
_Avoid_: draft (khi thật ra đang nói về Bản soạn)

**Cần xem lại**:
Trạng thái của một phần nội dung được dựng từ dữ liệu đã đổi: slide của một Mục dàn ý đã sửa, Kế hoạch bài dạy lệch Dàn ý, hoặc nội dung dựa trên một Mệnh đề toán đã đổi.
_Avoid_: stale, đã đổi, lỗi thời

## Dàn ý và slide

**Dàn ý**:
Danh sách có thứ tự các Mục dàn ý mà giáo viên duyệt trước khi hệ thống dựng Bộ slide hay Kế hoạch bài dạy.
_Avoid_: outline, đề cương, khung bài

**Mục dàn ý**:
Một ý trọn vẹn của Dàn ý, thuộc đúng một Hoạt động và có một Loại mục, mang số slide và số phút dự kiến, có thể kèm Yêu cầu trực quan. Mọi Slide đều thuộc đúng một Mục dàn ý.
_Avoid_: slide dàn ý, outline item, ý chính

**Loại mục**:
Loại nội dung của một Mục dàn ý: Mở đầu, Tình huống khởi động, Kiến thức trọng tâm, Ví dụ, Bài luyện tập, Câu hỏi trắc nghiệm hoặc Tổng kết.
_Avoid_: visual type, loại slide, kiểu slide

**Slide**:
Một khung trình chiếu tỉ lệ 16:9 chứa các phần tử (chữ, công thức, bảng, ảnh, Hình tương tác, Bảng biến thiên) đặt ở vị trí cụ thể.
_Avoid_: trang, page

**Bố cục mẫu**:
Cách xếp sẵn vị trí ban đầu của các phần tử trên một Slide, ứng với Loại mục của nó; AI chọn Bố cục mẫu chứ không tự đặt tọa độ.
_Avoid_: layout, template

**Trình chiếu**:
Chế độ chiếu Bộ slide toàn màn hình ngay trong hệ thống, nơi giáo viên dạy và thao tác Hình tương tác.
_Avoid_: present mode, chế độ thuyết trình

## Yêu cầu trực quan

**Yêu cầu trực quan**:
Yêu cầu có một đồ thị hàm số, một hình không gian hoặc một Bảng biến thiên cho một Mục dàn ý, kèm dữ kiện cụ thể (biểu thức, khoảng vẽ, loại hình, tọa độ, số đo). Chỉ có hiệu lực khi giáo viên đã xác nhận dữ kiện; AI chỉ được đề xuất.
_Avoid_: hình minh họa, visual, trực quan hóa, ý đồ toán

**Hình tương tác**:
Đồ thị hàm số hoặc hình không gian trên Slide mà giáo viên thao tác trực tiếp khi Trình chiếu; chỉ tồn tại nhờ một Yêu cầu trực quan đã xác nhận.
_Avoid_: hình minh họa, mô hình 3D (khi nói chung chung)

**Hình Oxyz**:
Hình không gian gồm các điểm, vectơ, đường thẳng, mặt phẳng và mặt cầu đặt trong hệ trục tọa độ Oxyz, dựng từ tọa độ hoặc phương trình đã xác nhận.
_Avoid_: cảnh 3D, scene

**Bảng biến thiên**:
Bảng ghi dấu của đạo hàm và chiều biến thiên của một hàm số (kể cả bảng xét dấu), do hệ thống tính từ biểu thức trong một Yêu cầu trực quan đã xác nhận.
_Avoid_: BBT, bảng (khi nói chung chung)

## Kiểm chứng toán

**Mệnh đề toán**:
Một khẳng định toán đơn lẻ, như một điểm cực trị, một dòng của Bảng biến thiên hay một bước giải, mang trạng thái kiểm chứng riêng.
_Avoid_: lời giải (là văn xuôi, gồm nhiều mệnh đề)

**`math_spec`**:
Tập Mệnh đề toán của một Bài giảng được gửi cho Cổng toán: công thức hàm, miền xác định, điều kiện loại trừ và các bước giải được dùng.

**Cổng toán**:
Phép kiểm bắt buộc mà một Mệnh đề toán phải qua trước khi được hiển thị như kết quả chính xác.

**`verified`**:
Mệnh đề đã được máy chứng minh, đúng trong Phạm vi công bố của phép kiểm. Không lan sang lời giải văn xuôi, slide hay cả khối nội dung.

**`unverified`**:
Mệnh đề chưa được máy chứng minh; không được hiển thị như kết quả chính xác.

**`failed`**:
Mệnh đề mà phép kiểm đã chỉ ra là sai.

**`teacher_approved`**:
Mệnh đề `unverified` được giáo viên duyệt, kèm người duyệt, thời điểm và hash nội dung; không thay thế kiểm chứng máy với nhãn toán do hệ thống tính.

**Phạm vi công bố**:
Giới hạn mà một phép kiểm tuyên bố đã chứng minh được (loại biểu thức, miền biến, phiên bản phép kiểm); `verified` chỉ có nghĩa trong phạm vi này.

## Cấu trúc Kế hoạch bài dạy

**Hoạt động**:
Một trong bốn chặng của tiến trình dạy học (Khởi động, Hình thành kiến thức, Luyện tập, Vận dụng), gồm Mục tiêu, Nội dung, Sản phẩm và Tổ chức thực hiện.
_Avoid_: activity, bước (bước là một phần của Tổ chức thực hiện)

**Tổ chức thực hiện**:
Bốn bước của một Hoạt động: chuyển giao nhiệm vụ, thực hiện nhiệm vụ, báo cáo thảo luận, kết luận nhận định.
_Avoid_: execution, các bước

**Kiến thức trọng tâm**:
Định nghĩa, định lý hoặc công thức mà học sinh phải nắm sau Hoạt động Hình thành kiến thức.
_Avoid_: nội dung chính, lý thuyết

**Ví dụ**:
Bài toán mẫu do giáo viên trình bày, có đề bài, lời giải từng bước và đáp án.
_Avoid_: bài mẫu, ví dụ minh họa (khi không có lời giải)

**Bài luyện tập**:
Bài toán học sinh tự giải, có đề bài, đáp án và Mức độ.
_Avoid_: bài tập (khi không rõ là Ví dụ hay Bài luyện tập), câu hỏi

**Câu hỏi trắc nghiệm**:
Câu hỏi có bốn phương án A, B, C, D với đúng một phương án đúng; mỗi phương án sai kèm lời giải thích vì sao sai.
_Avoid_: quiz, live poll, câu hỏi (khi không nói rõ là trắc nghiệm)

**Mức độ**:
Mức yêu cầu nhận thức của một Bài luyện tập: nhận biết, thông hiểu, hoặc vận dụng.
_Avoid_: độ khó, level

**Phiếu học tập**:
Tờ nhiệm vụ phát cho học sinh trong một Hoạt động; không bắt buộc.
_Avoid_: worksheet, phiếu bài tập

## Nguồn tri thức

**Nguồn đã duyệt**:
Đơn vị nội dung SGK mà một người duyệt thật đã chấp thuận; chỉ nguồn này mới được đưa vào ngữ cảnh cho AI.
_Avoid_: corpus, dữ liệu RAG

## Tự học

Các thuật ngữ dưới đây ghi nhận hướng tự học đã thống nhất ngày 02/12/2026 và tên mà giao diện, API tự học (`/api/v1/self-study/*`) đang dùng. Các định nghĩa Bài giảng, Mục dàn ý và Hoạt động ở trên vẫn mô tả sản phẩm soạn dạy hiện hành; việc thay thế chúng đang được thảo luận trong [hồ sơ thiết kế tự học](project-management/phases/discussion_flexible_course_generation_2026-12-02.md).

**Bài học**:
Đơn vị nội dung tự học có mục tiêu và kiến thức đầu vào. Mỗi Bài học có định danh riêng và có thể học độc lập hoặc trong một **Khóa học**.
_Avoid_: tiết dạy, Bài giảng 5512

**Khóa học**:
Tập hợp có thứ tự các **Bài học** phục vụ một mục tiêu học tập chung và mô tả quan hệ tiên quyết giữa các bài.
_Avoid_: Bộ slide, thư mục học liệu

**Dàn ý tự học**:
Danh sách có thứ tự các **Mục dàn ý tự học** của một **Bài học**, được duyệt trước khi dựng **Cảnh**.
_Avoid_: tiến trình bốn Hoạt động

**Mục dàn ý tự học**:
Một ý trọn vẹn trong **Dàn ý tự học**, có thể được triển khai thành nhiều **Cảnh**.
_Avoid_: Hoạt động 5512, Slide

**Cảnh**:
Một đơn vị nội dung mà người học xem hoặc tương tác trong **Bài học**, chẳng hạn phần giải thích, ví dụ có hướng dẫn hoặc câu hỏi luyện tập.
_Avoid_: Slide (khi nói về nội dung tự học)

**Tác vụ tạo bài**:
Công việc tạo nội dung cho một phạm vi đã chọn, có thể gồm một hoặc nhiều **Bài học**. Các phần đã hoàn tất được giữ lại khi tiếp tục công việc.
_Avoid_: lượt gọi AI, lượt học

**Lượt trả lời**:
Một lần người học nộp câu trả lời cho đúng phiên bản nội dung của một câu hỏi trong **Bài học**.
_Avoid_: lượt mở câu hỏi, phiếu bình chọn của lớp

**Ảnh trích nguồn**:
Ảnh nhúng hoặc vùng cắt lấy từ một tài liệu nguồn, kèm tham chiếu để người học đối chiếu với tài liệu gốc.
_Avoid_: ảnh đã kiểm chứng, ảnh minh họa AI

**Trợ giảng AI**:
Vai trò AI tạo hoặc giải thích nội dung học; nguồn tạo bởi Trợ giảng AI vẫn được ghi nhận khi nội dung có **Xác nhận chuyên môn** của giáo viên.
_Avoid_: Giáo viên AI (trong định hướng hiện tại), giáo viên đã duyệt

**Tiến độ học**:
Thông tin về các phần của **Bài học** người học đã đi qua và các hoạt động đã thực hiện; khác với kết luận người học đã nắm vững kiến thức.
_Avoid_: tiến độ soạn bài, độ thành thạo

**Gợi ý**:
Hướng dẫn từng mức giúp người học tự tìm bước tiếp theo trước khi xem **Lời giải** đầy đủ.
_Avoid_: đáp án, lời giải đầy đủ

**Lời giải**:
Các bước giải thích cách đi từ đề bài và điều kiện đến đáp án; việc đã xem Lời giải không chứng minh người học tự giải được bài.
_Avoid_: đáp án (khi chỉ có kết quả cuối cùng), bằng chứng đã thành thạo

**Chế độ học (Learn)**:
Chế độ toàn màn hình để học **Bài học** đang mở từ Bàn làm việc; người học quay lại Bàn làm việc rồi tiếp tục học với **Tiến độ học** và ngữ cảnh đã giữ.
_Avoid_: khóa học thứ hai, bản sao bài học

**Ảnh minh họa AI**:
Ảnh do AI tạo để minh họa nội dung; ảnh có số liệu, nhãn hoặc sơ đồ kiến thức mang trạng thái “Minh họa, cần đối chiếu nguồn” cho đến khi có người xác nhận.
_Avoid_: Hình tương tác, hình toán đã kiểm chứng

**Xác nhận đề bài**:
Việc người học xem, sửa và xác nhận hàm số, miền xét và các điều kiện mà hệ thống đã hiểu trước khi tính toán; không thay thế **Xác nhận chuyên môn** hoặc trạng thái **`verified`** của kết quả.
_Avoid_: đã xác nhận (khi không rõ xác nhận đầu vào hay kết quả), máy đã kiểm chứng

**Đáp án chưa xác minh**:
Đáp án chưa đủ căn cứ máy kiểm chứng trong phạm vi hỗ trợ hoặc giáo viên duyệt; người học vẫn có thể luyện và lưu **Lượt trả lời**, nhưng kết quả không được tính là đúng, sai hoặc không điểm trong đánh giá.
_Avoid_: đáp án sai, 0 điểm, kết quả đã kiểm chứng

**Đã xem lời giải**:
Dấu ghi nhận người học đã mở phần **Lời giải** khi hệ thống thực sự ghi nhận được hành động đó; không suy ra từ việc đã nộp bài, đã chấm hoặc lời giải có sẵn trên trang, và không chứng minh người học đã hiểu.
_Avoid_: đã chấm, đã nắm bài, đã tự giải đúng
