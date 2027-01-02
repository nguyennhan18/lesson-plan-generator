# Nghiệm thu tích hợp MVP tự học Toán (T14, #76)

Nhánh `feature/self-study-mvp`, spec cha #62 (không đóng, không sửa). Tài liệu này ghi điều đã chạy thật ở lượt tích hợp cuối và điều còn thiếu. Test xanh không thay cho các cổng người thật (M1–M5, giáo viên ký, thiết bị): các mục đó vẫn `MISSING`.

**Cập nhật S8 (W13, 2026-12-11, đối chiếu với mã tại `dfc8b9f`).** Hồ sơ này đã được đồng bộ với các gói khắc phục S1–S7.1 (mục 5 và 6). **Nghiệm thu #76 chưa được ký**: đây là hồ sơ để Final Review, không phải chữ ký nghiệm thu; không dòng `MISSING` nào được nâng và không cổng người thật nào được đánh PASS.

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

### 2.1 Kế hoạch đo tỉ lệ câu Đánh giá / Luyện tập / Bị chặn trên LLM thật (FF1.1, **chưa chạy**)

FF1 và FF1.1 cố ý bảo thủ: câu nào máy không đọc chắc được ý nghĩa thì không được bằng chứng máy. Cần đo trên nội dung mô hình thật xem quy tắc này để lại bao nhiêu câu Đánh giá trước khi nghiệm thu #76. Chưa phiên nào gọi LLM thật cho việc này.

- **Đầu vào.** Ít nhất 10 Mục Toán 12 trải đủ 7 loại mệnh đề (đạo hàm, nghiệm, điểm dừng, dấu đạo hàm, cực trị, điểm loại trừ, tiệm cận). Chạy qua bước Cảnh thật với prompt hiện hành (`self-study-scenes-v2` sau FF1.1). Chỉ dùng tầng miễn phí theo quyết định demo. Ghi model, ngày và số lượt gọi.
- **Đếm.** Mỗi câu `single_choice` tính đúng một trạng thái máy chủ đã lưu: **Đánh giá** (có `machine_proof`), **Luyện tập** (không bằng chứng, không chặn), **Bị chặn** (`blocked`). Tính riêng câu có claim và câu không claim.
- **Phân rã câu Luyện tập có claim** theo lý do của `binding_problem` (đề không ghi hàm số; đề có công thức hoặc ký hiệu khác; đề hỏi thêm hoặc hỏi khác loại; đáp án không hiển thị đúng biểu thức; đáp án nói đại lượng khác) và theo lý do ở phía phương án nhiễu (không phải một công thức đứng riêng; Cổng toán không kiểm được).
- **Lưu bằng chứng.** Ghi câu trả lời thô thành fixture mới, cùng dạng `app/backend/tests/fixtures/self_study_real_llm_2026-12-03.json` và không chứa khóa, để CI phát lại offline. Bảng số đặt ở tệp mới dưới `reports/`, không ghi đè bằng chứng cũ.
- **Mốc so sánh offline đã có.** Phát lại các câu thật đã ghi ngày 2026-12-03 (các ca `valid_draft_v2`, 4 câu một lựa chọn): 2 Đánh giá, 1 Bị chặn, 1 Luyện tập, không đổi sau FF1.1. Mẫu quá nhỏ để kết luận.
- **Thời điểm (FF1.2).** Chạy **sau Final Regression**, trên bản đã qua cả FF1.2 (không chạy trong FF1.2). Ngoài các chỉ số trên, ghi thêm: (a) số câu có đáp án hoặc phương án dạng `y'=…`/`f'(x)=…` và kết quả của chúng; (b) số câu mà claim phương án nhiễu trước đây chặn nhầm nay xuống Luyện tập, đối chiếu với số câu Bị chặn trước FF1.2; (c) với một Bài học mẫu đã lưu từ trước FF1.2, số câu bị máy chủ hạ khi Learn kiểm lại và thời gian mở Learn lần đầu.
- **Ngưỡng chấp nhận:** chủ dự án quyết sau khi có số. Không tự đặt ngưỡng và không nới quy tắc để tăng tỉ lệ.

## 3. Bảng 24 user story

Trạng thái: **Đạt** = có tính năng và bằng chứng tự động; **Một phần** = làm một phần, phần còn lại nêu rõ; **MISSING** = chưa làm hoặc chưa có bằng chứng người thật.

Final Code Review ngày 2026-12-06 tìm được lỗi đã tái hiện làm một số dòng dưới đây **không còn đúng** tại thời điểm đó. Các gói khắc phục W1–W12 đã xong (mục 5); bảng này được đồng bộ lại ở S8 (W13): **cột Trạng thái giữ nguyên, không dòng `MISSING` nào được nâng lên**, chỉ cột Ghi chú được sửa cho đúng hiện trạng mã. "Đạt" và "Một phần" ở đây nghĩa là có tính năng và bằng chứng **tự động** (tệp tổng hợp, provider giả, IndexedDB trong Chrome thật); không dòng nào là nghiệm thu thực tế với giáo viên hay tài liệu thật (xem mục 6).

| US | Ticket / AC | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| 1 Tạo Bài học từ chủ đề hoặc tài liệu | T04, T05.2 (#67), T10.1 (#77), T10.2 (#72), #82, #86 | Một phần | Từ chủ đề: có (Dàn ý nhập tay hoặc do AI). Từ tài liệu: nhập nguồn rồi gắn hình/chữ vào Cảnh; từ #82 bước Dàn ý và (#86) bước Cảnh nhận **dữ kiện đã đối chiếu** của nguồn (máy chủ dựng lại từ nguồn của chính owner, vào prompt như dữ liệu trích dẫn, không tạo bằng chứng chấm điểm), và từ S3/S4 (căn cước theo tài liệu, từ chối theo Mục, cập nhật/gỡ nguồn khỏi Mục) khôi phục sang owner khác hoặc trích xuất lại không làm cả yêu cầu bị từ chối. Chạy trên tệp tổng hợp; **MISSING**: tài liệu giáo viên thật (AC03 #77, AC05 #72/#75). |
| 2 Khai báo mục tiêu, trình độ, kiến thức đã biết, ngôn ngữ | T04 | Đạt | Trường `goals`, `prerequisite_notes`, `duration_minutes`, `language`. |
| 3 Kiểm tra nền tảng ngắn và sửa giả định | T05.2 | Đạt | Tùy chọn `foundation_check`, giả định hiển thị để sửa. |
| 4 Xem, sửa, xác nhận Dàn ý | T04 | Đạt | Xác nhận khóa bản, "Sửa tiếp" tạo bản nháp mới. |
| 5 Bài học độc lập hoặc Khóa học có thứ tự và tiên quyết | #81, #74, #83 | MISSING | **Giữ MISSING** (không tự nâng). Hiện trạng mã: có thực thể Khóa học độc lập với Bài học (`courseModel.js`: thứ tự, `addPrerequisite`/`removePrerequisite`, kiểm vòng), UI thứ tự, bài tiên quyết (đặt, gỡ, chặn vòng, nhắc khi xếp sai thứ tự; từ 2026-12-27) và phạm vi tạo (`SelfStudyCourses.jsx`, `SelfStudyCourse.jsx`) và gói sao lưu mang `courses`/lịch sử (#83). Chưa có nghiệm thu thực tế; tiên quyết chỉ để nhắc, không khóa bài nào và chưa hiện ở màn hình Học. Chủ dự án quyết có xếp lại trạng thái hay không. |
| 6 Tạo một bài, nhóm bài, toàn bộ; tạo lại riêng một Cảnh | T06 (#68), T12 (#74) | Đạt | "Toàn khóa học" là tất cả Bài học đã xác nhận Dàn ý trên máy. |
| 7 Trực quan → định nghĩa → ví dụ → luyện tập → vận dụng | T06 | Đạt | Thứ tự mặc định, người tạo đổi được. |
| 8 Chủ động chuyển phần, gợi ý từng mức, lời giải, thử lại | T07 (#69) | Đạt | |
| 9 Quay lại đúng phần/bước | T07, kịch bản 1 | Đạt | Sau workspace và sau tải lại trang. |
| 10 Lưu từng lượt trả lời, mở gợi ý/lời giải | T07 | Đạt | Kho lịch sử riêng, chỉ thêm vào. |
| 11 Câu tương đương | T07, T08 | Đạt | Mở sau khi xem lời giải câu gốc. |
| 12 Chỉ được đánh giá bằng đáp án có căn cứ | T08 (#70), W1, W2 | Đạt, có giới hạn | Máy chỉ chứng minh mệnh đề gắn với đáp án, chưa tự biết mệnh đề đó có đúng là đáp án của đề; UI nêu nguyên văn điều đã chứng minh. Từ S1: câu bị chặn không gỡ được ở client (sửa tay giữ `blocked`); phương án nhiễu không khai mệnh đề mà có công thức được thử qua Cổng toán, đúng thì chặn câu ("nhiều hơn một đáp án đúng"), không kiểm chứng được thì câu xuống Luyện tập. **Từ FF1 (2026-12-11)**: máy xét điều phương án nhiễu **hiển thị**, có hay không có claim. Chỉ đọc công thức giữa `$…$`, `$$…$$`, `\(…\)`, `\[…\]`. Công thức chữ thuần (`2x`), có lời bao quanh, nhiều công thức nối nhau, bất đẳng thức hay vế trái khác biến (`y=0`, `f(0)=0`, `x≠1`) **không được đọc, không chặn câu và không cấp bằng chứng máy** (câu xuống Luyện tập). Chỉ phương án gồm đúng một công thức (bỏ nhãn của chính nó) mới được phán: đúng thì chặn, sai thì giữ bằng chứng. Kiểm trên Cổng toán thật cho 5 loại (đạo hàm, điểm dừng, nghiệm, cực trị, điểm loại trừ), kể cả đại lượng khác cùng giá trị. Hệ quả: câu có công thức nhiễu máy không đọc được (ví dụ `\frac`) hoặc viết kèm lời mất bằng chứng máy; tỉ lệ đó trên nội dung mô hình thật **chưa đo**. **Từ FF1.1 (2026-12-11)**: giới hạn phía đáp án đã đóng tại `binding_problem`. Đáp án phải là đúng một công thức trong dấu phân cách, trùng claim, và đọc đúng đại lượng theo loại mệnh đề (nghiệm, điểm dừng, điểm loại trừ: giá trị hoặc `x=…`; tiệm cận: `x=…`, `y=…`; đạo hàm, dấu, cực trị: không có quan hệ). Đề phải nằm trong danh sách trắng toàn đề: chỉ có hàm số và lời hỏi đúng loại, không bậc, điểm, khoảng, số lượng hay giá trị. Không đạt thì câu chỉ còn Luyện tập; đáp án bị chứng minh sai vẫn bị chặn như trước. **Từ FF1.2 (2026-12-13)**: máy chủ là nơi duy nhất quyết quy tắc; bằng chứng đã lưu hoặc nhập qua gói sao lưu được kiểm lại theo quy tắc hiện hành khi Learn mở (không đạt thì Luyện tập, hoặc bị thu hồi khi phương án nhiễu được chứng minh đúng), không sửa dữ liệu đã lưu. `y'=2x`, `f'(x)=2x` được đọc; claim phương án nhiễu chỉ chặn khi cùng đề, hàm số, điều kiện và hiển thị. **Giới hạn còn mở**: (1) tỉ lệ câu xuống Luyện tập trên LLM thật chưa đo, làm sau Final Regression (mục 2.1); (2) nhãn ở workspace còn đọc bằng chứng đã lưu; (3) chi phí kiểm lại ~7 s mỗi câu lúc cache lạnh. |
| 13 Luyện câu chưa xác minh, không đúng/sai/0 điểm | T08 | Đạt | |
| 14 Tách Đánh giá khỏi Luyện tập | T08 | Đạt | |
| 15 Biết bài do AI tạo và giáo viên đã duyệt chưa | T09 (#71) | Đạt, có giới hạn | Chưa có vai trò giáo viên riêng; phiên chủ máy cục bộ là "giáo viên". |
| 16 Hình nguồn truy về tài liệu và trang gốc | T10.1, T10.2, #84, #95 | Một phần | Có và kiểm bằng tệp tổng hợp (PPTX ảnh nhúng và vector, DOCX hình lặp). Từ #84 gói sao lưu mang nguồn nên hình, trang và tệp gốc mở được trên trình duyệt mới khi máy chủ không còn tệp (trần 24/48 MiB, xem mục 4). **MISSING**: mẫu DOCX Toán thật và PDF thật có hình; PDF không phát hiện hình vector. |
| 17 Đối chiếu công thức chưa rõ trước khi dùng | T10.1, T10.2, W10 | Một phần | Đoạn "Chưa rõ" chỉ vào Cảnh sau khi người dùng sửa theo nguồn. Từ S5/S5.1b (`EXTRACTION_VERSION = 3`): số mũ/chỉ số dưới của DOCX/PPTX (kể cả khai trong style Word) được giữ thành `$^{…}$`/`$_{…}$`; chữ bị làm phẳng hoặc dời chỗ (PDF, `w:position`, bảng có style nâng/hạ) là `unclear`, không đoán LaTeX; chữ của bản trích xuất cũ không vào prompt. Kiểm bằng tệp tổng hợp, **chưa có mẫu thật** (kho mẫu 0 `vertAlign` trong `styles.xml`). |
| 18 Xác nhận hàm, miền xét, điều kiện trước khi tính | T11 (#73) | Đạt, có giới hạn | Miền xét được ghi lại; Cổng toán chỉ xét đa thức/phân thức theo x trên ℝ. |
| 19 Tách trạng thái xác nhận đề và kết quả máy | T11 | Đạt | |
| 20 Tự nối lại theo dõi tác vụ | T05.2 (#67), kịch bản 3 | Đạt | |
| 21 Tiếp quản sau restart, giữ bài đã xong | T05.1, T12, kịch bản 3 | Đạt | |
| 22 Thấy giới hạn lượt và lý do tạm dừng | T05.2, T12 | Đạt | |
| 23 Duyệt đúng nội dung hiện tại, thu hồi khi đổi | T09 | Đạt, có giới hạn | Chưa cấu hình khóa công khai giáo viên của chủ dự án, chưa có thu hồi thủ công mà không sửa nội dung. |
| 24 Mở, xuất hoặc chuyển Bài giảng v2/v3 giữ bản gốc | T13 (#75) | Một phần | Mở/xuất bản cũ không đổi; chuyển tạo bản sao mới kèm báo cáo, kho cũ chỉ đọc. Từ 2027-01-02, bộ nhớ đầy và nhiều tab đã thử trên Chrome thật với dữ liệu tổng hợp (`e2e/bo-nho-day.spec.js`). **MISSING**: dữ liệu giáo viên thật ẩn danh. |

## 4. Còn MISSING và quyết định cần chủ dự án

- Cổng người thật vẫn mở và không được đánh PASS ở đây: M1–M5, giáo viên ký toán/sư phạm, nghiệm thu thiết bị thật, người duyệt nguồn RAG.
- Mẫu thật: DOCX Toán có ảnh nổi/neo, PDF có lớp chữ kèm hình, Bài giảng v2/v3 giáo viên đã ẩn danh. Thiếu mẫu nên AC05 của T10.2/T13 chạy trên tệp tổng hợp.
- Số đo của mô hình thật (token, độ trễ, lỗi, chi phí): mới có vài lượt từ 2026-12-20 (ghi ở PROGRESS), quá ít để kết luận. Hồ sơ đường cơ sở Đợt 0: chưa có.
- Khóa học có thứ tự/tiên quyết (US5): UI bài tiên quyết có từ 2026-12-27; còn chờ chủ dự án dùng thử và xếp lại trạng thái. (Dựng Dàn ý từ tài liệu đã có từ #82, chạy trên tệp tổng hợp.)
- *Đã làm sau bản đầu của hồ sơ này:* nguồn tài liệu và lịch sử học nay nằm trong gói sao lưu JSON (#83 lịch sử và Khóa học, #84 nguồn và học liệu, trần 24 MiB mỗi nguồn và 48 MiB toàn gói từ W11, báo `too_large` và hỏi xác nhận trước khi ghi gói không đầy đủ; từ FF2 gói cũ có nguồn vượt trần nhập được phần còn lại sau khi xác nhận, nguồn bị bỏ được báo rõ). Còn lại: nguồn quá lớn không có cách vào gói; mất cả thư mục nguồn của máy chủ lẫn gói thì ảnh nguồn không mở được (UI báo lỗi, không dựng ảnh giả).
- Bộ đếm bền riêng cho lượt sinh ảnh AI: chủ dự án quyết (T03/ADR 0016) **không** đặt bộ đếm bền độc lập; #76 phải kiểm zero lượt ảnh AI trên mọi đường tự học bằng chặn `image_generation_blocked` và biên mạng.
- Cấu hình khóa công khai giáo viên và thu hồi thủ công (T09).

## 5. Findings chặn nghiệm thu (Final Code Review 2026-12-06)

Review toàn bộ MVP tự học trên `feature/self-study-mvp` tại `fad9220`. Danh sách đầy đủ, nguyên nhân, bằng chứng và kế hoạch khắc phục W1–W13 nằm ở [quyết định 2026-12-06](../../project-management/decisions/self-study-review-fixes-2026-12-06.md). Mục này chỉ ghi phần ảnh hưởng tới nghiệm thu. Không dòng nào ở mục 3 được nâng trạng thái vì mục này.

**Nghiệm thu tích hợp (#76) không được ký khi các gói P0–P2 chưa xong.** Lý do: các lỗi dưới đây làm nội dung sai được trình bày như đã kiểm chứng, nên "đạt" của kịch bản tự động khi đó không phản ánh hành vi thật. **Cập nhật S8: P0–P2 (W1–W10.2), P3 (W11) và P4 (W12) đã xong; điều kiện chặn này đã hết, nhưng #76 vẫn chưa ký**: chưa có quyết định ký của chủ dự án và các AC cần tài liệu giáo viên thật còn `MISSING`. Cột đầu của bảng dưới là hiện trạng lúc review; cột "Đã sửa" bổ sung ở S8.

| Dòng US bị treo | Finding | Điều đã quan sát được | Đã sửa (S8) |
| --- | --- | --- | --- |
| US12, US13, US14 (đang ghi "Đạt") | R1 (W2) | `assess_question` bỏ qua phương án nhiễu **không khai mệnh đề**, nên câu có hai đáp án đúng vẫn được cấp bằng chứng máy và vào Đánh giá. Cùng lỗi đó bị chặn khi phương án có khai mệnh đề. | Đã sửa ở S1 (`90c98ae`, `4a9dafd`, `a193dda`): nhiễu có công thức được thử qua Cổng toán; đúng thì chặn câu, không kiểm chứng được thì Luyện tập. |
| US12, US15, US19, US23 (đang ghi "Đạt" hoặc "Đạt, có giới hạn") | B2 (W1) | `updateQuestion` xoá `blocked`/`problems` khi sửa tay, mở lại đường nộp đáp án và Xác nhận chuyên môn cho câu đã bị chứng minh sai. | Đã sửa ở S1: sửa tay giữ `blocked`/`problems`; không có đường gỡ chặn ở client. |
| US16, US17 (đang ghi "Một phần") | B1 (W10) | Số mũ và chỉ số dưới của DOCX/PPTX bị san phẳng nhưng đoạn vẫn `clear`, nên dữ kiện sai về mặt toán vào prompt và vào Learn như chữ gốc. | Đã sửa ở S5, S5.1a, S5.1b (`a5d53d3`, `acc2858`, `f7e7931`): giữ số mũ/chỉ số dưới, `unclear` cho chữ bị làm phẳng/dời, chữ bản cũ không vào prompt. Chưa có mẫu thật. |
| US4, US9, US10 (đang ghi "Đạt") | B6 (W7) | "Sửa tiếp" làm mất đường vào Learn của bản đã xác nhận; lịch sử học của bản cũ không mở lại được. | Đã sửa ở S2 (`e29d571`…`8575fa8`): `learnVersion` trả bản đã xác nhận mới nhất, chọn được bản để học. |
| US1, US16, US17 (đang ghi "Một phần") | B3 (W8/W9) | Căn cước nguồn gắn owner và căn cước dữ kiện sinh mới mỗi lần trích xuất: khôi phục sang owner khác hoặc trích xuất lại làm cả yêu cầu bị từ chối `422`, chưa có nút gỡ nguồn khỏi Mục. | Đã sửa: backend S3 (`b474b7d`), UI S4 (`a5e59ca`): căn cước theo tài liệu, `fact_aliases`, từ chối theo Mục, cập nhật/gỡ nguồn khỏi Mục. |
| US20, US21, US22 (đang ghi "Đạt") | B4, B5, R5 (W3–W6) | Áp dụng kết quả không lọc theo loại bước (ghi sai chỗ, mất payload); `resolve` đọc–sửa–ghi ngoài khoá (`FileNotFoundError` thật); `get_service` không khoá nên có thể tốn thêm lượt gọi sau restart. | Đã sửa ở S1 (B4), S2 (B5, R5; B8 cùng gói), S2.1 (`d505e17`, `get_store` một lần). |
| Mục 4 (sao lưu) | R2 (W11) | Gói sao lưu không có trần dung lượng và ghi tệp trước khi báo nguồn thiếu. Trần đã duyệt: 24 MiB mỗi nguồn, 48 MiB toàn gói, kèm xác nhận của người dùng trước khi ghi gói không đầy đủ. **Đã làm ở S6 (`47ffd9e`, 2026-12-09)**: `too_large` qua kênh `missing`, kiểm độ dài base64 trước khi giải mã, hộp thoại xác nhận ở cả hai đường xuất; chi tiết và hạn chế ở PROGRESS. | Đã sửa ở S6 (`47ffd9e`). |
| Mục 4 (sao lưu) | F2 (FF2) | Gói do bản trước S6 xuất có nguồn vượt trần bị từ chối **cả gói**, kể cả Bài học và lịch sử nhỏ. | Đã sửa ở FF2 (`c0b865c`): nhập một phần có xác nhận trong ứng dụng, nguồn bị bỏ được nêu tên, trần 24/48 MiB giữ nguyên, byte nguồn bị bỏ không được đọc hay kiểm hash. |
| Mục 3 (tác vụ) | F3 (FF2) | Một Mục có dữ kiện nguồn không khớp làm tạm dừng cả tác vụ lúc chạy, kể cả các Mục không dùng nguồn. | Đã sửa ở FF2 (`ccd868a`): chỉ bước đó thất bại, các bước khác chạy tiếp, tác vụ dừng `source_changed` ở cuối. |
| Tài liệu | F5 (FF2) | T03 ghi "không đổi `api_contract.json`" trong khi `pause_reason` (S5.1a) và `VerifyRequest.question` (FF1.2) đã đổi. | Đã sửa ở FF2 (hai dòng của T03). |

**Không đổi bởi review này:** mọi cổng do người thật ký (M1–M5, chữ ký giáo viên Toán/sư phạm, nghiệm thu thiết bị, người duyệt nguồn RAG) vẫn `MISSING`; AC03 của #77, AC05 của #72/#75 và ngưỡng #94 trên PDF thật thứ hai vẫn `MISSING` vì chưa có tài liệu giáo viên thật. Ca E2E nhiều tab của #87 đã được điều tra ở S7 (W12, `f4bf8a1`, 2026-12-11): đua trong chính test, không mất dữ liệu; test đã sửa, chi tiết ở PROGRESS.

## 6. Hiện trạng sau S1–S7.1 (đối chiếu S8, HEAD `dfc8b9f`)

Bốn nhóm, không trộn. Không nhóm nào là nghiệm thu thực tế.

### 6.1 Đã triển khai (có trong mã) và đã kiểm thử tự động
- Khắc phục Final Code Review: B2, R1, B4 (S1); B5, B6, B8, R5 (S2); `get_store` (S2.1); B3 (S3 backend, S4 UI); B1 (S5, S5.1a, S5.1b); R2 (S6). Hợp đồng ở [T03](self-study-mvp-t03.md), mục "Khắc phục sau Final Code Review".
- FF1 (2026-12-11, `9f145e8`, Final Fix sau Final Code Review 2026-12-11): F1 (phương án nhiễu chữ thuần hoặc `\(…\)` lách Cổng toán) và F4 (chặn nhầm khi đại lượng khác cùng giá trị) đã sửa ở backend `assess_question`; F6 là cập nhật này. Không đổi route, `api_contract.json`, `schema_version`. Kiểm tra tự động tại `9f145e8`: backend 643 passed (4 `corpus_integration` không chạy), `make lint` 1 kept 0 broken, `npm test` 353/353, build đạt, E2E tự học (acceptance, scenes, learn) 20/20; toàn bộ E2E không chạy lại.
- #87: ca E2E hai tab sửa trong test (S7). #97: `refresh()` không xoá cảnh báo của thao tác khác (S7.1). Khung chờ riêng 25 s cho hai assertion chờ Bảng biến thiên do máy chủ dựng (S7.1).
- FF1.1 (2026-12-11, `39ee437` mã và test, `e747c92` thêm một test): đóng lỗi cấp bằng chứng máy cho đáp án sai đại lượng Toán học tại `binding_problem`, không đụng Cổng toán. Hai thay đổi: đáp án đọc theo loại mệnh đề; đề theo danh sách trắng toàn đề. Chỉ bớt bằng chứng, không thêm đường chặn. Kiểm tra tự động: backend 767 passed, 4 deselected; `make lint` 1 kept 0 broken; `npm test` 353/353; build đạt; E2E tự học 72/72; 36 đột biến thủ công đều bị bắt. Chi tiết ở Update Log của PROGRESS.
- Kiểm thử tự động cuối (S7.1, 2026-12-11): backend `-m 'not corpus_integration'` 566 passed, 4 deselected; `make lint` 1 kept, 0 broken; `npm test` 353/353; `npm run build` đạt; E2E Playwright (provider giả, cổng 18080) 91 passed, 0 failed, gồm `self-study-acceptance.spec.js` (3 kịch bản mục 1). S8 chỉ đổi tài liệu và **không chạy lại** các bộ này.

### 6.2 Đã triển khai nhưng chỉ kiểm bằng dữ liệu tổng hợp, chưa nghiệm thu thực tế
- Trích xuất DOCX/PPTX/PDF (số mũ, chữ quanh hình, hình, vị trí) trên tệp tổng hợp; chưa có DOCX Toán thật (ảnh nổi/neo, style nâng/hạ), PDF thật có lớp chữ kèm hình, và PDF thật thứ hai cho ngưỡng #94. **AC03 #77, AC05 #72/#75, #94: `MISSING`.**
- Chuyển Bài giảng v2/v3 (#75) chạy trên IndexedDB giả hoặc dữ liệu tổng hợp; chưa có dữ liệu giáo viên thật ẩn danh.
- Mọi hành vi của mô hình thật (chất lượng Cảnh, token, độ trễ, chi phí, tỉ lệ câu Đánh giá/Luyện tập/Bị chặn sau FF1/FF1.1): chưa nghiệm thu. LLM thật mới được gọi vài lượt từ 2026-12-20 (ghi ở PROGRESS), quá ít để kết luận. Kế hoạch đo tỉ lệ câu ở mục 2.1, chưa chạy.
- Trần sao lưu 24/48 MiB chưa đo trên tài liệu giáo viên thật.

### 6.3 Cổng người thật: vẫn `MISSING`
- M1–M5 (nguồn RAG do người duyệt, chữ ký giáo viên Toán/sư phạm, thiết bị trình chiếu và Office thật, bàn giao). Chưa ai ký; hồ sơ này không điền trường duyệt hay ký nào.
- **Nghiệm thu #76 chưa ký.**

### 6.4 Backlog và hạn chế còn mở (không chặn, chủ dự án quyết)
- **Cách viết Toán chưa hỗ trợ (FF1.2, không mở rộng parser).** Thử trên Cổng toán thật 2026-12-13. Claim hoặc đáp án bị chặn "công thức không hợp lệ": `y'(x)=2x`, `y^{\prime}=2x`, `\frac{dy}{dx}=2x`, `x=\pm 1`, `x=-1; x=1`, `\{-1;1\}`, `S=\{-1,1\}`, `(1;-1)`, `2 \cdot x`, `TCĐ x=1; TCN y=1`. Xuống Luyện tập: `x_1=…, x_2=…`, `x_0=…`, đáp án chữ thuần, số mũ Unicode `x²` trong đề. `y''=…` giữ nguyên là quan hệ không được đọc.
- **Chi phí kiểm lại (FF1.2, đo lại ở #99, 2026-12-18).** Mỗi lượt Cổng toán là một tiến trình `spawn` + `import sympy` (≈ 0,36 s dưới `uvicorn`); Học kiểm tuần tự, mỗi phương án nhiễu công thức một lượt. Lạnh, 3 phương án nhiễu công thức: 1/5/10 câu ≈ 2/7–8/14,5 s; chỉ phương án nhiễu bằng lời ≈ 0,9/1,9/4 s; ấm 20–125 ms. Con số "~7 s mỗi câu" ghi trước đây không tái hiện được (có thể do script đo, chưa chứng minh). Số đo và hạn chế: `project-management/handoffs/self-study-focused-fix-2026-12-18.md`. **Đã có tùy chọn tối ưu (#99, 2026-12-18, mặc định vẫn `spawn`):** `LESSONAI_JOB_START=forkserver` cho `math.*` fork từ một server đã nạp sẵn SymPy, ≈ 0,03 s mỗi lượt thay vì ≈ 0,24 s (đo trên macOS, cạnh nhau, trung vị 40 lượt); mở Học lạnh 10 câu có 3 phương án nhiễu công thức: 9,9 s → 1,4 s trong trình duyệt thật, số lượt Cổng toán không đổi. Trần `RLIMIT_AS`/`RLIMIT_CPU` trong tiến trình con của forkserver trên Linux **chưa xác minh** (test có sẵn, chờ CI Ubuntu); chưa đổi mặc định. Chi tiết: `project-management/handoffs/self-study-99-forkserver-2026-12-18.md`.
- **Nhãn workspace (FF1.2) — đã sửa ở #98 (2026-12-18).** Nhãn máy ở Bàn làm việc chỉ hiện khi máy chủ trả `valid` cho bằng chứng máy của câu, hỏi cho Cảnh giáo viên đã mở (bấm hoặc focus). Cảnh chưa mở ghi "chưa kiểm lại với máy chủ". Còn lại: một lượt kiểm lạnh mất ≈ 1–2 s mỗi câu (xem #99).
- **Client cũ (FF1.2).** Giao diện chưa tải lại sau nâng cấp không gửi `question`, mọi bằng chứng máy là `unknown` cho tới khi tải lại.
- Bảng biến thiên: giảm số tiến trình `spawn` (5 nối tiếp); nguyên nhân lượt đỏ S1 của `self-study-render.spec.js:140` **chưa xác minh**; `graph/sample` chưa có khung chờ riêng.
- #97: một lượt đỏ chưa giải thích của ca E2E mới (1/50, tải máy ~56, không có trace); chưa có test giao diện cho việc `refresh()` bỏ lượt đọc cũ (chỉ unit test của `latestRead`).
- Tab thua của #87 hiện nguyên văn lỗi máy chủ khi payload đã dọn; UI chưa đồng bộ kết quả giữa các tab.
- "Byte giống hệt thì cùng ảnh" cho EMF/WMF (#95); R3 (`/render` chạy lại `gate_scene`), R4 (quét 10 tác vụ), R6 (`onblocked`/`onversionchange`), R7 (`cap` vượt `max_cap`), thu hồi bảng khoá nguồn, con trỏ dữ kiện, địa chỉ cấu trúc thật cho PPTX, route kiểm lại câu hỏi phía máy chủ sau khi sửa tay.
- Danh sách đầy đủ các hạn chế theo gói: Known Issues của `project-management/PROGRESS.md`.

### 6.5 Bằng chứng và quyết định
| Gói | Commit | Quyết định thiết kế chính |
| --- | --- | --- |
| S1 (W1–W3) | `90c98ae`, `4a9dafd`, `a193dda` | Câu bị chặn không gỡ được ở client; nhiễu không khai mệnh đề bị thử qua Cổng toán; áp dụng kết quả theo `expectedKind`. |
| S2 (W4–W7), S2.1 | `e29d571`, `f902f6d`, `ff43f2a`, `8575fa8`, `d505e17` | `resolve` trong khoá; `rememberSource` một giao dịch; một `TaskService` mỗi store; `learnVersion`. |
| S3, S4 (W8, W9) | `b474b7d`, `a5e59ca` | `source_id` theo SHA-256, `fact_aliases`, từ chối theo Mục, khoá `(owner, source_id)`; đổi nguồn của Mục không đổi Cảnh hay xác nhận chuyên môn. |
| S5, S5.1a, S5.1b (W10) | `a5d53d3`, `acc2858`, `f7e7931` | `EXTRACTION_VERSION = 3`; chữ bản cũ không vào prompt (`source_changed`); chữ quanh hình; quy tắc "tất cả hoặc không" của #95 giữ nguyên. |
| S6 (W11) | `47ffd9e` | Trần 24 MiB mỗi nguồn, 48 MiB toàn gói, `too_large`, xác nhận trước khi ghi gói thiếu. |
| S7 (W12) | `f4bf8a1` | #87 là đua trong test; AC2 (sửa sản phẩm) không bật vì không mất dữ liệu. |
| S7.1 | `474947b`, `1cf0401` | #97 sửa đúng nguyên nhân; khung chờ riêng dựa trên hạn 5 s × 5 tiến trình của máy chủ, không nới timeout toàn bộ. |
| FF2 (F2, F3, F5) | `c0b865c`, `ccd868a`, commit tài liệu kế tiếp | Nhập một phần gói có nguồn vượt trần (có xác nhận); bước lỗi dữ kiện chỉ dừng riêng nó; sửa T03 về `api_contract.json`. |

Bằng chứng chi tiết (lệnh, số lượt, đột biến, trace) nằm ở Update Log của PROGRESS; các thư mục `reports/` chỉ có trên máy (ADR 0012).
