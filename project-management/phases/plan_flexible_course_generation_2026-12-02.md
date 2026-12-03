# Kế hoạch chuyển LessonAI sang bài học và khóa học linh hoạt

Ngày lập: 02/12/2026. Trạng thái: **đề xuất để rà soát; chưa triển khai**.

## 1. Quyết định sản phẩm đã thống nhất

- Bỏ giả định một Bài giảng là một tiết 45 phút. Đề cương không bắt buộc bốn Hoạt động của Công văn 5512, không ép tổng thời lượng và không ép số slide cho mỗi Mục.
- Loại bỏ luồng tạo Kế hoạch bài dạy 5512 khỏi sản phẩm mục tiêu. Dữ liệu và tệp do phiên bản cũ tạo phải còn đọc hoặc xuất lại được theo chính sách chuyển đổi ở mục 7; không âm thầm xóa bản ghi của giáo viên.
- Đầu vào là nhu cầu của người học, giáo viên hoặc người tạo: chủ đề/tài liệu, đối tượng, mục tiêu, trình độ, ngôn ngữ, thời lượng mong muốn (có thể bỏ trống) và mức tương tác. Nếu thiếu thông tin, hệ thống trình bày giả định để người tạo sửa trước khi sinh nội dung.
- Đề cương linh hoạt được người tạo chỉnh và duyệt trước. Mỗi Mục có mục tiêu học tập và có thể dẫn tới slide, câu hỏi, mô phỏng trực quan hoặc hình Toán tương tác gắn với công thức/hình học.
- Một Khóa học gồm nhiều Bài học có thứ tự, mục tiêu chung, kiến thức tiên quyết và trạng thái tiến độ. Thư viện khóa học là nơi lưu, tìm, mở lại, sao chép và tổ chức sản phẩm của người dùng; khác với kho tài liệu nguồn để AI tham khảo.
- AI chỉ tạo bản nháp. Người tạo rà soát từng cảnh; giáo viên xác nhận chuyên môn cho nội dung dùng để giảng dạy. Kiểm chứng bằng máy chỉ được công bố trong phạm vi phép kiểm thực sự chứng minh.
- Tạo theo nhu cầu và theo từng cảnh, có hạn mức chi phí, khả năng hủy/thử lại, không sinh lại cả khóa học khi chỉ một cảnh thay đổi. Lỗi phải giữ nguyên Bản soạn và không chèn nội dung mẫu (ADR 0001).

Đây là thay đổi định hướng so với `GLOSSARY.md`, ADR 0002 và bản kế hoạch nguồn Toán ngày 01/12/2026 vốn định nghĩa Bài giảng theo một tiết và vẫn tạo Kế hoạch bài dạy. Trước PR triển khai đầu tiên, cần ghi ADR thay thế ADR 0002, cập nhật thuật ngữ trong `GLOSSARY.md`, và phân định phần nào của kế hoạch nguồn cũ vẫn áp dụng. Không sửa các tài liệu đó trong lần lập kế hoạch này.

## 2. Đối chiếu OpenMAIC và cách áp dụng

| Năng lực OpenMAIC đã đối chiếu | Trạng thái LessonAI tại `56eb91f` | Cách áp dụng |
|---|---|---|
| Đầu vào chủ đề/tài liệu; suy ra đối tượng, thời lượng, ngôn ngữ | Prompt Dàn ý chủ yếu gồm yêu cầu, bài SGK, trình độ lớp | Thêm thông số người học và mục tiêu có thể sửa; thời lượng là mong muốn, không là quy tắc hợp lệ cố định |
| Đề cương thành chuỗi `SceneOutline` có chức năng dạy học | Dàn ý gắn bốn Hoạt động, `slide_count` và `minutes <= 45` | Dùng Dàn ý hai cấp Khóa học → Bài học → Mục; Mục chỉ rõ mục tiêu và loại cảnh dự kiến |
| Từng mục thành slide, quiz, interactive hoặc PBL | Đã có slide, trắc nghiệm, đồ thị/BBT/3D/Oxyz; chưa có cảnh độc lập | Trước tiên tái dùng các thành phần có kiểm soát; thêm cảnh mô phỏng và hình ảnh theo hợp đồng riêng. PBL để sau |
| Workbench lập chương trình nhiều bài, tạo khóa học/thư mục, sửa từng cảnh | IndexedDB lưu các Bài giảng bản 3 riêng lẻ | Thêm lộ trình, thư viện, chỉnh thứ tự và tạo lại từng cảnh; quyết định nơi lưu trước khi triển khai |
| Nhiều đầu ra gồm PPTX, HTML offline, ZIP | PPTX, DOCX, ZIP gắn với slide/kế hoạch 5512 | Giữ PPTX cho slide; thiết kế gói web/ZIP cho cảnh tương tác. Không giả vờ mô phỏng chạy được bên trong PPTX |

Nguồn đối chiếu: OpenMAIC `README.md` mục *Lesson Generation*, *Agent Workbench*, *Export* và `packages/@openmaic/generation/templates/requirements-to-outlines/system.md` tại HEAD `e583e163`. LessonAI đối chiếu với mã, `PROGRESS.md` và handbook tại HEAD `56eb91f`. HEAD hiện khác baseline handbook `5bec533`; các thay đổi chưa commit trong workspace không thuộc kế hoạch này.

## 3. Luồng sản phẩm mục tiêu

```mermaid
flowchart LR
  A[Chủ đề hoặc tài liệu và nhu cầu người dùng] --> B[Đề xuất lộ trình khóa học hoặc một bài học]
  B --> C{Người tạo sửa và duyệt đề cương}
  C -- Sửa --> B
  C -- Duyệt --> D[Lập danh sách cảnh theo từng Mục]
  D --> E[Ước tính quy mô và chi phí; chọn cảnh cần tạo]
  E --> F[Tạo từng cảnh độc lập]
  F --> G[Kiểm tra cấu trúc, nguồn, toán và trực quan theo phạm vi]
  G --> H{Người tạo rà soát; giáo viên xác nhận khi giảng dạy}
  H -- Sửa cảnh --> F
  H -- Duyệt --> I[Lưu Phiên bản vào Thư viện khóa học]
  I --> J[Xem trước, trình bày, xuất phù hợp]
  J --> K[Đo chi phí, thời gian và số lần sửa]
  K --> D
```

Mỗi bước giữ `course_id`, `lesson_id`, `item_id`, `scene_id` ổn định và dấu vân tay của đầu vào. Kết quả trả về từ phiên bản đề cương cũ không được áp dụng vào bản mới. Thử lại cùng yêu cầu không được tạo trùng cảnh hoặc trừ ngân sách hai lần khi không phát sinh lượt gọi mới.

## 4. Mô hình dữ liệu và hợp đồng cần thiết kế

Đây là mô hình khái niệm, chưa phải schema/API được phép thay đổi:

- **Khóa học**: ID, chủ sở hữu, tên, mục tiêu chung, đối tượng, ngôn ngữ, thứ tự các Bài học, quan hệ tiên quyết, phiên bản, trạng thái bản nháp/đã duyệt. Bài học đơn lẻ vẫn hợp lệ, chưa cần Khóa học cha.
- **Bài học**: ID, mục tiêu, mức đầu vào, thời lượng *dự kiến hoặc không xác định*, đề cương đã duyệt và danh sách cảnh. Thời lượng thực tế được ghi riêng; không dùng một con số cố định làm tiêu chí đúng/sai.
- **Mục dàn ý**: ID, tiêu đề, mục tiêu, ý chính, điều kiện tiên quyết, thứ tự, đề xuất một hay nhiều loại cảnh. Không bắt buộc bốn Hoạt động hoặc `slide_count`.
- **Cảnh học**: ID, loại (`slide`, `question`, `simulation`, `math_visual`), `item_id`, nội dung, nguồn/dữ kiện, trạng thái kiểm tra, trạng thái duyệt, dấu vân tay đầu vào, phiên bản. Một Mục có thể có nhiều cảnh; cảnh có thể được tạo lại riêng.
- **Nguồn và xác nhận**: bản ghi tài liệu, vị trí nguồn nếu có, trạng thái duyệt nguồn, các Mệnh đề toán với trạng thái `verified`/`failed`/`unverified`, token xác nhận gắn với đúng phiên bản cảnh và nội dung.
- **Chi phí chạy**: mỗi tác vụ ghi provider/model, số token hoặc đơn vị tính phí, số lượt gọi, thời gian, lỗi, phiên bản đầu vào, mức ngân sách và chi phí ước tính/thực tế nếu có bảng giá cấu hình. Không ghi khóa API vào bản ghi hay log.

Các quyết định kỹ thuật phải được chốt trước khi sửa hợp đồng: (1) phiên bản dữ liệu mới và quy tắc di trú v2/v3; (2) lưu thư viện trong IndexedDB hay kho máy chủ bền vững; (3) API tạo và duyệt cảnh; (4) dạng gói xuất cho cảnh tương tác; (5) mô phỏng có được chạy mã do AI sinh hay chỉ dùng các mẫu đã kiểm soát. Khuyến nghị bản đầu: dùng mẫu mô phỏng có tham số đã kiểm tra, không thực thi HTML/JS tùy ý do AI trả về. Thay đổi OpenAPI, `schema_version`, giới hạn worker/upload, phụ thuộc hoặc CI phải theo cổng duyệt trong `AGENTS.md` khi triển khai.

## 5. Các đợt triển khai và điều kiện hoàn tất

Mỗi đợt là một hoặc vài PR nhỏ theo một chủ đề, không quá 15 tệp cho một nhiệm vụ nếu chưa được chủ dự án cho phép. Đợt sau chỉ bắt đầu khi tiêu chí của đợt trước có bằng chứng. Không lấy test xanh thay cho xác nhận của người thật.

### Đợt 0 — Khóa đặc tả và đường chuyển đổi

1. Viết ADR thay thế phần phụ thuộc Kế hoạch bài dạy trong ADR 0002; cập nhật `GLOSSARY.md`, sơ đồ dữ liệu, luồng UI và danh sách endpoint/sản phẩm 5512 sẽ nghỉ hưu.
2. Chốt danh mục cảnh đầu tiên, ngữ nghĩa thời lượng bỏ trống, hai kiểu người dùng (tự học và giáo viên soạn dạy), quy tắc duyệt, nơi lưu Thư viện và gói xuất tương tác.
3. Chọn ba ca đối chiếu có đáp án mong đợi: bài ngắn tự học, bài Toán 12 nhiều cảnh tương tác, khóa học nhiều bài. Ghi thời gian/chi phí hiện tại của luồng cũ để có đường cơ sở.

**Hoàn tất khi:** có đặc tả và ADR được chủ dự án duyệt; từng ca có mục tiêu, đầu vào, đầu ra và tiêu chí rà soát. Chưa thay đổi hành vi sản phẩm.

### Đợt 1 — Dữ liệu linh hoạt và di trú

1. Tạo định dạng mới cho Bài học/Khóa học/Cảnh; bổ sung validator và Phiên bản; giữ bản gốc v2/v3 khi chuyển đổi.
2. Chuyển Bài giảng v3 thành một Bài học có các cảnh slide/trắc nghiệm/hình tương tác tương ứng. Bảo toàn thứ tự, nội dung sửa tay và ảnh; đánh dấu nội dung không chuyển được là **Cần xem lại** thay vì tự bịa. Token xác nhận cũ chỉ còn hiệu lực nếu dấu vân tay và phạm vi mới thực sự khớp; nếu không, yêu cầu xác nhận lại.
3. Cung cấp xem trước báo cáo chuyển đổi, sao lưu JSON và khả năng mở bản cũ trong thời gian chuyển tiếp; thử quota IndexedDB, nhiều tab và dữ liệu giáo viên thật trên bản sao.

**Hoàn tất khi:** bài v2/v3 mẫu mở lại được; không mất dữ liệu hay tự nâng trạng thái duyệt; lỗi chuyển đổi không thay đổi bản gốc; các ca xung đột và quota có kết quả ghi lại.

### Đợt 2 — Đề cương linh hoạt và công cụ lập lộ trình

1. Thu thập chủ đề/tài liệu, đối tượng, mục tiêu, ngôn ngữ, trình độ và thời lượng mong muốn; hiển thị các giả định khi người dùng chưa cung cấp.
2. Sinh đề cương một Bài học hoặc lộ trình nhiều Bài học. Người tạo thêm/xóa/sửa/sắp thứ tự bài và Mục, đặt mục tiêu và quan hệ tiên quyết. Kiểm tra ID trùng, quan hệ vòng, bài không có mục tiêu và nội dung lặp rõ rệt.
3. Ghi dấu vân tay đề cương được duyệt; sửa đề cương đánh dấu đúng các cảnh phụ thuộc là **Cần xem lại**, không xóa cảnh đã chỉnh tay.

**Hoàn tất khi:** ba ca đối chiếu tạo được đề cương không bị ép 45 phút/bốn Hoạt động; người dùng duyệt trước khi gọi tạo cảnh; thay đổi một Mục chỉ ảnh hưởng các cảnh phụ thuộc.

### Đợt 3 — Tạo cảnh riêng lẻ, bắt đầu bằng năng lực có sẵn

1. Tạo hợp đồng cảnh và bộ điều phối theo `scene_id`. Bản đầu gồm slide, câu hỏi trắc nghiệm và `math_visual` từ đồ thị/BBT/3D/Oxyz có sẵn. Giữ bố cục slide có kiểm soát và xác nhận dữ kiện trực quan.
2. Bổ sung ảnh minh họa với nguồn và quyền sử dụng rõ ràng; nếu dịch vụ ảnh thất bại, trả lỗi cho đúng cảnh và giữ các cảnh khác. Không chèn ảnh giả.
3. Thêm mô phỏng theo danh mục mẫu có tham số được kiểm tra. Mỗi mô phỏng phải nêu mục tiêu học, biến điều khiển, quan sát mong đợi và giới hạn toán học; giáo viên xem trước trước khi duyệt.
4. Cho phép sửa tay, tạo lại một cảnh, hủy và tiếp tục chạy. Mọi thay đổi nội dung làm mất xác nhận gắn với phiên bản cũ.

**Hoàn tất khi:** một bài có ít nhất slide + câu hỏi + một hình Toán tương tác chạy xuyên suốt; cảnh lỗi có thể thử lại riêng; không mất cảnh đã duyệt hoặc sửa tay; mô phỏng có ca kiểm tra dữ kiện và hành vi.

### Đợt 4 — Kiểm soát chất lượng và nguồn

1. Chia cổng kiểm tra theo loại cảnh: cấu trúc/schema, liên kết với mục tiêu và đề cương, công thức và mệnh đề trong Phạm vi công bố của Cổng toán, dữ kiện hình, nguồn tài liệu, khả năng hiển thị và tương tác.
2. Với nội dung AI chưa có nguồn hoặc không chứng minh được, gắn trạng thái chưa kiểm chứng và đưa vào danh sách người tạo/giáo viên phải xem. Không gắn nhãn `verified` cho cả đoạn văn, lời giải hoặc mô phỏng chỉ vì một biểu thức đã đúng.
3. Khôi phục sử dụng Nguồn đã duyệt theo một đợt riêng sau khi hồ sơ nguồn có người thật ký; `reviewed_sources.json` hiện rỗng nên không coi RAG là điều kiện sẵn có.
4. Tách duyệt biên tập của người tạo và Xác nhận chuyên môn của giáo viên; xác nhận có dấu vân tay phiên bản. Nội dung dùng để giảng dạy cần cổng giáo viên; bản tự học phải hiện rõ trạng thái rà soát.

**Hoàn tất khi:** cảnh có lỗi toán đã phát hiện bị chặn; cảnh chưa kiểm chứng có cảnh báo đúng; sửa cảnh thu hồi xác nhận cũ; không tự tạo reviewer hoặc ký thay giáo viên.

### Đợt 5 — Thư viện khóa học, trình bày và xuất

1. Thư viện cho phép tìm, lọc, mở lại, sao chép, sắp bài và quản lý Phiên bản; bảo đảm chủ sở hữu và dữ liệu cũ không bị lẫn.
2. Trình bày chuỗi cảnh theo tiến trình đã duyệt; slide và câu hỏi dùng lại renderer hiện có. Mô phỏng/hình tương tác phải có kiểm tra trước khi trình bày.
3. Giữ PPTX cho phần trình bày được; cảnh tương tác cần gói web/offline hoặc lời dẫn rõ trong PPTX. Chỉ công bố định dạng nào đã thử trên thiết bị thật. Nghỉ hưu thao tác sinh/xuất Kế hoạch bài dạy 5512 theo hợp đồng đã chốt ở đợt 0; bảo toàn tệp cũ đã xuất.

**Hoàn tất khi:** tạo khóa học nhiều bài, đóng/mở lại, trình bày và xuất các loại cảnh được hỗ trợ; bản xuất nêu rõ phần tương tác có/không chạy ngoại tuyến; quyền sở hữu và di trú được kiểm tra.

### Đợt 6 — Đo chi phí và mở rộng có điều kiện

1. Hiển thị trước số bài/cảnh/lượt AI ước tính; người dùng chọn phạm vi cần tạo và giới hạn ngân sách cho một lượt. Dừng trước lượt gọi kế tiếp khi vượt ngân sách; giữ kết quả đã duyệt.
2. Đo theo từng cảnh và mỗi Bài học được duyệt: số lượt gọi, token/chi phí nhà cung cấp (nếu có giá), thời gian chờ, tỉ lệ lỗi, số lần tạo lại, số cảnh bỏ và thời gian người tạo/giáo viên sửa. So sánh với đường cơ sở đợt 0; không tuyên bố tiết kiệm nếu chưa đo.
3. Chỉ mở rộng loại cảnh (ví dụ PBL, thuyết minh bằng giọng nói, AI teacher) khi có ca sư phạm cụ thể, ngân sách và bằng chứng chất lượng. Tránh thêm mọi loại cảnh cùng một đợt.

**Hoàn tất khi:** báo cáo cho ba ca đối chiếu thể hiện chất lượng, thời gian và tổng chi phí tạo một Bài học/Khóa học được duyệt; chủ dự án quyết định loại cảnh tiếp theo dựa trên số liệu.

## 6. Ngân sách và tính ổn định

Chi phí sản xuất một Khóa học gồm **AI + tài sản ảnh/mô phỏng + lưu/xuất + công sửa và duyệt của con người**. Bảng giá model và hạn mức thay đổi, nên ngân sách phải dùng cấu hình giá cập nhật thay vì hằng số viết cứng. Giao diện hiển thị ước tính và mức đã tiêu; chi phí chưa đo được phải ghi `chưa xác định`.

Tạo một cảnh theo chuỗi: chuẩn bị đầu vào đã duyệt → kiểm tra ngân sách → gọi đúng loại tác vụ → kiểm tra đầu ra → lưu bản nháp và số liệu → người tạo sửa/duyệt. Có giới hạn lượt thử và thời gian; lỗi provider/quota được phân loại, cho phép thử lại cảnh đó. Dùng dấu vân tay để tái sử dụng cảnh **chỉ khi** đầu vào, nguồn, dữ kiện và phiên bản phép kiểm khớp; không tái sử dụng xác nhận chuyên môn sai phiên bản. Không suy luận rằng bỏ 45 phút tự nó giải quyết lỗi provider hay lỗi thiếu nguồn.

## 7. Danh mục tác động và đường nghỉ hưu 5512

- **Backend:** `schemas/workbench_outline.py`, `schemas/workbench_slides.py`, `services/generation/workbench_outline.py`, `workbench_slides.py`, `workbench_lesson_plan.py`, `services/quality/*`, `api/routes/presentation.py`, `quality.py`, `exports.py`, `tests/fixtures/api_contract.json`. Kiểm kê thêm các luồng `lesson_plan.py` và export DOCX/ZIP trước khi quyết định endpoint nào nghỉ hưu hay chỉ đọc dữ liệu cũ.
- **Frontend:** `shared/storage/lessonProject.js`, `projectStore.js`, `features/workbench/Workbench.jsx`, `OutlineRequest.jsx`, `workbenchActions.js`, màn trình bày, các tệp nhập/xuất. Bỏ đồng hồ 45 phút, nút Kế hoạch bài dạy 5512 và thông điệp tương ứng trong luồng mới.
- **Tài liệu:** `GLOSSARY.md`, ADR 0002 và ADR mới, `AGENTS.md`, `PROGRESS.md`, sơ đồ kiến trúc và hướng dẫn sử dụng. Những mô tả 5512/45 phút là trạng thái cũ cần cập nhật cùng PR sản phẩm, không xóa lịch sử nghiệm thu.
- **Tương thích:** phân biệt dữ liệu v2/v3 với định dạng mới; bản cũ giữ nguyên và có bản chuyển đổi mới. API cũ nghỉ hưu theo quy trình hợp đồng đã chốt, trả thông báo rõ ràng thay vì âm thầm đổi nghĩa. DOCX 5512 đã xuất vẫn là tệp của người dùng; không có thao tác xóa hay chuyển đổi hàng loạt tự động.

## 8. Kiểm thử và nghiệm thu

| Nhóm | Ca bắt buộc | Bằng chứng |
|---|---|---|
| Đề cương | Một bài 15 phút, một bài không đặt thời lượng, khóa học nhiều bài; thay đổi mục tiêu và thứ tự | Contract backend, test frontend, ảnh/chụp luồng E2E |
| Di trú | v2/v3, bài có slide sửa tay, hình đã xác nhận, token cũ, dữ liệu hỏng, quota và nhiều tab | Bản sao dữ liệu thật ẩn danh, báo cáo không mất bản gốc |
| Tạo cảnh | Tạo riêng từng loại, tạo lại một cảnh, hủy/chạy lại, provider hết hạn mức, đầu ra AI sai schema | Test service/API/E2E, log mã lỗi và số lượt gọi |
| Toán và nguồn | Mệnh đề đúng/sai/ngoài phạm vi, hình sai dữ kiện, nội dung thiếu nguồn, nguồn hết hiệu lực | Test Cổng toán và hồ sơ rà soát thật; không gắn `verified` ngoài phạm vi |
| Duyệt và xuất | Sửa cảnh thu hồi token, trình bày chỉ hình đủ điều kiện, PPTX/gói web mở được | Test tự động cùng biên bản giáo viên/thiết bị thật |
| Chi phí | Cùng ba ca đường cơ sở; ghi token, số lần thử lại, thời gian sửa và chi phí mỗi bài được duyệt | Báo cáo theo phiên bản mã, giá cấu hình và đầu vào |

Không đánh dấu M1–M5 hoặc cổng người thật là PASS bằng test tự động. Các bằng chứng còn **MISSING** tiếp tục theo `project-management/PROGRESS.md` và hồ sơ nghiệm thu hiện hành cho đến khi chủ dự án chốt tiêu chí bàn giao mới.

## 9. Thứ tự ưu tiên và quyết định còn cần chốt

**MVP:** đợt 0–3 với Bài học đơn lẻ và khóa học gồm nhiều Bài học, dùng slide + câu hỏi + hình Toán tương tác đã có; chưa có AI teacher, PBL, mã mô phỏng tùy ý hoặc hạ tầng đa người dùng. Đợt 4 là điều kiện trước khi dùng nội dung để giảng dạy; đợt 5–6 hoàn thiện thư viện/xuất và đo hiệu quả.

Chủ dự án cần quyết định trước PR triển khai tương ứng: (a) phạm vi môn học ban đầu có giữ Toán 12 hay mở rộng ngay; (b) lưu thư viện chỉ trên máy hay bền vững trên server; (c) loại cảnh mô phỏng đầu tiên; (d) định dạng xuất cho cảnh tương tác; (e) cách nghỉ hưu chính xác các endpoint 5512. Chọn từng điểm trước khi động vào schema/API/giới hạn đã khóa. Không lấy việc thiếu quyết định ở đợt sau làm lý do dừng công việc đặc tả hoặc đo đường cơ sở ở đợt đầu.
