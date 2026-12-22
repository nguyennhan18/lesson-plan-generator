# Thảo luận thiết kế tự học Toán — tổng hợp Q1–Q36 và đối chiếu mã

Ngày: 02/12/2026. Trạng thái: hoàn tất vòng thảo luận phạm vi sản phẩm Q1–Q36; các lựa chọn kỹ thuật chuyển sang đợt kiểm chứng đã thống nhất, chưa triển khai sản phẩm.

Cập nhật quyết định đến Q36: 03/12/2026. Bản tổng hợp để triển khai đặc tả: [Kế hoạch MVP tự học Toán](plan_self_study_mvp_2026-12-03.md).

Tài liệu gốc: [Kế hoạch bài học và khóa học linh hoạt](plan_flexible_course_generation_2026-12-02.md). Hồ sơ này bổ sung các quyết định mới, không tự động biến mọi đề xuất trong kế hoạch gốc thành quyết định được duyệt.

## 1. Snapshot và phạm vi khảo sát

- `git rev-parse --short HEAD`: `56eb91f`; khác baseline handbook `5bec533`. Diff giữa hai mốc có 176 tệp, gồm thay đổi phân tầng, gateway, làm giàu nội dung và giao diện Bàn làm việc. Không dùng baseline cũ để suy luận hành vi hiện tại.
- Trước lượt khảo sát, working tree đã có thay đổi ở `AGENTS.md`, `llm/gateway.py`, `tests/test_content_deepen.py`, `PROGRESS.md`, cùng các đường dẫn untracked. Đã đọc mã trong working tree; không sửa hoặc hoàn nguyên các thay đổi đó.
- Đọc backend schema/Dàn ý/dựng slide/làm giàu/chất lượng/hình Toán, frontend App/Bàn làm việc/renderer/trình chiếu/lưu trữ/Trợ giảng và các test liên quan. Không gọi LLM trực tiếp.
- Phần việc trong lượt này: ghi tổng hợp thảo luận và bổ sung thuật ngữ đã chốt. Chưa sửa hành vi, API, schema, phụ thuộc, CI, dữ liệu người dùng hoặc hồ sơ nghiệm thu.

## 2. Các quyết định đã thống nhất qua Q1–Q36

| Câu | Kết luận và giới hạn |
| --- | --- |
| Q1 — Người dùng | Phục vụ cả giáo viên và học sinh. Sau Q14, chủ dự án nhấn mạnh trọng tâm hiện tại là tự học; không còn coi tự học chỉ là đầu ra phụ của công cụ soạn dạy. |
| Q2 — Linh hoạt | Không ép 45 phút, bốn Hoạt động 5512, số Mục hoặc số cảnh cố định. Có mục tiêu, kiến thức tiên quyết, thứ tự phù hợp; Bài học có thể độc lập hoặc thuộc Khóa học. Lộ trình tự thích nghi theo kết quả là thiết kế riêng. Phạm vi nội dung là Toán học, không cam kết chất lượng môn khác. |
| Q3 — Phạm vi tạo | Chọn C: người dùng chọn một bài, nhóm bài hoặc toàn khóa học. Đề xuất mặc định tạo bài đầu để đánh giá trước. Lưu kết quả từng phần, cho phép dừng; tạo lại riêng cảnh là năng lực khác với phạm vi tạo ban đầu. |
| Q4 — Đường vào | Học sinh tự yêu cầu tạo bài hoặc học bài giáo viên chuẩn bị. Kết quả học không sửa nội dung gốc của giáo viên. Cách chuyển bài giữa người dùng còn mở ở Q7. |
| Q5 — Tiến trình | Theo cụm kiến thức: giải thích trực quan → định nghĩa và công thức → ví dụ có hướng dẫn → luyện cơ bản → vận dụng → nâng cao tùy chọn. Chủ dự án yêu cầu riêng phần định nghĩa và công thức. Học sinh chủ động chuyển phần; có kiểm tra ngắn, gợi ý từng mức, quay về đoạn liên quan, xem lời giải và thử lại. Không bắt vượt điểm mới được đi tiếp. |
| Q6 — Nguồn tạo và duyệt | Bài AI được lưu và có thể học khi chưa có giáo viên duyệt; ghi rõ “Trợ giảng AI tạo · Chưa được giáo viên duyệt”. Khi có duyệt thật, giữ nguồn AI và thêm “Giáo viên đã duyệt”. Sửa nội dung làm mất hiệu lực xác nhận cho bản sửa. Không gọi cả bài là verified; quy tắc xử lý hình chưa xác nhận vẫn cần chốt. |
| Q7 — Chia sẻ và đồng bộ | Chưa chốt. Chủ dự án muốn thảo luận thêm, có thể để cập nhật sau. Chưa duyệt gói chuyển bài, tài khoản, giao bài trực tuyến, kho server hay đồng bộ nhiều thiết bị. |
| Q8 — Đầu vào | Hỏi mục tiêu, lớp/trình độ, kiến thức đã biết. Nếu chưa biết bắt đầu ở đâu, đề xuất kiểm tra nền tảng ngắn; không bắt mọi người học kiểm tra. Người học sửa được đề xuất điểm bắt đầu. |
| Q9 — Hỏi Trợ giảng | Nội dung đã tạo giữ ổn định trong khi học. Ô hỏi theo phần đang học là tích hợp sau do thành viên khác trong nhóm phụ trách. Chuẩn bị ranh giới/ngữ cảnh bàn giao; không triển khai hội thoại trong phần việc hiện tại. |
| Q10 — Đánh giá | Đánh giá qua quá trình, không kết luận đã nắm bài chỉ vì một lần trả lời đúng. Phân biệt tiến độ, hoàn thành hoạt động và bằng chứng nắm kiến thức. Chưa chốt điểm số, ngưỡng hoặc thuật toán thành thạo. |
| Q11 — Nghiệm thu | Toán THPT, bắt đầu bằng nhóm đạo hàm và ứng dụng Toán 12. Đây là phạm vi kiểm chứng chất lượng ban đầu, không phải cam kết hỗ trợ toàn bộ Toán học ngay. |
| Q12 — Duyệt đề cương | Cả học sinh và giáo viên xác nhận trước khi tạo nội dung. Học sinh xem mục tiêu, kiến thức cần biết trước, phần học và mức độ bằng giao diện gọn; giáo viên có chỉnh chi tiết. |
| Q13 — Lịch sử học | Lưu từng lượt trả lời, việc mở gợi ý/lời giải và kết quả sau đó. Không đồng nhất đúng ngay với đúng sau khi xem lời giải; hướng tới kiểm tra lại bằng câu tương đương. Không dùng thời gian mở trang làm bằng chứng hiểu bài, chưa quy thành điểm thành thạo. |
| Q14 — Phiên bản và kết quả | Đồng ý nguyên tắc kết quả gắn với nội dung đã học, không tự chuyển kết quả sang câu mới. Chủ dự án hoãn tính năng chuyển phiên bản khi giáo viên sửa bài sang cập nhật sau vì ưu tiên tự học. Chưa duyệt giao diện lịch sử/chuyển phiên bản cho bản đầu; vẫn cần định danh nội dung để tránh gán nhầm kết quả. |
| Q15 — Nội dung bản đầu | Giải thích, định nghĩa/công thức, ví dụ từng bước, câu hỏi có gợi ý/phản hồi và hình Toán tương tác đã có. Hoãn mô phỏng loại mới và ảnh minh họa AI. |
| Q16 — Workspace và Learn | Người dùng đề xuất xem trước Khóa học trong workspace → vào trang học toàn màn hình → quay lại workspace để trò chuyện hoặc chỉnh sửa. Chế độ học mở mặc định ở Learn; giữ tiến độ và ngữ cảnh khi chuyển qua lại. Dùng chung nội dung/hệ thống, chưa tạo hệ Khóa học hoặc trình phát thứ hai. Chỉ xem xét tách luồng sâu hơn khi có khác biệt trải nghiệm thực sự. Hội thoại vẫn là tích hợp sau theo Q9; Q16 chưa cấp quyền split App state hay quyết định công nghệ mới. |
| Q17 — Bài tập bản đầu | Đồng ý chấm tự động trắc nghiệm A–D; tự luận tự làm rồi đối chiếu lời giải, không tự tính là được máy chấm đúng. Gợi ý/lời giải lưu cùng bài; chuẩn bị câu tương đương để kiểm tra lại. Chấm biểu thức/tự luận tự động chưa thuộc bản đầu. |
| Q18 — Ưu tiên hình nguồn | Ưu tiên hình trích từ tài liệu nguồn khi phù hợp rồi mới tạo hình AI. Hình AI có số liệu, nhãn hoặc sơ đồ kiến thức mang nhãn “Minh họa, cần đối chiếu nguồn” cho đến khi có người xác nhận. Q20 chốt bản đầu khóa sinh ảnh AI; Q22 chốt riêng việc xác nhận đầu vào hình tính bằng máy. Không đánh đồng ảnh nguồn, ảnh AI và hình Toán tính bằng máy. |
| Q19 — Lưu tiến độ bản đầu | Đồng ý lưu bài/lịch sử học trên trình duyệt đang dùng, tách lịch sử học khỏi nội dung bài; chưa yêu cầu tài khoản, hồ sơ học trên server hay đồng bộ. Q26 bổ sung tác vụ tạo bài trên server, khác với nơi lưu tiến độ học. Cần nêu giới hạn khi đổi máy hoặc xóa dữ liệu trình duyệt. Không tự chuyển Q7 thành quyết định về chia sẻ/gửi kết quả. |
| Q20 — Chính sách ảnh và năng lực bản đầu | Q18 quy định thứ tự ưu tiên; Q15 quy định phạm vi: dùng ảnh trích nguồn, tắt năng lực sinh ảnh AI bằng cấu hình cưỡng chế ở mọi đường gọi, không chỉ bằng prompt. `slots.image: null` và `lock: [image]` là cách OpenMAIC tham chiếu thực hiện, chưa phải cấu hình đã có trong LessonAI. Ảnh nguồn vẫn dùng được, phải hiển thị tài liệu/vị trí và cho người tạo xem lại trước khi chia sẻ. Nguồn ảnh không tự chứng minh dữ kiện đúng. Khi mở sinh ảnh AI ở đợt sau mới thêm nhãn minh họa và bước đối chiếu dữ kiện hình. |
| Q21 — PDF và trích xuất | Đồng ý thêm PDF có lớp văn bản vào phạm vi đầu tiên bên cạnh DOCX/PPTX; PDF scan/OCR để sau theo câu hỏi đã được đồng ý. Chủ dự án có nghiên cứu công nghệ trích xuất tích hợp; cần xác định công nghệ và yêu cầu vận hành trước khi chốt giải pháp. Chưa chọn nhà cung cấp, dịch vụ ngoài, thư viện mới hoặc đồng ý gửi tài liệu đến dịch vụ bên ngoài. |
| Q22 — Hai bước xác nhận | Người học xem lại, sửa hoặc xác nhận hàm số, miền xét và điều kiện trước khi tính. Bộ tính toán kiểm tra đạo hàm, điểm tới hạn, khoảng biến thiên và dữ liệu vẽ trong phạm vi hỗ trợ. Hiển thị riêng “Đã xác nhận đề bài” và “Kết quả đã được máy kiểm chứng”, không gộp khi thiếu bước. Nhãn máy phải nêu đúng kết quả/phạm vi đã chứng minh theo ADR 0008, không lan từ đạo hàm sang toàn bộ hình hoặc lời giải. Ảnh nguồn/ảnh AI giữ luồng duyệt nguồn và ý nghĩa riêng. |
| Q23 — Vùng cắt PDF | Đồng ý coi vùng cắt từ trang gốc là ảnh nguồn, không chỉ ảnh nhúng. Giữ liên kết tài liệu/trang và đủ trục, nhãn, điều kiện để hiểu hình; người tạo xem lại được cả vùng cắt và trang gốc. Chưa chọn công cụ render/cắt PDF. |
| Q24 — Dữ kiện trích chưa rõ | Đồng ý dừng tạo phần phụ thuộc vào công thức/dữ kiện chưa chắc chắn; hiển thị đoạn trích cạnh nguồn để người dùng đối chiếu/sửa trước khi dùng cho lời giải, đáp án hoặc hình Toán. Các phần độc lập có thể tiếp tục. Không cho AI tự đoán công thức thiếu. Việc người dùng sửa đầu vào không tự tạo xác nhận chuyên môn hay chứng minh kết quả. |
| Q25 — Ngân sách lượt tạo | Đồng ý giới hạn số lần gọi AI cho một lượt tạo, tính cả retry/fallback; hiển thị số bài/cảnh dự kiến trước khi chạy. Ghi token khi provider trả về, chỉ hiển thị chi phí tiền khi có bảng giá cấu hình phù hợp. Chạm giới hạn thì dừng trước lần gọi kế tiếp, giữ kết quả đã có. Q32 yêu cầu có bộ đếm và kiểm soát phía server trước khi bật cam kết không vượt ngân sách. Chưa chốt con số giới hạn, cách điều phối/resume hoặc sổ chi phí; không thay các giới hạn worker/upload hiện hành. |
| Q26 — Nối lại tác vụ tạo | Chủ dự án sửa đề xuất yêu cầu bấm Tiếp tục mỗi lần mất kết nối: khi mở lại, đọc tác vụ đã lưu và hiển thị hoàn tất/đang tạo/chưa tạo/chưa rõ kết quả. Mất kết nối trình duyệt không tự dừng tác vụ server; nếu vẫn chạy thì chỉ nối lại theo dõi, không gửi thêm yêu cầu tạo. Nếu tạm dừng vì lỗi, người dùng chọn Retry; trước Retry phải đọc lại trạng thái/bước đã lưu, giữ các bài đã xong và tránh gọi trùng. Q29 bổ sung phục hồi sau restart; công nghệ lưu tác vụ/quyền sở hữu chưa chốt. |
| Q27 — Câu tính vào đánh giá | Với bài học sinh tự tạo, chỉ tính trắc nghiệm vào đánh giá khi đáp án được máy kiểm chứng trong phạm vi hỗ trợ hoặc đã có giáo viên duyệt. Câu chưa đủ căn cứ vẫn cho luyện và lưu lựa chọn, hiển thị “Đáp án chưa xác minh”; không gán đúng/sai/0 điểm, không dùng để kết luận đã nắm kiến thức. Chưa chọn cách thể hiện điểm số hoặc mẫu số khi có câu chưa xác minh. |
| Q28 — Hồ sơ học cục bộ | Làm cho một người học trên một trình duyệt trước. Nhiều hồ sơ/người học trên cùng trình duyệt là cập nhật sau; chưa có luồng chọn hồ sơ hoặc tài khoản. Không coi lịch sử một hồ sơ mặc định là dữ liệu cá nhân đã được tách cho nhiều người dùng chung máy. |
| Q29 — Phục hồi sau restart | Chủ dự án sửa đề xuất chờ Retry sau mọi gián đoạn: khi server restart, UI hiển thị “Đang đối chiếu trạng thái” cho phần dở. Giữ bài/bước đã lưu; server đọc checkpoint và có thể tự tiếp quản từ bước chưa lưu, không tạo lại phần hoàn tất. Chỉ hiện Retry khi tác vụ tạm dừng vì lỗi. Cần thiết kế quyền tiếp quản để không có hai worker chạy cùng bước; trường hợp đã gửi provider nhưng chưa lưu được kết quả còn cần quyết định cách đối chiếu/thử lại và hạch toán ngân sách. |
| Q30 — Đánh giá và luyện tập | Hai nhóm riêng: “Đúng 3/4 câu đã xác minh” và “Đã làm thêm 2 câu chưa xác minh”; câu chưa xác minh không vào mẫu số/điểm tổng. Không có câu đủ căn cứ thì “Chưa đủ dữ liệu đánh giá”, không hiện 0%. Lượt thử dựa trên lịch sử thật; “đã xem gợi ý/lời giải” chỉ hiện khi thực sự ghi nhận hành động xem, không suy ra từ đã chấm hoặc đã render lời giải. Các con số trên là ví dụ UI, không phải kết quả chạy. |
| Q31 — Nền tảng bản đầu | Chủ dự án yêu cầu trước tiên phát triển để dùng ngay trên web application. Chưa chốt môi trường nghiệm thu local/triển khai qua URL hoặc danh sách thiết bị bắt buộc; không diễn giải câu trả lời này thành đã duyệt nghiệm thu điện thoại hay tạo ứng dụng/trình phát riêng. |
| Q32 — Thử lại bước chưa lưu | Có thể tự thử lại trong giới hạn số lần đã công bố. Muốn cam kết không vượt ngân sách người dùng chọn phải bổ sung bộ đếm lượt gọi hoặc chi phí ở server trước khi bật cam kết. Áp dụng sau đối chiếu trạng thái/quyền tiếp quản, giữ phần đã lưu; ghi riêng lần gián đoạn và lần gọi mới, chi phí chưa biết là chưa xác định. Chưa chốt cơ chế đếm bền/đồng thời hoặc mức giới hạn; không coi thông tin usage/tracing hiện tại là cơ chế cưỡng chế ngân sách. |
| Q33 — Môi trường nghiệm thu | Đồng ý nghiệm thu web local trước: backend trên máy chủ dự án, sử dụng qua trình duyệt. Triển khai qua URL cho người học truy cập từ xa là mốc sau, cần thiết kế môi trường/quyền truy cập riêng. Không tự mở truy cập mạng hay triển khai công khai trong buổi thảo luận này. |
| Q34 — Nghiệm thu bản đầu | Đồng ý ba kịch bản với kết quả quan sát được: (1) xác nhận đề cương, học/làm câu hỏi, quay lại workspace rồi mở tiếp đúng vị trí; chỉ tính câu đã xác minh, câu còn lại vào luyện tập, không đủ dữ liệu thì hiện đúng thông báo; (2) hình truy được về tài liệu/trang, công thức trích chưa rõ được đối chiếu trước khi dùng, không có lượt sinh ảnh AI; (3) sau disconnect/restart đọc trạng thái đã lưu và chỉ tiếp quản phần thiếu, lượt đã gửi nhưng chưa lưu cũng tính vào giới hạn server, chạm giới hạn thì tạm dừng/báo rõ/chờ Retry. Chưa có bằng chứng thực thi hoặc PASS. |
| Q35 — Tương thích dữ liệu cũ | Đồng ý bảo đảm mở xem/xuất lại/chuyển bản sao dữ liệu v2/v3; giữ bản gốc, đánh dấu phần không chuyển được là Cần xem lại, không tự nâng trạng thái xác nhận. Nội dung mới theo Bài học linh hoạt. Nghỉ hưu sinh KHBD 5512 theo danh mục hợp đồng được chốt trước khi sửa API. |
| Q36 — Đợt kiểm chứng kỹ thuật | Đồng ý đánh giá trích tài liệu Toán và lưu tác vụ/ngân sách trước triển khai. Đầu ra là bằng chứng và đề xuất giải pháp/phụ thuộc/vận hành/giới hạn. Thư viện mới hoặc dịch vụ ngoài cần được chốt trước tích hợp. Chưa chọn sẵn công nghệ hoặc coi kết quả khảo sát mã là đã chạy thử thành công. |

Tiền đề của kế hoạch gốc vẫn giữ: bỏ luồng tạo KHBD 5512 trong sản phẩm mục tiêu, bảo toàn dữ liệu cũ, AI tạo bản nháp, lỗi không chèn bài mẫu và không làm mất nội dung đang có. Không suy ra quyền xóa endpoint hay đổi hợp đồng từ các quyết định sản phẩm này.

## 3. Đối chiếu với mã hiện tại

### 3.1. Linh hoạt cần đổi hợp đồng, không chỉ sửa prompt

- `app/backend/src/lessonai/schemas/workbench_outline.py`: `GeneratedOutlineItem` bắt buộc `activity`, `slide_count` 1–4, `minutes` 1–45; `GeneratedOutline.check_activities()` bắt đủ bốn Hoạt động theo thứ tự.
- `app/backend/src/lessonai/schemas/workbench_slides.py`: `WorkbenchApprovedOutlineItem` tiếp tục dùng các trường này; nội dung sinh là slide với các slot, chưa phải mô hình học theo mục tiêu/cảnh độc lập.
- `app/frontend/src/shared/storage/lessonProject.js`: `normalizeItems()` kiểm tra danh mục Hoạt động, thứ tự, số slide và phút. Không thể chỉ bỏ các trường ở giao diện rồi dùng nguyên validator.
- **Phân biệt quan trọng:** tổng thời lượng khác 45 phút chỉ tạo cảnh báo trong `services/generation/workbench_outline.py`, không phải điều kiện schema bắt tổng phải bằng 45. Không mô tả nhầm nó là hard gate tổng thời lượng.

### 3.2. Có phần tử để tái dùng, chưa có trải nghiệm học cá nhân

- `schemas/workbench_slides.py`: `GeneratedQuizContent` bắt bốn phương án A–D và đúng một đáp án; mỗi phương án có `why`. Có thể tái dùng nội dung giải thích phương án, nhưng schema chưa có gợi ý từng mức, câu tương đương hoặc quy tắc chấm trả lời ngắn.
- `app/frontend/src/features/workbench/SlideCanvas.jsx`: `QuizBody` hiển thị tổng phiếu, nút cộng/trừ theo phương án và hiện đáp án. Đây là bình chọn lớp học, không phải câu trả lời cá nhân.
- `shared/storage/lessonProject.js`: `updateSlidePoll()` lưu số phiếu theo `slide_id`, không lưu lịch sử lượt trả lời/gợi ý/lời giải của người học.
- `features/workbench/WorkbenchPresenter.jsx`: vị trí slide và bước hiện nội dung nằm trong state cục bộ của presenter. Có renderer và cơ chế hiện dần để tái dùng; chưa có lưu vị trí học để tiếp tục sau khi mở lại.
- Đối chiếu thêm sau Q16: `Workbench.jsx:1020` nhận slide trả về để chọn lại trong workspace, nhưng `Workbench.jsx:1098` gỡ presenter khi thoát. Do đó đã có luồng quay lại đúng slide, chưa giữ bước hiện nội dung của presenter khi mở lại. Q16 yêu cầu mở rộng luồng này để giữ ngữ cảnh Learn, không phải tạo bản sao bài học/trình phát mới.

### 3.3. Khóa học, hồ sơ học và lưu trữ còn cần thiết kế

- `src/App.jsx` chỉ khởi tạo một Bàn làm việc, giữ state dùng chung; không có màn học sinh riêng.
- `shared/storage/projectStore.js`: IndexedDB `lessonai-projects` có object store `projects`, khóa `project_id`; kiểm tra `_storage_revision` trong transaction để tránh ghi đè từ tab khác. Cần giữ nguyên nguyên tắc này khi thêm dữ liệu học.
- `shared/storage/lessonProject.js` chuẩn hóa một Bài giảng v3 gồm outline/deck/plan/annotations/polls; chưa có Khóa học và hồ sơ học cá nhân có hợp đồng rõ ràng. Khả năng giữ unknown fields không đồng nghĩa đã hỗ trợ một mô hình mới.
- Q19 đã chốt lưu bài và lịch sử học trên trình duyệt cho bản đầu; chưa chốt hợp đồng dữ liệu/cách lưu cụ thể. Chia sẻ/đồng bộ theo Q7 vẫn để mở.

### 3.4. Kiểm tra chất lượng hiện chưa đủ làm bộ chấm tự học

- `services/quality/workbench_quality.py`: `evaluate_workbench_deck()` kiểm tra hình chưa xác nhận, tràn chữ, sửa tay và công thức trong các trường `text`, `items`, `latex`, `question`. Vòng này không quét `options[].text`, `options[].why`, bảng hoặc notes.
- `services/quality/content_quality.py`: `check_formula()` chỉ chứng minh được một số đẳng thức số học; đẳng thức có biến cần vai trò và điều kiện nên trả `unverified`.
- Đúng cấu trúc A–D không chứng minh đáp án AI đánh dấu là đúng. Không thể dùng “schema hợp lệ” hoặc báo cáo kiểm tra slide làm bằng chứng đã chấm đúng bài học sinh.
- Khi mở rộng quét công thức, không coi phương án nhiễu cố ý sai là lỗi khiến cả câu hỏi bị chặn. Cần phân biệt đề, đáp án được chọn, giải thích và mệnh đề dùng để chấm.
- Cổng toán có phép kiểm cấu trúc riêng trong `services/math/math_spec.py`; không tự áp dụng cho toàn bộ văn xuôi/định nghĩa/lời giải hay toàn Bộ slide. ADR 0008 vẫn là ranh giới cần giữ.

### 3.5. Hình tương tác chưa tự dùng được chỉ bằng nhãn nguồn AI

- `services/visuals/workbench_visuals.py`: `sample_workbench_graph()` gọi `checked_requirement()` trước khi lấy mẫu; Bảng biến thiên còn đòi các mệnh đề phải được kiểm chứng.
- `SlideCanvas.jsx`: hình chưa xác nhận hiện thông báo, không hoạt động như hình tương tác đã xác nhận.
- Có hai cổng khác nhau: xác nhận dữ kiện/nguồn bài toán của hình và kiểm chứng các nhãn toán máy tính. Một biểu thức tính được chưa chứng minh nó mô tả đúng đề bài.
- Q22 đã chốt người học xác nhận đầu vào và máy kiểm chứng kết quả thành hai bước riêng. Cần thiết kế trạng thái/token tương ứng; không dùng lại token hiện hành như thể giáo viên đã duyệt. Đây là định hướng hợp đồng mới, chưa phải thay đổi đã triển khai.

### 3.6. Sinh từng Mục có sẵn; tạo từng Cảnh/Khóa học thì chưa

- `services/generation/workbench_slides.py`: `regenerate_workbench_item_slides()` lấy một Mục và sinh lại số slide của Mục đó. Prompt của nhánh này không mang bối cảnh tiến trình học của các Mục trước.
- `_validate_and_assemble_slides()` kiểm tra số slide theo `slide_count`, ID Mục và thứ tự; mỗi lần dựng gán ID slide/phần tử mới. Không phải cơ chế cập nhật ổn định một `scene_id` đang có lịch sử học.
- `services/generation/content_deepen.py`: làm giàu ý cho Mục Kiến thức trọng tâm trước build; lỗi bước này dừng build. Nguồn/kiểm chứng của các ý mới chưa được bảo đảm, như ADR 0014 đã ghi. Hướng tự học không thể mặc nhiên dựa vào giáo viên soát sau như trước.
- `features/workbench/workbenchActions.js`: có khóa `busy` ngăn thao tác đồng thời, nhưng chưa có điều phối nhiều bài/cảnh với trạng thái lưu bền, dừng/tiếp tục và ngân sách cho từng lượt.
- `llm/gateway.py`: có timeout, retry, fallback provider/model, hạn mức ngày và ghi usage vào tracing; đây chưa phải ngân sách do người dùng chọn hay sổ chi phí bền theo từng bài/cảnh.

### 3.7. Ranh giới tích hợp Trợ giảng

- `workbenchActions.js`: `askAssistant()` gửi slide đang chọn; `applyAssistantPatch()` sửa nội dung và thu hồi token duyệt.
- `services/assistant/workbench_assistant.py` phục vụ đề xuất sửa slide cho người soạn. Không coi đây là gia sư chỉ đọc cho học sinh.
- Hướng tích hợp sau cần ngữ cảnh Bài học/Mục/Cảnh đang học và phạm vi đọc lịch sử học được thống nhất. Quyền sửa nội dung không được mặc nhiên đi cùng quyền giải đáp.

### 3.8. Đối chiếu thêm sau Q18 — ảnh từ tài liệu nguồn

- `services/uploads.py:46`: `office_assets()` trích media từ ZIP Office, giữ `source_part`, `sha256` và `data_base64`. Chưa ánh xạ ảnh sang trang/đoạn văn/hình trên slide/chú thích; `source_part` là đường dẫn bên trong tệp Office, không phải vị trí trang. Hệ thống cảnh báo cần kiểm tra vị trí và ý nghĩa tài sản.
- `api/routes/ingest.py:25`: endpoint parse-document chỉ nhận DOCX/PPTX; runtime chưa có parser PDF. Việc mở PDF cần được chốt phạm vi trước khi quyết định thư viện hay hợp đồng.
- Frontend hiện nhập hoặc kéo thả ảnh PNG/JPEG/WebP rồi lưu `src`/`alt`. Chưa có caller frontend dùng parse-document để chọn ảnh tự động, chưa có nguồn/vị trí/trạng thái duyệt ảnh được thực thi trong đường ảnh này.
- Ảnh trích một Bảng biến thiên vẫn là ảnh nguồn; không thừa hưởng trạng thái kiểm chứng của Bảng biến thiên do máy tính từ biểu thức. Nhãn “Minh họa, cần đối chiếu nguồn” cũng chưa được triển khai.
- Khi lỗi ảnh/render phải giữ lỗi rõ ràng và nội dung đang có theo ADR 0001, không chèn ảnh giả. Ưu tiên nguồn trước AI là chính sách lựa chọn đầu vào, không cho phép dùng ảnh AI để che một lỗi trích ảnh.

### 3.9. Kiểm tra tham chiếu OpenMAIC sau Q20–Q22

Đọc bản local `/Users/nguyennhan18/OpenMAIC` tại HEAD `e583e163`; chỉ có `GENERATION_SYSTEM_OVERVIEW.vi.md` untracked, không thay đổi repo tham chiếu. Đây là bằng chứng về OpenMAIC, không phải tính năng đã có trong LessonAI.

- [Hướng dẫn ảnh](/Users/nguyennhan18/OpenMAIC/packages/@openmaic/generation/snippets/image-instructions.md:3) ưu tiên ảnh nguồn; [scene-content.ts](/Users/nguyennhan18/OpenMAIC/lib/server/generation/steps/scene-content.ts:104) lọc ảnh theo `suggestedImageIds`. Đây là chỉ dẫn cộng cơ chế gán ảnh, chưa phải phép chứng minh ảnh phù hợp với nội dung.
- [resolve-slot.ts](/Users/nguyennhan18/OpenMAIC/lib/server/model-config/resolve-slot.ts:390) cưỡng chế cấu hình khóa, `null` tắt capability. [media.ts](/Users/nguyennhan18/OpenMAIC/lib/server/generation/run/media.ts:332) bỏ qua capability đã tắt; [generate-image.ts](/Users/nguyennhan18/OpenMAIC/lib/server/agent-runtime/generate-image.ts:299) khai báo capability image và công cụ được lọc khi capability không có. Slot document và ảnh trích nguồn đi riêng; không tắt ảnh nguồn khi khóa sinh ảnh AI.
- [pdf-providers.ts](/Users/nguyennhan18/OpenMAIC/lib/pdf/pdf-providers.ts:374): `unpdf` xử lý PDF local, lấy chữ và ảnh nhúng; `sharp` đổi ảnh sang PNG. Không có OCR, phân tích bố cục/công thức/bảng hay trích hình vector thành ảnh. Có PDF scan không có nghĩa đọc được chữ của scan.
- Các lựa chọn nâng cao gồm MinerU tự triển khai hoặc cloud, AliDocMind, MiniCPM-OCR và DeepSeek OCR. MinerU tự triển khai vẫn cần HTTP service riêng; lựa chọn cloud cần mạng/thông tin truy cập. Không chọn công nghệ chỉ dựa vào tên “OCR”: [manifest.ts](/Users/nguyennhan18/OpenMAIC/lib/document/extractors/manifest.ts:154) ghi MiniCPM trả Markdown nhưng không trả tệp hình trích.
- [bundle.ts](/Users/nguyennhan18/OpenMAIC/lib/document/bundle.ts:189) giữ document ID/tên/thứ tự và pageNumber cho ảnh. Trang ảnh `unpdf` đếm từ 1; MinerU dùng 0 khi không rõ trang. Không tự biến trang không rõ thành trang 1. Chữ `unpdf` gộp nhiều trang nên không có đầy đủ neo trang cho từng đoạn. Luồng owner giữ ảnh, nhưng luồng trích session/legacy có thể chỉ giữ chữ; phải chọn đúng đường tích hợp.
- [interactive-runtime.ts](/Users/nguyennhan18/OpenMAIC/lib/server/agent-runtime/interactive-runtime.ts:54) là chẩn đoán chạy tương tác best-effort; render service bắt lỗi JavaScript/tải thư viện và phát lại một số thao tác. Không tìm thấy phép kiểm đúng đề/đúng toán ở đường này. Vì vậy Q22 giữ xác nhận đầu vào và Cổng toán riêng.

### 3.10. Đối chiếu thêm sau Q26 — vòng đời tác vụ tạo

- `api/routes/presentation.py:41`: handler đồng bộ gọi service và trả kết quả hoàn chỉnh; chưa có task ID/API đọc trạng thái hoặc nối lại tác vụ. Không có kiểm tra disconnect tường minh, nên không kết luận mất kết nối trình duyệt chắc chắn hủy chạy server.
- `services/generation/workbench_slides.py:275`: kết quả làm giàu và build nằm trong biến của lời gọi; chưa có checkpoint bền để dùng lại bước đã xong. `workbenchActions.js:272` chỉ lưu slide sau khi nhận được phản hồi hoàn chỉnh.
- `services/jobs.py:21` chỉ xử lý `math.*` và `ingest.*` trong subprocess giới hạn, chờ kết quả đồng bộ. Đây không phải hàng đợi tác vụ tạo khóa học có lưu bền; không đổi các giới hạn của nó để thay cho việc thiết kế tác vụ mới.
- `core/ownership.py:8`: owner registry ở bộ nhớ, TTL trượt 24 giờ; restart làm mất registry. Tác vụ có lưu bền cần thiết kế quyền nối lại riêng, không tự giả định cookie phiên hiện tại đủ bảo đảm quyền truy cập sau restart.
- Q19/Q28 vẫn giữ tiến độ học ở trình duyệt cho một người học. Q26/Q29 bổ sung trạng thái/kết quả bước tạo trên server và tự đối chiếu/tiếp quản sau restart; hai loại dữ liệu có mục đích khác nhau. Công nghệ lưu, quyền nối lại và xử lý lời gọi provider chưa rõ kết quả còn chưa chốt.

### 3.11. Kiểm tra tham chiếu quiz OpenMAIC sau Q30

- [quiz/runtime.ts](/Users/nguyennhan18/OpenMAIC/lib/quiz/runtime.ts:19) lưu phase, answers và results; ID lượt làm gắn stage/scene/learner. Các phase được khai báo là draft/submitted/reviewed.
- [quiz-view.tsx](/Users/nguyennhan18/OpenMAIC/components/scene-renderers/quiz-view.tsx:791) tính kết quả rồi lưu reviewed trước khi chuyển UI sang reviewing. [view-state.ts](/Users/nguyennhan18/OpenMAIC/lib/quiz/view-state.ts:68) ghi phase reviewed; [quiz-reviewed.ts](/Users/nguyennhan18/OpenMAIC/lib/classroom/quiz-reviewed.ts:1) phát thông báo trong bộ nhớ về đã nộp/chấm. Không dùng reviewed để suy ra đã xem lời giải.
- Lời giải hiển thị có điều kiện khi có kết quả và question.analysis trong [quiz-view.tsx](/Users/nguyennhan18/OpenMAIC/components/scene-renderers/quiz-view.tsx:588). Trong các tệp được khảo sát và type/helper trực tiếp, chưa thấy sự kiện xem gợi ý/lời giải được lưu riêng. Không suy rộng thành kết luận về mọi subsystem OpenMAIC.
- [grading.ts](/Users/nguyennhan18/OpenMAIC/lib/quiz/grading.ts:67) so câu trả lời với đáp án lưu sẵn; đường tự luận dùng LLM. Đây chưa phải bằng chứng đáp án đúng về toán học. Chỉ tham khảo cách lưu lượt làm; giữ nguyên điều kiện Q27 và giới hạn chấm tự động của Q17 trong LessonAI.

## 4. Thuật ngữ và ADR cần tiếp tục làm rõ

- `GLOSSARY.md` đang định nghĩa Bài giảng là gói một tiết gồm KHBD và Bộ slide, Mục dàn ý thuộc một Hoạt động với số slide/phút. Định hướng đã chốt khác các định nghĩa này. Đã bổ sung thuật ngữ tự học riêng, chưa tự gộp Bài học với Bộ slide hoặc đổi nghĩa Bài giảng v3.
- ADR 0002 đặt Dàn ý làm nguồn chung cho KHBD và Bộ slide, đồng thời ghi bỏ KHBD là phương án bị loại. Hướng sản phẩm mới cần ADR thay thế trước PR triển khai; chưa xóa hoặc đổi trạng thái ADR cũ trong lượt khảo sát.
- ADR 0014 chấp nhận làm giàu chưa kiểm chứng với giáo viên rà soát. Khi người học tự dùng bài, giả định trách nhiệm này cần được xem lại; chưa coi nhãn “AI tạo” là phép kiểm toán.
- Các quy tắc zero-fallback của ADR 0001 và `verified` của ADR 0008 tiếp tục áp dụng.

## 5. Các chi tiết chuyển sang kiểm chứng và đặc tả kỹ thuật

Q34–Q36 chốt phạm vi, tiêu chí nghiệm thu và cách giải quyết các lựa chọn còn thiếu. Không tiếp tục yêu cầu chủ dự án đoán công nghệ hoặc con số chưa được đo; các mục dưới là đầu việc cần bằng chứng/đặc tả, không phải quyết định mặc định đã được chấp thuận.

1. Q16 chốt luồng workspace ↔ Learn dùng chung nội dung, giữ vị trí/ngữ cảnh; cách hiển thị từng loại nội dung và phạm vi chỉnh sửa sau khi đã có kết quả học còn cần đặc tả. Không triển khai trình phát thứ hai.
2. Q17 chốt chấm A–D, tự luận đối chiếu, gợi ý/lời giải lưu cùng bài. Câu tương đương và cách kiểm tra đúng đáp án cần thiết kế.
3. Q20/Q22/Q23/Q24 đã giải quyết phạm vi ảnh AI, xác nhận hình tính bằng máy, ảnh cắt PDF và dữ kiện trích chưa rõ. Còn cần chốt cách chọn ảnh phù hợp, phần bắt buộc có hình, nguồn/vị trí thiếu và lỗi trích xuất chưa nhận diện được.
4. Q19/Q28 chốt một người học trên một trình duyệt, nhiều hồ sơ để sau; cách lưu/khôi phục tiến độ Learn vẫn cần đặc tả. Chia sẻ/đồng bộ vẫn đang hoãn.
5. Q25/Q26/Q29/Q32 chốt tự theo dõi lại, đối chiếu/tiếp quản từ checkpoint và tự thử lại có giới hạn cho bước chưa lưu. Cam kết không vượt ngân sách chỉ bật sau khi có bộ đếm/cưỡng chế server. Còn hạn mức cụ thể, cách lưu checkpoint/bộ đếm và quyền truy cập khi owner session đổi; không hứa không phát sinh thêm lời gọi sau crash.
6. Q27/Q30 chốt điều kiện tính vào đánh giá và tách nhóm câu chưa xác minh; chỉ hiển thị hành động xem khi có sự kiện thật. Còn bài kiểm tra đầu vào, kho câu tương đương và lựa chọn lượt thử nào để tóm tắt khi làm lại; chưa đặt ngưỡng thành thạo.
7. Q35 chốt bảo toàn bản gốc, mở/xuất/chuyển bản sao v2/v3. Kiểm kê tệp/endpoint và ca tương thích cụ thể trong đặc tả, giữ tiêu chí người thật và đường cơ sở theo Q34.
8. Q21 đã chốt PDF có lớp văn bản, nhưng cách trích công thức/bảng/ảnh và lựa chọn xử lý cục bộ hoặc dịch vụ ngoài còn cần quyết định theo công nghệ thực tế. Không coi việc có thể lấy chữ từ PDF là đã có đủ cấu trúc/ảnh hay nội dung Toán chính xác.
9. Q23 chốt dùng vùng cắt trang gốc khi cần, giữ nhãn/trục/điều kiện. Chưa chốt công cụ cắt/render PDF hoặc cách đánh giá chất lượng bộ trích trên tài liệu Toán thực tế.
10. Q31/Q33 chốt web application local cho mốc đầu. Chưa có cam kết nghiệm thu điện thoại hay triển khai từ xa; xác định trình duyệt/thiết bị cụ thể trong đặc tả kiểm thử, không tự mở rộng phạm vi.

Phạm vi sản phẩm đã được chủ dự án xác nhận qua Q34–Q36. Các lựa chọn kỹ thuật trên sẽ được chốt bằng bằng chứng trong đợt Q36, không âm thầm giả định. Chưa được sửa schema/API, split state, thêm phụ thuộc, bỏ kiểm chứng hoặc đóng cổng nghiệm thu con người chỉ dựa vào hồ sơ thảo luận.

## 6. Kiểm tra và ngoài phạm vi

- Kiểm tra định hướng dựa trên đọc mã và test hiện có; chưa chạy full backend, full frontend, build hoặc E2E trong lượt khảo sát.
- Agent khảo sát frontend chạy `node --test app/frontend/tests/lesson-project-v3.test.js`: 105 passed, 0 failed, 0 skipped, exit 0. Đây là test dữ liệu v3 hiện hành, không phải bằng chứng tính năng tự học đã tồn tại.
- Agent khảo sát backend chạy `GEMINI_API_KEY= GROQ_API_KEY= LESSONAI_CONFIG_DIR="$(mktemp -d)" PYTHONPATH=app/backend/src app/backend/venv/bin/python -m pytest -c app/backend/pyproject.toml app/backend/tests/test_workbench_outline.py app/backend/tests/test_workbench_slides.py app/backend/tests/test_math_spec_verify.py app/backend/tests/test_content_deepen.py -q`: 76 passed trong 15,58 giây, exit 0. Chạy trên working tree có thay đổi sẵn; không coi đây là bằng chứng cho riêng commit HEAD hay cho tính năng tự học chưa triển khai.
- Không có commit trong lượt này. `PROGRESS.md` và `AGENTS.md` không được cập nhật bởi lượt này; các sửa đổi có sẵn trong hai tệp được giữ nguyên. Không ký thay giáo viên hoặc đóng M1–M5.
- Phát hiện ngoài phạm vi: tài liệu `docs/architecture/frontend-architecture.md` mô tả dự án Presentation AI tham chiếu (Next.js/Plate/Zustand), không phải kiến trúc runtime LessonAI React/Vite hiện tại; không dùng nó làm sơ đồ mã LessonAI.
- Phát hiện ngoài phạm vi: chuỗi Phạm vi công bố của một số phép kiểm trong `services/math/math_spec.py` còn ghi đa thức trong khi worker đã hỗ trợ một số phân thức. Cần rà soát riêng; không sửa trong buổi thiết kế.
- Lượt cập nhật Q16–Q19 chỉ sửa hồ sơ này và bổ sung ba thuật ngữ vào `GLOSSARY.md`; `git diff --check` đạt. Không chạy lại test sản phẩm cho thay đổi tài liệu; các số test trên là kết quả lượt khảo sát Q1–Q15. Không commit, không sửa mã, `PROGRESS.md` hoặc `AGENTS.md`.
- Lượt Q20–Q22 cập nhật quyết định, kiểm tra các tệp tham chiếu OpenMAIC và thêm thuật ngữ Xác nhận đề bài. Chỉ sửa hồ sơ này và `GLOSSARY.md`; `git diff --check` đạt. Không chạy test sản phẩm hoặc gọi dịch vụ trích xuất/AI; không thêm phụ thuộc, không sửa repo OpenMAIC, không commit.
- Lượt Q23–Q25 ngày 03/12: HEAD vẫn `56eb91f`, giữ nguyên các thay đổi có sẵn trong workspace. Chỉ sửa hồ sơ này và định nghĩa Ảnh trích nguồn trong `GLOSSARY.md`; `git diff --check` đạt. Test sản phẩm không chạy lại vì chỉ cập nhật tài liệu. Không sửa `PROGRESS.md`/`AGENTS.md`, không commit, không thay đổi hợp đồng hoặc cổng nghiệm thu.
- Lượt Q26–Q28 ngày 03/12: ghi rõ nối lại theo dõi tự động khác Retry tác vụ lỗi; tách tiến độ học local khỏi trạng thái tác vụ server; thêm thuật ngữ Tác vụ tạo bài và Đáp án chưa xác minh. Chỉ sửa hồ sơ này và `GLOSSARY.md`, không sửa mã/contract/owner-session, `PROGRESS.md` hoặc `AGENTS.md`; không commit và không chạy lại test sản phẩm. Kiểm tra tài liệu bằng `git diff --check`.
- Khảo sát bổ sung vòng đời tác vụ chỉ đọc routes/generation/jobs/ownership/frontend fetch, không chạy test. Chưa có tác vụ tạo lưu bền trong mã hiện tại; không coi subprocess runner là hàng đợi tạo khóa học. Không thay đổi tệp mã được khảo sát.
- Lượt Q29–Q31: cập nhật tự phục hồi từ checkpoint, hai nhóm đánh giá/luyện tập và phạm vi web app; thêm thuật ngữ Đã xem lời giải. Chỉ sửa hồ sơ này và `GLOSSARY.md`; kiểm tra `git diff --check`, không chạy test sản phẩm, không commit hoặc sửa `PROGRESS.md`/`AGENTS.md`.
- Khảo sát quiz OpenMAIC chỉ đọc các tệp user dẫn và type/helper liên quan; không chạy test, không sửa repo tham chiếu. Không suy ra hành động xem lời giải từ trạng thái reviewed.
- Lượt Q32–Q33: chỉ sửa hồ sơ này, ghi điều kiện bộ đếm server trước cam kết ngân sách và môi trường nghiệm thu web local. HEAD `56eb91f` vẫn khác baseline handbook `5bec533`; giữ nguyên các sửa đổi có sẵn. `git diff --check` đạt; không chạy test sản phẩm, không sửa mã, `GLOSSARY.md`, `PROGRESS.md` hoặc `AGENTS.md`, không commit.
- Lượt chốt Q34–Q36: cập nhật hồ sơ này và tạo `plan_self_study_mvp_2026-12-03.md` để tổng hợp phạm vi/tiêu chí/thứ tự thực hiện. Kế hoạch gốc, mã sản phẩm, glossary và các thay đổi có sẵn giữ nguyên. Kiểm tra tài liệu và liên kết cục bộ; không chạy lại test sản phẩm, không triển khai thử nghiệm Q36 trong lượt tổng hợp này, không commit hoặc cập nhật cổng nghiệm thu.
