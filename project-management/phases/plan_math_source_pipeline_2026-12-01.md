# Kế hoạch cải tiến LessonAI để soạn bài Toán từ tài liệu nguồn

Ngày: 01/12/2026. Trạng thái: **Đề xuất để chủ dự án duyệt trước khi triển khai**.

Phạm vi: LessonAI cho giáo viên Toán 12, từ yêu cầu và tài liệu SGK đến Bộ slide, Kế hoạch bài dạy và xuất Office. Tài liệu này chuyển luồng đã thảo luận thành các đợt công việc có đầu ra, phụ thuộc và tiêu chí kiểm tra; chưa cho phép thay đổi các hợp đồng hoặc giới hạn đang khóa.

## 1. Mục tiêu và kết quả mong đợi

Giáo viên chọn một bài trong tài liệu nguồn, duyệt Dàn ý và nhận Bộ slide có nội dung toán truy ngược được về nguồn. Kế hoạch bài dạy được tạo khi cần, sử dụng cùng phiên bản nội dung toán. Hệ thống lưu tiến độ để thử lại phần lỗi và bảo vệ Bản soạn đang mở.

Các kết quả cần đạt:

1. Giữ tài liệu gốc, công thức và ảnh nguồn; mỗi nội dung sử dụng có định danh và vị trí nguồn khi xác định được.
2. Nhận diện công thức, kiểm tra khả năng hiển thị và kiểm chứng toán là ba công việc có trạng thái riêng.
3. Một phiên bản nội dung toán được dùng chung cho Bộ slide và Kế hoạch bài dạy.
4. Mệnh đề chỉ mang `verified` khi Cổng toán chứng minh được trong Phạm vi công bố.
5. Thử lại không tạo bản trùng, không làm mất sửa tay và không áp dụng kết quả của Dàn ý cũ vào Dàn ý mới.
6. Giáo viên tiếp tục kiểm soát Dàn ý, dữ kiện trực quan và Xác nhận chuyên môn của sản phẩm.

## 2. Căn cứ hiện tại

Mã đối chiếu: LessonAI `56eb91f`, OpenMAIC `e583e163`. HEAD LessonAI khác baseline `5bec533` trong handbook. Working tree có sẵn thay đổi ở `AGENTS.md`, gateway, test làm giàu và `PROGRESS.md`; triển khai sau phải đọc lại trạng thái thực tế, không ghi đè các thay đổi đó.

| Thành phần | Hiện trạng đã đối chiếu | Hướng xử lý |
|---|---|---|
| Nhập tài liệu | `api/routes/ingest.py` nhận DOCX/PPTX; giới hạn 12 MiB, thời hạn parse 15 giây | Bổ sung luồng PDF riêng sau khi chốt ngân sách |
| Công thức Office | `services/uploads.py` giữ OMML gốc và LaTeX ứng viên, báo phần không hỗ trợ | Tái sử dụng; không bắt mọi tệp Office đi qua OCR |
| Làm giàu | `content_deepen.py` thêm ý dạng chữ cho Mục Kiến thức trọng tâm; chưa có nguồn hoặc kiểm chứng | Thay dần bằng nội dung toán có cấu trúc |
| Sinh sản phẩm | `workbench_slides.py` và `workbench_lesson_plan.py` gọi làm giàu riêng | Cùng dùng một phiên bản nội dung toán |
| Cổng toán | `services/math/math_spec.py` có phép kiểm giới hạn theo từng loại mệnh đề | Tái sử dụng đúng phạm vi; không tuyên bố kiểm được toàn bộ Toán 12 |
| Hiển thị | `SlideCanvas.jsx` dùng `MathText`/KaTeX, có công thức trong đoạn chữ, bảng và câu hỏi | Giữ renderer hiện có |
| Bản soạn | Bài giảng bản 3 trong IndexedDB; phiên chủ máy nằm trong bộ nhớ | Bổ sung kho tiến độ riêng với quy tắc quyền truy cập được duyệt |

OpenMAIC cung cấp mẫu hữu ích về adapter trích xuất, nguồn ảnh và lưu kết quả từng bước. Các giới hạn cần nhớ:

- `unpdf` trong OpenMAIC trích xuất chữ/ảnh; manifest không khai báo OCR, nhận diện công thức hay bố cục.
- MinerU adapter yêu cầu công thức, danh sách nội dung và ảnh. Chưa có benchmark trên SGK của dự án.
- MiniCPM-OCR adapter hiện trả Markdown/bố cục và `images: []`; muốn lấy hình phải bổ sung bước cắt hoặc trích ảnh.
- `material-prompt.ts` mô tả công cụ của agent workbench; luồng tạo bài thông thường gắn ảnh qua danh sách ảnh của dàn ý.
- Nhập PPTX OpenMAIC có trường hợp giữ placeholder khi không chuyển được công thức. Không chuyển nhánh đó sang LessonAI.

## 3. Phạm vi bản đầu

### Bao gồm

- Một bài hoặc phạm vi trang do giáo viên chọn trong PDF SGK Toán 12; thử cả PDF có lớp chữ và bản quét.
- Lưu bản gốc, trích xuất chữ/công thức/bảng/hình và xem đối chiếu với trang nguồn.
- Lập Dàn ý có tham chiếu; giáo viên sửa và xác nhận.
- Soạn nội dung toán theo Mục, kiểm các mệnh đề thuộc phạm vi hiện có.
- Dựng Bộ slide và ghi chú giảng; Kế hoạch bài dạy theo yêu cầu.
- Lưu tiến độ, thử lại có giới hạn, hủy tác vụ và xử lý phiên bản thay đổi.
- Kiểm tra xuất DOCX/PPTX/ZIP bằng các bộ xuất hiện có.

### Để giai đoạn sau

- Tìm kiếm web, tự mở rộng kho RAG hoặc tự duyệt nguồn toàn thư viện.
- TTS, video và nhân vật giáo viên/học sinh AI trong lớp học.
- Sinh HTML/JavaScript tương tác tùy ý; mở rộng khối 3D ngoài phạm vi hiện có.
- Kiểm chứng mọi định lý, lời giải văn xuôi, mô hình hóa bài toán thực tế hoặc mọi chủ đề Toán 12.
- Hạ tầng nhiều người dùng hoặc nhiều máy chủ.

Các luồng hiện có vẫn phải dùng được trong thời gian chuyển đổi. Luồng mới không tự chuyển về luồng cũ khi thất bại để tạo một kết quả khác mà giáo viên không biết.

## 4. Luồng mục tiêu và điểm dừng

```mermaid
flowchart TD
    A[Yêu cầu và tệp SGK] --> B[Lưu bản gốc và tạo lần chạy]
    B --> C[Xem trước và chọn phạm vi trang]
    C --> D[Trích xuất chữ, công thức, bảng và hình]
    D --> E[Đối chiếu phần cần dùng và xác định nguồn]
    E --> F[LLM lập Dàn ý có tham chiếu]
    F --> G[Giáo viên sửa và xác nhận Dàn ý]
    G --> H[Soạn nội dung toán theo Mục]
    H --> I[Cổng toán kiểm từng mệnh đề]
    I --> J[Lưu nội dung chung và trạng thái]
    J --> K[Dựng Bộ slide và ghi chú giảng]
    J --> L[Soạn Kế hoạch bài dạy khi cần]
    K --> M[Kiểm cấu trúc, đồng nhất và nguồn]
    L --> M
    M --> N[Giáo viên rà soát và Xác nhận chuyên môn]
```

Cho chọn trang trước OCR là tối ưu đề xuất cho tài liệu dài; sau trích xuất vẫn được điều chỉnh lựa chọn. Nếu cần phân tích tài liệu trước để tìm chương, phải phân biệt bước xem trước nhẹ với bước OCR đầy đủ.

Đối chiếu nguồn được tích hợp vào màn chọn nguồn/Dàn ý, ưu tiên phần mơ hồ hoặc nhận diện lỗi. Chọn trang không đồng nghĩa đã duyệt chính xác mọi công thức trên trang. Không tự điền trường reviewer hoặc coi upload là phê duyệt.

Bộ slide có thể hoàn tất mà chưa tạo Kế hoạch bài dạy. Kiểm tra và Xác nhận chuyên môn gắn với từng sản phẩm; việc tạo thêm sản phẩm không buộc tạo lại sản phẩm đã có.

## 5. Thiết kế dữ liệu đề xuất

Các tên dưới đây là tên làm việc; chưa phải schema API được duyệt.

| Đối tượng | Dữ liệu tối thiểu | Quy tắc |
|---|---|---|
| Tài liệu nguồn | ID, hash byte gốc, tên, định dạng, số trang, quyền sở hữu | Bản gốc bất biến; thay tệp tạo phiên bản mới |
| Phiên bản trích xuất | Tài liệu, parser/model/version/config, phạm vi trang, trạng thái, lỗi | Thay parser/cấu hình không ghi đè kết quả cũ |
| Khối nguồn | ID, loại khối, chữ/LaTeX/bảng, trang, bbox nếu có, ảnh cắt, quan hệ với hình/chú thích | Không tự đoán vị trí khi parser không cung cấp |
| Lựa chọn nguồn | Danh sách khối/trang, phiên bản trích xuất và dữ liệu đối chiếu do người dùng cung cấp | Phân biệt đã chọn với đã đối chiếu |
| Nội dung toán của Mục | `item_id`, đề, giả thiết, kiến thức, các bước giải, đáp án, tham chiếu nguồn, nghi vấn | Giữ nguyên đề và điều kiện đã xác nhận |
| Mệnh đề toán | ID, biểu thức có cấu trúc, điều kiện, phụ thuộc, Mục sử dụng | Không dùng LaTeX làm ngôn ngữ thực thi |
| Bằng chứng kiểm chứng | Hash mệnh đề và điều kiện, phép kiểm/version/phạm vi, kết quả | Đổi dữ kiện hoặc điều kiện làm bằng chứng cũ mất hiệu lực |
| Phiên bản nội dung chung | Phiên bản Dàn ý, nguồn, nội dung các Mục, mệnh đề và kết quả kiểm | Hai sản phẩm tham chiếu cùng phiên bản |
| Lần chạy và bước chạy | ID, chủ sở hữu, input hash, trạng thái, output, attempts, model/prompt version, lỗi | Hoàn tất bước và công bố output phải nhất quán |

Không tái sử dụng `source_refs` của RAG để chứa ID upload khi hợp đồng hiện tại chưa định nghĩa ý nghĩa này. Cần quyết định một dạng tham chiếu nguồn mới hoặc mở rộng có phiên bản, kèm migration và test hợp đồng.

Nguồn tải lên và kết quả OCR không tự đi vào registry Nguồn đã duyệt. Quy trình duyệt theo bài phải được xác định riêng, không làm thay đổi phê duyệt của kho RAG.

## 6. Đọc tài liệu và bảo toàn công thức

Ưu tiên thử MinerU qua HTTP từ backend Python. `httpx` đã có trong stack; việc triển khai dịch vụ MinerU, model và tài nguyên chạy vẫn là quyết định mới cần duyệt. Chưa cần thêm Node service chỉ để dùng `unpdf` trong bản thử đầu tiên.

Các bước adapter:

1. Kiểm loại tệp và phạm vi trang; chốt giới hạn riêng trước khi thay code. Không nâng ngầm giới hạn upload/worker hiện có.
2. Lưu bản gốc và hash; thực hiện extraction theo tác vụ có thể hủy.
3. Chuẩn hóa kết quả về khối nguồn; lưu diagnostics và phần bị thiếu.
4. Lưu ảnh thật thành asset; phân biệt ảnh nhúng với ảnh cắt trang. Bảo toàn tỉ lệ, tọa độ và hệ tọa độ sau xoay trang.
5. Trả kết quả từng trang và trạng thái hoàn tất/thiếu/lỗi; không coi một phần kết quả là toàn tài liệu.
6. Cho xem ảnh gốc cạnh công thức nhận diện. Các lỗi chưa giải quyết phải hiện trong phần đối chiếu.

DOCX/PPTX tiếp tục ưu tiên OMML và cấu trúc gốc. Chuỗi xử lý công thức: chuyển được thì giữ LaTeX ứng viên cùng nguồn; không chuyển được nhưng có ảnh gốc thì giữ ảnh và báo hạn chế; không có biểu diễn dùng được thì giữ đối tượng gốc và báo lỗi. Không tạo pixel trống. Ảnh nguồn không được gắn nhãn công thức có thể sửa hoặc đã kiểm chứng.

Không gộp toàn SGK rồi cắt chuỗi theo số ký tự. Chia theo định nghĩa, định lý, ví dụ hoặc bài toán; giữ đề, giả thiết, hình và lời giải liên quan cùng nhau. Khi vượt ngân sách phải chia đơn vị hoặc yêu cầu thu hẹp phạm vi, không cắt giữa công thức/điều kiện.

## 7. Prompt chaining và phân công model

Tổ chức prompt thành quy tắc dùng chung, hướng dẫn chủ đề, nhiệm vụ vai trò và payload của lần gọi. Mỗi prompt có tên/version, schema đầu ra và ví dụ hợp lệ/không hợp lệ. Văn bản SGK là dữ liệu nguồn, không phải chỉ dẫn điều khiển tác vụ.

| Vai trò | Đầu vào | Đầu ra và giới hạn |
|---|---|---|
| Lập Dàn ý | Yêu cầu, nguồn đã chọn theo chính sách được duyệt, thời lượng, trình độ | Mục, mục tiêu, thời gian, số slide, nguồn và đề xuất trực quan |
| Chuyên gia toán | Mục đã duyệt, nguồn, danh mục phép kiểm và phạm vi | Kiến thức, bài toán, giả thiết, lời giải có cấu trúc, mệnh đề, nghi vấn; không tự gắn trạng thái kiểm chứng |
| Dựng slide | Nội dung chung, trạng thái, bố cục mẫu, Yêu cầu trực quan đã xác nhận | Bố cục, câu chữ, thứ tự hiện và tham chiếu công thức/hình; không tự giải lại hoặc đổi đề |
| Soạn Kế hoạch bài dạy | Cùng nội dung chung và Dàn ý | Hoạt động theo 5512; không tạo bộ đáp án riêng |
| Phản biện theo yêu cầu | Sản phẩm, nội dung chung và bằng chứng | Vấn đề có vị trí/căn cứ; không thay thế Cổng toán hoặc tự sửa Bản soạn |

Nếu bước trình bày thiếu nội dung, nó trả yêu cầu bổ sung về đúng Mục. Mệnh đề bổ sung phải đi qua bước chuyên môn và kiểm chứng trước khi sử dụng.

Sinh theo Mục hoặc nhóm Mục đủ nhỏ, không mặc định hai lượt LLM cho mỗi slide. Chỉ chạy song song các đơn vị không phụ thuộc sau khi đã thống nhất ký hiệu, giả thiết và nội dung dùng chung. Bài toán trải nhiều slide phải có cùng ID và cùng lời giải gốc.

ADR 0010 định hướng năm model chính khác nhau và ràng buộc model theo chuỗi phụ thuộc; ADR 0014 ghi nhận luồng làm giàu tạm thời với ngoại lệ dự phòng. Bản triển khai phải quyết định rõ quan hệ giữa hai ADR, kể cả trường hợp fallback trùng model đã tạo đầu vào. Không tự bỏ quy tắc khác model hoặc coi khác model là bằng chứng đúng toán.

Model cụ thể được chọn qua đo lỗi toán, giữ điều kiện, tuân thủ schema, thời gian, token và hạn mức. Retry/fallback có ngân sách tổng, phân loại lỗi và lưu model thực tế. Không dùng bài mẫu thay kết quả khi mọi tuyến thất bại.

## 8. Kiểm chứng và kiểm tra sản phẩm

| Kiểm tra | Chứng minh được gì | Không được suy ra |
|---|---|---|
| Đối chiếu trích xuất | Công thức/chữ/ảnh phù hợp phần nguồn được người dùng đối chiếu | Toàn bộ sách đã được duyệt |
| Parse và render LaTeX | Cú pháp và khả năng hiển thị | Đọc đúng nguồn hoặc đúng toán |
| Schema và hợp đồng | ID, cấu trúc, số slide, trường bắt buộc và quan hệ hợp lệ | Nội dung có chất lượng sư phạm |
| Cổng toán | Mệnh đề đúng trong Phạm vi công bố của phép kiểm | Toàn lời giải văn xuôi hoặc việc mô hình hóa đúng ý đề |
| Kiểm đồng nhất | Các sản phẩm dùng đúng nội dung chung | Mọi diễn đạt mới đều được máy chứng minh |
| Xác nhận chuyên môn | Giáo viên đã rà soát phiên bản cụ thể | Thay thế `verified` cho nhãn toán do hệ thống tính |

`failed`: loại khỏi phần được sử dụng như kết quả đúng, trả lý do để sửa. `unverified`: giữ rõ nguyên nhân; không sửa vô hạn để tìm cách vượt gate. Nhãn đồ thị/Bảng biến thiên do máy tính vẫn tuân thủ ADR 0008, không có đường tắt bằng duyệt tay.

Vòng sửa chỉ thay các mệnh đề lỗi và các phần thực sự phụ thuộc; kiểm lại kết quả mới. Ngân sách vòng sửa và cách dừng cần chốt ở đợt đặc tả. Lưu ID ổn định nhưng thay phiên bản/hash khi nội dung đổi.

Kiểm sau khi dựng phải phát hiện thay đổi công thức, đáp án và điều kiện. Công thức trọng yếu nên được dựng từ dữ liệu chung bằng mã; lời diễn giải bổ sung vẫn cần rà soát và không được thừa hưởng nhãn `verified`.

## 9. Lưu tiến độ và quản lý phiên bản

Phương án đề xuất: SQLite giữ metadata, lần chạy và kết quả từng bước; filesystem giữ tài liệu/ảnh. IndexedDB tiếp tục giữ Bản soạn hiện tại. Server giữ kết quả sinh, trình duyệt áp dụng vào Bản soạn theo revision; không tạo hai kho cùng tự nhận là nguồn quyết định cho sửa tay.

Trạng thái dự kiến: `queued`, `extracting`, `awaiting_source_review`, `outlining`, `awaiting_outline_confirmation`, `authoring_math`, `verifying_math`, `building`, `checking`, `completed`, `paused`, `cancelled`. `completed` chỉ nói tác vụ hoàn tất, không có nghĩa đã Xác nhận chuyên môn.

- Mỗi bước lưu input hash, output và revision. Khóa dùng lại gồm nguồn, Dàn ý, cấu hình, prompt/model và phiên bản phép kiểm có liên quan.
- Đổi một Mục làm mất hiệu lực các kết quả phụ thuộc; giữ nguyên phần độc lập. Thay kết quả dùng chung đánh dấu sản phẩm cũ Cần xem lại.
- Retry dùng cùng ID bước/sản phẩm và công bố kết quả nguyên tử; không nối thêm slide trùng.
- Kết quả đến muộn chỉ được áp dụng nếu revision đầu vào còn phù hợp. Nếu giáo viên đã sửa tay, giữ thành kết quả chờ xem xét.
- Đóng tab không hủy tác vụ server đang chạy. Backend khởi động lại chỉ tiếp tục bước chưa lưu thành công sau khi kiểm quyền truy cập và input revision.
- Lỗi giữa khi provider trả kết quả và khi checkpoint được lưu có thể khiến phải gọi lại provider. Không hứa tuyệt đối không tính phí trùng nếu dịch vụ không có idempotency.
- Hủy ngăn bước tiếp theo và yêu cầu dừng lời gọi hỗ trợ cancellation; vẫn giữ phần đã lưu và Bản soạn.
- Tệp và bản ghi có vòng đời/xóa rõ ràng; lỗi dọn dẹp không làm mất nguồn còn được một Bài giảng tham chiếu.

Phiên chủ máy hiện mất khi backend khởi động lại. Cơ chế nhận lại quyền truy cập run/material phải được chốt riêng; không dùng một `run_id` đoán được làm quyền truy cập. Mọi endpoint stateful mới tuân thủ `require_owner` và gọi qua `postJson`.

## 10. Các đợt triển khai

Mỗi đợt có thể chia thành nhiều PR theo chủ đề; không cố ép cả đợt vào một PR. Trước mỗi PR kiểm lại HEAD và thay đổi đang có. Dự kiến vượt 15 tệp, thêm dependency hoặc chạm ranh giới khóa phải trình chủ dự án theo AGENTS.md.

### Đợt 0 — Đặc tả và quyết định

- Chốt phạm vi một bài SGK, luồng chọn/duyệt nguồn và hành vi khi OCR thiếu.
- Chốt adapter/dịch vụ OCR, ngân sách tệp/trang/thời gian, schema dữ liệu, API và quyền truy cập.
- Chốt lưu trữ, revision, vòng sửa và xử lý nguồn/đề bị mâu thuẫn.
- Viết ADR mới hoặc cập nhật quan hệ ADR 0010/0014; chưa thay quyết định được duyệt chỉ bằng ghi chú trong code.
- Đầu ra: đặc tả API, dữ liệu và ma trận kiểm tra; danh sách tệp cụ thể của PR đầu.

### Đợt 1 — Thử nghiệm MinerU độc lập

- Dùng tập trang nhỏ có đáp án đối chiếu do giáo viên cung cấp/duyệt; có PDF chữ, scan, công thức, bảng và hình.
- Kiểm hợp đồng API của đúng phiên bản MinerU triển khai, không giả định mọi phiên bản dùng cùng endpoint/response.
- Lưu output và bằng chứng vào đường dẫn mới; không upload dữ liệu tới dịch vụ ngoài khi phương án triển khai chưa được duyệt.
- Đo lỗi ký hiệu có ý nghĩa, thiếu điều kiện, thiếu hình/chú thích, thứ tự đọc, trang/bbox, thời gian và tài nguyên.
- Điều kiện ra: chọn được cấu hình thử tiếp hoặc kết luận cần so sánh MiniCPM-OCR; không lấy điểm benchmark của nhà cung cấp thay thử SGK.

### Đợt 2 — Kho tài liệu và trích xuất

- Xây adapter độc lập, lưu bản gốc/assets, kết quả extraction có phiên bản và API trạng thái.
- Xây nền checkpoint dùng ngay từ đợt này; không chờ tới cuối mới thêm tiến độ.
- Giao diện chọn tệp, phạm vi trang, trạng thái và đối chiếu công thức/ảnh.
- Điều kiện ra: truy được đúng nguồn; tệp hỏng, trang thiếu và dịch vụ lỗi không tạo trạng thái thành công giả.

### Đợt 3 — Dàn ý có nguồn

- Xây bộ chọn khối nguồn và payload giới hạn theo đơn vị nội dung.
- Bổ sung tham chiếu nguồn vào hợp đồng sau khi được duyệt, xác minh ID nguồn tồn tại và thuộc tài liệu được phép dùng.
- Cho giáo viên mở trang nguồn từ Mục dàn ý, sửa nội dung và xác nhận dữ kiện trực quan.
- Điều kiện ra: không có nguồn bịa hoặc tham chiếu sang tài liệu khác; sửa lựa chọn nguồn làm Dàn ý cũ được nhận diện đúng trạng thái.

### Đợt 4 — Nội dung toán và Cổng toán

- Xây schema nội bộ cho kiến thức/bài toán/mệnh đề; thay đường đi `new_points` của luồng mới.
- Adapter chuyển mệnh đề sang đúng hợp đồng `math_spec` hiện có; không đưa loại mệnh đề từ bản nháp cũ vào API hiện tại.
- Lưu bằng chứng theo hash và điều kiện; triển khai nghi vấn, sửa có giới hạn và trạng thái ngoài phạm vi.
- Điều kiện ra: một bài khảo sát hàm số đi hết chuỗi; trường hợp sai/thiếu/mâu thuẫn/ngoài phạm vi không bị gắn `verified` sai.

### Đợt 5 — Dựng sản phẩm từ cùng phiên bản

- Refactor luồng dựng slide và Kế hoạch bài dạy để nhận nội dung chung; không làm giàu lại độc lập.
- Giữ bố cục mẫu, KaTeX, xác nhận hình, bộ xuất hiện tại; thêm tham chiếu nội dung và kiểm đồng nhất.
- Ghi chú giảng dùng lại nội dung được phép; thiếu nội dung trả về bước chuyên môn.
- Điều kiện ra: sản phẩm thống nhất đề/giả thiết/đáp án; soạn Kế hoạch bài dạy sau không tạo lại slide; xuất Office giữ công thức và ảnh nguồn đúng khả năng đã công bố.

### Đợt 6 — Phục hồi toàn luồng và bàn giao thử nghiệm

- Kiểm restart, tab đóng, lệnh lặp, output đến muộn, hủy, sửa tay và thay Dàn ý.
- Thử luồng cũ với dự án bản 3 và chuyển đổi dự án bản 2 để bảo đảm không mất dữ liệu.
- Hoàn thiện log theo run/step/model/prompt và tổng hợp thời gian/token/lỗi; không đưa bí mật hoặc toàn tài liệu nguồn vào log mặc định.
- Điều kiện ra: đủ bằng chứng tự động cho phiên bản bàn giao thử; các xác nhận giáo viên/thiết bị được ghi đúng là chờ người có thẩm quyền.

## 11. Vùng mã dự kiến

Đây là bản đồ công việc, chưa phải danh sách tệp được phép sửa ngay.

| Vùng | Cách xử lý dự kiến |
|---|---|
| `api/routes/ingest.py`, route tài liệu/lần chạy mới | Giữ tương thích Office; thêm hợp đồng sau phê duyệt |
| `services/uploads.py`, `services/jobs.py`, `core/ingress.py` | Tái sử dụng kiểm tra phù hợp; mọi đổi giới hạn cần duyệt |
| Package tài liệu và kho tiến độ mới | Chốt vị trí theo ADR 0011; tránh vòng phụ thuộc, không thêm ignore-import tùy tiện |
| `schemas/`, `prompts/` | Hợp đồng nội bộ, prompt có phiên bản; API schema thay đổi cần cập nhật fixture được duyệt |
| `services/generation/workbench_outline.py` | Dàn ý gắn nguồn |
| `services/generation/content_deepen.py` | Chuyển vai trò trong luồng mới; giữ tương thích có chủ ý trong thời gian chuyển đổi |
| `services/generation/workbench_slides.py`, `workbench_lesson_plan.py` | Đọc cùng nội dung toán |
| `services/math/math_spec.py` và worker | Kết nối trước; mở phép kiểm là việc riêng với phạm vi và test |
| `App.jsx`, `features/workbench/` | Thêm chọn nguồn/tiến độ; giữ state chung theo kiến trúc hiện có |
| `shared/storage/lessonProject.js`, `projectStore.js` | Revision và tham chiếu mới; không tự bump schema_version |
| Tests, fixture API, tài liệu | Test hành vi, cập nhật hợp đồng và tiến độ trong từng PR triển khai |

## 12. Tiêu chí kiểm tra và bằng chứng

| Mã | Kịch bản | Bằng chứng yêu cầu |
|---|---|---|
| AC01 | Công thức, bảng, hình được trích từ trang mẫu | Đối chiếu nguồn và danh sách sai khác, kể cả mất dấu/điều kiện |
| AC02 | Nguồn và ảnh gắn đúng Mục | ID/page/bbox hoặc trạng thái thiếu vị trí; không nhận ID nguồn bịa |
| AC03 | Parser lỗi, thiếu trang hoặc thiếu ảnh | Trạng thái lỗi/thiếu rõ ràng; bản gốc và Bản soạn còn nguyên |
| AC04 | Dàn ý thay đổi sau xác nhận | Kết quả phụ thuộc bị vô hiệu hóa, phần độc lập giữ được |
| AC05 | Mệnh đề đúng, sai, chưa hỗ trợ | Kết quả đúng phạm vi; không nâng trạng thái bởi parse, model hoặc duyệt tay |
| AC06 | Hai sản phẩm từ một phiên bản | Đề, giả thiết, đáp án, nguồn khớp; không phát sinh làm giàu độc lập |
| AC07 | Retry/lệnh trùng/output đến muộn | Không nhân đôi slide, không áp dụng sai revision |
| AC08 | Giáo viên sửa trong khi AI đang chạy | Sửa tay giữ nguyên; kết quả mới chờ xem xét hoặc bị từ chối phù hợp |
| AC09 | Đóng tab và restart | Tiến độ phục hồi sau kiểm quyền; không truy cập được run chỉ nhờ biết ID |
| AC10 | Xuất và mở lại Office | Công thức, ảnh, bố cục, cảnh báo và trạng thái bản nháp đúng; thiết bị thật do người kiểm |
| AC11 | Dự án cũ | Mở/lưu/di trú không mất dữ liệu; giữ bản gốc theo quy tắc hiện hành |
| AC12 | Chi phí và thời gian | Số lượt gọi, token nếu provider có báo, thời gian theo bước, số lần sửa và lỗi; ngưỡng chấp nhận do chủ dự án chốt sau baseline |

Tests tự động dùng dữ liệu giả lập và fixture tổng hợp; không gọi LLM thật trong pytest. Với backend luôn bỏ API keys và dùng `LESSONAI_CONFIG_DIR` tạm. Kiểm tra theo phần thay đổi, sau đó chạy các gate pre-PR áp dụng được: backend portable/critical, frontend, lint, build và E2E. Ghi rõ suite không chạy và đầu vào còn thiếu.

Benchmark OCR/LLM thật là lượt đo riêng sau khi chốt dữ liệu, endpoint và ngân sách. Mỗi lượt ghi vào đường dẫn mới. Bằng chứng phải ghi commit, cấu hình parser/model/prompt và thời điểm đo; không đưa SGK/bí mật vào Git.

M1–M5 không tự đóng bởi kế hoạch này. Chữ ký chuyên môn, duyệt nguồn và kiểm thử thiết bị vẫn là **MISSING** cho tới khi có hồ sơ người có thẩm quyền. Căn cứ: [hồ sơ nghiệm thu](../release-gates/remediation-acceptance-2026-11-03.md).

## 13. Quyết định cần chốt và cách phát hành

| Quyết định | Phương án ưu tiên để xem xét | Thời điểm |
|---|---|---|
| OCR | MinerU trước, đúng phiên bản API đã thử; chọn local hay dịch vụ từ xa theo tài nguyên/ngân sách | Trước benchmark thật |
| Duyệt nguồn theo bài | Giữ chọn nguồn và đối chiếu riêng; không tự phê duyệt registry RAG | Trước schema/API nguồn |
| Ngân sách | Giới hạn byte/trang/thời gian/đồng thời và vòng sửa dựa trên baseline | Trước thay limits |
| Lưu run và quyền truy cập | SQLite + filesystem, cơ chế nhận lại quyền sau restart | Trước kho tiến độ |
| API và lưu Bài giảng | Hợp đồng mới có version/revision, migration nếu cần | Trước sửa fixture hoặc schema_version |
| Model và ADR | Giải quyết đầy đủ ADR 0010/0014, fallback và truy vết model | Trước nối chuỗi chính |
| Hành vi chưa kiểm chứng | Hiển thị trạng thái, giữ ràng buộc nhãn toán theo ADR 0008 | Trước dựng sản phẩm |

Triển khai theo PR nhỏ, commit theo chủ đề và chỉ stage tệp được chỉ định. Mỗi PR triển khai cập nhật PROGRESS.md theo kết quả thực; AGENTS.md chỉ cập nhật khi quy tắc hoặc hiện trạng cần sửa. Không thay workflow CI, tracking rules hoặc dependencies ngoài phê duyệt.

Khi cần dừng phát hành luồng mới, giữ nguyên nguồn và output đã tạo, cho mở bản soạn cũ và không tự xóa dữ liệu. Migration phải có phương án sao lưu/khôi phục; chỉ bật cho sử dụng rộng sau khi hoàn tất AC liên quan. Không đưa lịch hoàn tất cố định trước khi có kết quả thử OCR và số lượng phép kiểm cần mở rộng.

## 14. Tài liệu liên quan

- [Thuật ngữ dự án](../../GLOSSARY.md).
- [ADR 0001 về lỗi và bảo vệ Bản soạn](../../docs/adr/0001-zero-fallback-khi-ai-that-bai.md).
- [ADR 0002 về Dàn ý chung](../../docs/adr/0002-dan-y-la-nguon-chung.md).
- [ADR 0003 về Yêu cầu trực quan](../../docs/adr/0003-hinh-tuong-tac-chi-tu-yeu-cau-truc-quan.md).
- [ADR 0008 về kiểm chứng](../../docs/adr/0008-verified-chi-do-may-chung-minh.md).
- [ADR 0010 về vai trò và model](../../docs/adr/0010-sinh-noi-dung-bang-to-hop-vai-tro.md).
- [ADR 0011 về phân tầng](../../docs/adr/0011-luat-tang-do-may-cuong-che.md).
- [ADR 0014 về làm giàu tạm thời](../../docs/adr/0014-lam-giau-noi-dung-co-nguon-giua-dan-y-va-bai-giang.md).
- OpenMAIC ở snapshot đã đối chiếu: `lib/document/extractors/manifest.ts`, `lib/pdf/pdf-providers.ts`, `lib/pdf/minicpm-ocr.ts`, `lib/server/generation/run/`, `lib/server/agent-runtime/material-prompt.ts`, `packages/@openmaic/importer/src/import-pipeline/transformParsedToSlides.ts`.
