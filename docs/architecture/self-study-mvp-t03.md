# Thiết kế MVP tự học Toán · T03

Chủ dự án đã duyệt thiết kế và hợp đồng qua Q1–Q21 của [T03](https://github.com/nguyennhan18/lesson-plan-generator/issues/65). Căn cứ gồm [đặc tả MVP](https://github.com/nguyennhan18/lesson-plan-generator/issues/62) và [hồ sơ bàn giao](../../project-management/handoffs/t03-self-study-mvp-2026-12-03.md).

## Quyết định đã chốt

- Mỗi Bài học luôn có ID riêng để theo dõi, kể cả khi học độc lập. Khóa học tham chiếu Bài học và giữ thứ tự cùng quan hệ tiên quyết. Đưa một Bài học vào Khóa học hoặc đổi thứ tự giữ nguyên tiến độ nếu nội dung học giữ nguyên. Tạo bản sao có ID mới khi muốn chỉnh riêng cho một Khóa học.
- Dàn ý tự học tổ chức nội dung theo Mục dàn ý tự học. Mỗi Mục có thể sinh nhiều Cảnh. Bài học tự học sử dụng luồng linh hoạt, độc lập với cấu trúc bốn Hoạt động của Công văn 5512. Thời điểm nghỉ đường sinh mới của luồng 5512 còn mở.
- Ngân sách đếm số lượt gọi cho toàn Tác vụ tạo bài, kể cả tác vụ nhiều Bài học. Server tính một lượt khi giữ chỗ trước mỗi lần gửi, gồm lượt đầu, fallback và Retry. Lượt bị nhà cung cấp từ chối bằng 429 được trả lại hạn mức vì AI chưa sinh gì (chủ dự án duyệt 2026-12-24). Khi mất dấu sau giữ chỗ, giữ lượt đã tính và ghi lần gọi là chưa rõ kết quả. Trước khi tạo, giao diện hiện số lượt dự kiến và đề xuất hạn mức bằng hai lần số đó, tối thiểu 4 lượt, để người dùng xác nhận. Khi hết lượt, người dùng nhập số lượt muốn cấp thêm và xác nhận riêng. Server ghi lần cấp vào cùng tác vụ. Trần ban đầu là 100 lượt trên mỗi tác vụ.
- Luồng tự học bỏ bước tự bổ sung kiến thức tự do giữa Dàn ý đã duyệt và lúc dựng nội dung. Cảnh bám Dàn ý đã duyệt và dữ kiện nguồn đã đối chiếu. Nội dung diễn giải do AI tạo mang nhãn bản nháp. Phần phụ thuộc vào công thức hoặc điều kiện nguồn chưa rõ chờ đối chiếu. Câu hỏi chỉ được đưa vào Đánh giá khi có căn cứ kiểm chứng hoặc Xác nhận chuyên môn còn hiệu lực.
- Learn giữ cố định phiên bản nội dung cho đến khi người học chủ động chuyển. Lượt trả lời gắn với ID câu và dấu vân tay nội dung đã học. Phần còn nguyên nội dung có thể dùng lại tiến độ; câu đã sửa bắt đầu tiến độ mới và lịch sử cũ vẫn truy về câu đã làm.
- Khi thu hồi Xác nhận chuyên môn, giữ lựa chọn, thời điểm nộp và căn cứ chấm lịch sử. Nếu không còn căn cứ hợp lệ khác, bỏ câu khỏi tổng điểm hiện hành và giải thích lý do. Chặn phần có lỗi toán đã biết. Câu chỉ thiếu căn cứ vẫn có thể dùng để luyện tập.
- Tham chiếu Ảnh trích nguồn giữ căn cước tài liệu gốc, vị trí slide hoặc trang, và vùng cắt nếu xác định được. Với DOCX, số trang thuộc bản render được giữ. Khi vị trí có nhiều ứng viên, người dùng mở nguồn để chọn. Điều kiện ngoài crop phải được đối chiếu và liên kết với Cảnh trước khi dùng phần phụ thuộc. Phần độc lập vẫn học được.

- Các phần đầu vào còn khớp được áp dụng riêng. Kết quả lệch giữ ở trạng thái Cần xem lại để người học đối chiếu, bỏ, hoặc yêu cầu tạo lại với đầu vào mới. Retry tiếp tục đầu vào đã ghi.
- Chủ dự án cấu hình khóa công khai của giáo viên được phép ký. Phiên Learn chỉ kiểm chữ ký theo danh sách khóa hiện hành và đọc bản ghi thu hồi. Bản sao lưu giữ bằng chứng đi cùng Bài học; khi nhập lại, kiểm hiệu lực bằng cấu hình và bản ghi thu hồi ở nơi nhập.

## Lưu trữ và phục hồi

SQLite cục bộ lưu tác vụ, bước, kết quả từng bước, lượt gọi và liên kết chủ sở hữu. IndexedDB lưu Bài học, Khóa học và lịch sử Learn. Trình duyệt kiểm dấu vân tay đầu vào, ghi kết quả vào IndexedDB rồi mới xác nhận với server. Khi ghi lỗi hoặc mất kết nối, lấy lại kết quả chưa được xác nhận mà không cần gọi AI. Sau xác nhận, có thể dọn nội dung kết quả và giữ trạng thái tác vụ cùng bộ đếm. Người dùng khôi phục Bài học và lịch sử đã mất từ bản sao lưu đã xuất trước đó.

**Khóa học (#81).** IndexedDB `lessonai-self-study` lên version 2: thêm kho `courses` (khóa `course_id`), chỉ cộng thêm, kho `lessons` và hàng đã có giữ nguyên. Khóa học chỉ tham chiếu `lesson_ids` theo thứ tự và `prerequisites` trong cùng Khóa học; từ chối ID trùng/hỏng, Bài học không có trên máy, cạnh ngoài Khóa học, tự tiên quyết và vòng. Ghi compare-and-write theo `revision` như Bài học; xung đột hoặc hết dung lượng giữ bản đã lưu và bản đang mở. Đổi thứ tự hoặc dùng chung một Bài học không ghi Bài học hay lịch sử học. Giao diện: `SelfStudyCourses.jsx` (tạo khóa, thứ tự, bài tiên quyết) và `SelfStudyCourse.jsx` (phạm vi tạo Cảnh, #74); bài tiên quyết chỉ để nhắc, không khóa bài nào. **Sao lưu (#83).** Một tệp `lessonai-self-study` (schema_version 1) mang `courses`, `progress` (vị trí, sự kiện theo phiên bản Bài học) và `attempts` cùng `lessons`; gói cũ thiếu các mảng đó vẫn nhập được và kết quả giữ dạng cũ. Mọi kiểm tra (ID trùng, liên kết hỏng, phiên bản không thuộc Bài học, vòng tiên quyết) chạy trước khi ghi. Nhập không ghi đè: Bài học/Khóa học khác nội dung được báo xung đột và giữ bản trên máy; lịch sử gộp thêm theo ID và giữ vị trí đang học. Thứ tự ghi: Bài học, Khóa học, lịch sử; mỗi bước lặp lại được nên nhập lại cùng tệp sau lỗi sẽ hoàn tất.

**Giới hạn đóng tab (#85).** Learn chỉ ghi "Lịch sử học: đã lưu" sau khi IndexedDB commit (`tx.oncomplete`). Trong lúc đang lưu hoặc còn thao tác chưa lưu (kể cả khi commit lỗi hay đầy bộ nhớ) Learn đăng ký cảnh báo `beforeunload` và nêu số thao tác chưa lưu cùng hệ quả; hết thao tác chưa lưu thì gỡ cảnh báo. Đây chỉ là nỗ lực tối đa: đóng tab đột ngột, trình duyệt hoặc máy sập, hoặc hệ điều hành thu hồi tab không thể chặn. Thao tác chưa commit sẽ mất; mở lại chỉ thấy phần đã commit. Không dùng `localStorage` làm bản đệm.

[Probe SQLite](../../reports/t01-t02-probe-2026-12-03/followup-e7a8905/FINDINGS.md) đã kiểm transaction giữ lượt đồng thời và Retry qua tiến trình mới. Kiểm phục hồi trên SQLite quanh lúc giữ lượt, gửi và lưu kết quả thuộc phạm vi triển khai T05.

Hồ sơ trình duyệt nhận cookie phục hồi riêng, hiệu lực 180 ngày kể từ lần sử dụng thành công gần nhất. Server lưu hash và dùng bằng chứng từ cookie để liên kết phiên owner 24 giờ mới với chủ sở hữu bền. Hai tab cùng hồ sơ thấy cùng tác vụ. Mất cookie, đổi hồ sơ, hết hạn hoặc thu hồi làm mất quyền truy cập tác vụ cũ. ID tác vụ chỉ dùng để tra cứu trong phạm vi đã xác thực. MVP không có chuyển quyền giữa hồ sơ. Worker giữ lease riêng và có thể tiếp tục khi phiên trình duyệt hết hạn.

## Điều khiển tác vụ

| Hành động | Kết quả |
| --- | --- |
| Tạm dừng | Chặn giữ chỗ và bắt đầu lượt gọi mới. Bước đang gọi có thể ghi kết quả nếu lease còn hiệu lực. |
| Hủy | Kết thúc tác vụ và thu hồi quyền ghi của bước đang chạy. Giữ phần đã lưu và lượt đã tính. Loại kết quả về sau mốc hủy. |
| Retry | Tiếp tục bước chưa có kết quả của tác vụ còn phục hồi được. Đối chiếu checkpoint trước và giữ nguyên số lượt đã dùng. |
| Kết nối lại | Đọc trạng thái và kết quả đã lưu của cùng tác vụ. |

## Hợp đồng triển khai

Hợp đồng dữ liệu và API dưới đây được chủ dự án duyệt ở Q19–Q21. Mỗi lát triển khai cập nhật fixture OpenAPI cho các route thực sự đưa vào sản phẩm.

### Dữ liệu và phiên bản

Gói sao lưu JSON mang `format: "lessonai-self-study"` và `schema_version: 1`. Gói chứa `courses`, `lessons`, `lesson_versions`, `progress`, `attempts`, `sources` và `assets: { asset_id, media_type, sha256, data_base64 }[]`. Sao lưu dùng cùng tham chiếu học liệu, giữ bản nguồn và snapshot đã được trích dẫn. (#84) Mỗi phần tử `assets` mang thêm `source_id` (học liệu chỉ có nghĩa trong nguồn của nó); `sources` là bản ghi `Source` đúng như máy chủ trả. Gói chỉ chứa nguồn mà Bài học trích dẫn (khối `source_figure`, đoạn chữ có `source`, `source_refs` của Mục hoặc Cảnh) và còn bản sao trên trình duyệt: tệp gốc, snapshot nếu có, cùng trang và vùng cắt được khối hình trỏ tới. Bản sao nằm trong kho IndexedDB `source_assets` của `lessonai-self-study` (cơ sở dữ liệu bản 3, chỉ thêm kho, không đổi kho cũ; một dòng cho mỗi nguồn, chỉ thêm học liệu, không ghi đè) và được lưu khi người dùng nhập nguồn, gắn hình hoặc thêm đoạn chữ, lúc máy chủ còn tệp. Trình xem mở bản sao trong trình duyệt trước, rồi mới tới máy chủ. Khi nhập: kiểm cấu trúc, ID, trùng, loại nội dung (ảnh PNG/JPEG/GIF/WebP/BMP, PDF, DOCX, PPTX; không nhận SVG), base64, liên kết nguồn-học liệu, sha256 của từng học liệu, tệp gốc so với `content_sha256`, snapshot so với `render_snapshot.sha256`, và hash tệp mà Bài học nói đã trích so với tệp trong gói; bất kỳ lỗi nào thì không ghi gì. Nguồn được ghi trước Bài học trong một giao dịch (hết dung lượng thì chưa ghi gì khác; nhập lại cùng tệp là hoàn tất). Cùng `source_id` khác tệp, hoặc cùng `asset_id` khác byte, là xung đột: giữ bản trên máy và báo. Nguồn được trích dẫn mà gói và máy chưa có (đủ) không làm hỏng gói: kết quả nhập có `sources.missing` (`not_stored` hoặc `incomplete`), và bản tải sao lưu báo nguồn nào chưa kèm được. Gói cũ không có `sources`/`assets` vẫn nhập như trước; `schema_version` vẫn là 1. ID do ứng dụng cấp theo UUID và giữ ổn định khi đổi thứ tự. Các mốc thời gian dùng UTC ISO 8601. Trường trong bảng là bắt buộc trừ trường có `?`. ID tham chiếu phải tồn tại khi nhập; báo lỗi khi trùng ID, liên kết hỏng, hash học liệu lệch hoặc chu trình tiên quyết. Từ chối định dạng/phiên bản chưa hỗ trợ trước khi ghi.

| Kiểu | Trường và quan hệ |
| --- | --- |
| `Course` | `course_id`, `revision`, `title`, `goals: string[]`, `lesson_ids: UUID[]` theo thứ tự, `prerequisites: { lesson_id, requires_lesson_id }[]`. Hai đầu của cạnh thuộc cùng Khóa học. |
| `Lesson` | `lesson_id`, `revision`, `title`, `goals: string[]`, `prerequisite_notes: string[]`, `duration_minutes?: positive int`, `language?: string` (T04 làm rõ: AC01 cho nhập ngôn ngữ; trình độ/kiến thức đầu vào nằm ở `prerequisite_notes`), `active_version_id`, `legacy_origin?: { project_id, schema_version }`. ID có cả trước khi gửi tác vụ đầu tiên. |
| `LessonVersion` | `version_id`, `lesson_id`, `created_at`, `outline_status: draft \| confirmed`, `items: OutlineItem[]`, `scenes: Scene[]`. Phiên bản Learn đã tham chiếu được giữ khi lưu phiên bản kế tiếp. |
| `OutlineItem` | `item_id`, `title`, `points: string[]`, `source_refs: SourceRef[]`, `input_fingerprint`. Trật tự nằm ở mảng của phiên bản. |
| `Scene` | `scene_id`, `item_id`, `title`, `blocks: SceneBlock[]`, `source_refs: SourceRef[]`, `input_fingerprint`, `status: ready \| needs_review \| blocked`, `origin: ai \| manual \| legacy`. `SceneBlock` là union theo `kind` gồm chữ, công thức kèm điều kiện, bảng, ví dụ từng bước, trực quan hiện có, ảnh nguồn và câu hỏi. Dùng schema hình và Cổng toán hiện hành ở các block trực quan. |
| `Question` | `question_id`, `kind: single_choice \| self_check`, `prompt`, `conditions: string[]`, `hints: string[]`, `solution_steps: string[]`, `options?: { option_id, text }[4]`, `answer_option_id?: UUID`, `question_fingerprint`, `evidence: AssessmentEvidence[]`. Hai trường phương án/đáp án bắt buộc cho `single_choice`; tự luận chỉ tự đối chiếu. Câu có lỗi Toán đã phát hiện mang `blocked: true` và `problems: string[]`, không có bằng chứng, không nộp và không chấm trong Learn; Cảnh chứa nó ở `needs_review` và các phần khác vẫn học được (#68). Lỗi đã phát hiện gồm mệnh đề bị Cổng toán chứng minh sai, mệnh đề ngoài Phạm vi công bố (không có phép kiểm hoặc phép kiểm báo ngoài phạm vi) và công thức Cổng toán không đọc được; công thức/hình sai chặn cả Cảnh, lỗi của một câu chỉ chặn câu đó. Cổng toán không chạy được (bận, quá hạn) không phải lỗi: phần đó chỉ `needs_review`/luyện tập. Câu không có mệnh đề kiểm được chỉ thiếu căn cứ và vào Luyện tập. Bằng chứng máy chỉ cấp khi mệnh đề là của chính câu (#70): đề ghi đúng hàm của mệnh đề trong `$...$` (dạng `f(x)=…`, `y=…` hoặc chính biểu thức) và từ khóa đúng loại mệnh đề (ví dụ "đạo hàm"), câu không có điều kiện hay miền riêng (Cổng toán chứng minh trên toàn tập số thực), phương án đúng hiển thị đúng biểu thức đã kiểm, và mọi phương án có mệnh đề cùng hàm, cùng loại. Không khớp thì câu vào Luyện tập, không bị chặn; so khớp bảo thủ, cách viết khác vẫn chỉ mất bằng chứng. Phương án nhiễu đúng nhưng về hàm khác không tính là đáp án thứ hai. Giáo viên duyệt đáp án cấp câu bằng khóa #71 thành bằng chứng `teacher_confirmation`; sửa câu hoặc thu hồi chuyển duyệt đó vào `approval_history` (`confirmed_at`, `revoked_at`, lý do). |
| `LearningProgress` | `lesson_id`, `version_id`, `scene_id`, `step_index: nonnegative int`, `revision`, `events: LearningEvent[]`. Mỗi sự kiện có `event_id`, `question_id`, `question_fingerprint`, `kind: hint_opened \| solution_opened`, `occurred_at` và `hint_index?`. Hình hàm số trong Learn thêm `problem_confirmed` (người học xác nhận hàm, miền, điều kiện; dấu vân tay gồm cả ba) và `machine_checked` (kết quả Cổng toán cho đúng dấu vân tay đó, kèm `checked_on: { domain: ℝ, conditions: '' }`). Cổng toán chỉ chứng minh trên toàn ℝ không điều kiện, nên đề xét trên miền khác (ví dụ [0; 2]) hay có điều kiện thì mọi kết quả, kể cả "sai", hiện là ngoài phạm vi đã kiểm và đề giữ nguyên; xác nhận đề của người học là trạng thái riêng (#73). |
| `AnswerAttempt` | `attempt_id`, `lesson_id`, `version_id`, `scene_id`, `question_id`, `question_fingerprint`, `submitted_at`, `response: { option_id } \| { text }`, `assessment_at_submission: correct \| incorrect \| practice_only`, `evidence_ids: UUID[]`. `evidence_ids` là căn cứ đã chấm lượt đó (bằng chứng còn `valid` lúc nộp). Điểm hiện hành tính lại từ căn cứ còn hiệu lực, lịch sử giữ thời điểm nộp và căn cứ cũ. Learn chỉ hiện mệnh đề máy đã chứng minh sau lượt trả lời đầu hoặc khi mở lời giải, và ghi rõ căn cứ là Cổng toán hay giáo viên (#70). |
| `Source` | `source_id`, `content_sha256`, `format: docx \| pptx \| pdf_text`, `display_name`, `original_asset_id`, `render_snapshot?: { asset_id, sha256, renderer, renderer_version }`. |
| `SourceRef` | `source_id`, `original_sha256`, `locator?: { kind: slide \| page, index: positive int, snapshot_sha256? }`, `crop?: { asset_id, x, y, width, height }`, `condition_locators: Locator[]`, `status: resolved \| needs_location_review \| needs_condition_review \| blocked`. `Locator` dùng cùng cấu trúc vị trí, slide/trang đánh số từ 1; tọa độ crop chuẩn hóa theo bản hiển thị, gốc trên trái; DOCX cần `snapshot_sha256` khi có trang. |
| `AssessmentEvidence` | `evidence_id`, `question_id`, `question_fingerprint`, `issued_at`, `kind: machine_proof \| teacher_confirmation`. Bằng chứng máy gắn phép kiểm, Phạm vi công bố và kết quả. Bản ghi giáo viên có `signer_key_id` và `signature` cho nội dung xác nhận đúng câu. Nơi xác minh lấy khóa từ cấu hình do chủ dự án quản lý và bản ghi thu hồi từ quy trình duyệt. Bản ghi thu hồi tham chiếu `evidence_id`. |

`revision` là số nguyên tăng để chặn ghi đè, độc lập với dấu vân tay. Dấu vân tay dùng SHA-256 trên JSON chuẩn hóa do hệ thống tạo, có phiên bản quy tắc; giữ thứ tự mảng có ý nghĩa. Dấu vân tay đầu vào bao phủ nội dung Mục, phiên bản nguồn và các dữ kiện phụ thuộc. Dấu vân tay câu hỏi bao phủ đề, điều kiện, phương án theo thứ tự, đáp án và lời giải; thứ tự Cảnh trong bài và thứ tự Bài học trong Khóa học không tham gia. Bản sửa Cảnh luôn giữ phần người dùng đã chỉnh cho đến khi họ chọn thay.

Mở và xuất Bài giảng v2/v3 bằng đường tương thích. Chuyển sang tự học tạo bản sao có ID mới, thêm `legacy_origin`, bảo toàn phần sửa tay và báo Cần xem lại cho phần chưa chuyển được. Kiểm tra gói nhập trước khi ghi transaction; nếu xung đột giữa cùng ID và nội dung khác, giữ bản hiện tại cho đến khi người dùng chọn nhập bản sao. Bản sao chuyển đổi cần bằng chứng xác nhận mới.

### Tác vụ, bước và lượt gọi

| Kiểu | Trường bắt buộc trừ trường có `?` |
| --- | --- |
| `TaskInput` | `targets: TaskTarget[]`, `initial_cap: positive int`, `request_id: UUID` dùng chống gửi trùng. `TaskTarget` là union theo `kind` gồm `outline` với `lesson_id`, mục tiêu, bối cảnh người học và `source_facts?` (#82), hoặc `scenes` với `lesson_id`, phiên bản Dàn ý đã xác nhận, Mục đã chọn và dữ kiện nguồn được tham chiếu. |
| `Task` | `task_id`, `revision`, `state`, `pause_reason?`, `targets`, `created_at`, `updated_at`, `budget: { estimated, cap, used, max_cap }`, `steps: Step[]`. Server kiểm lại dự kiến và cap. Trường liên kết chủ sở hữu là nội bộ. |
| `Step` | `step_id`, `lesson_id`, `item_id?`, `kind: outline \| scenes`, `depends_on_step_ids: UUID[]`, `input_fingerprint`, `state`, `result_id?`, `error_code?`. Một bước ghi một đầu ra có thể áp dụng độc lập và kiểm chứng từ đầu vào đã lưu. |
| `StepResult` | `result_id`, `step_id`, `input_fingerprint`, `created_at`, `payload: OutlineItem[] \| Scene[]` theo `kind` của bước. Sau khi xác nhận, trạng thái nhận kết quả là `applied` hoặc `discarded`; tác vụ giữ metadata và có thể dọn payload. |
| `Attempt` nội bộ | `attempt_id`, `step_id`, `provider`, `model`, `kind: initial \| retry \| fallback \| recovery`, `state: reserved \| dispatched \| succeeded \| failed \| unknown`, `reserved_at`, `dispatched_at?`, `finished_at?`, `input_tokens?`, `output_tokens?`, `cost?`. Thiếu dữ liệu giá thì UI ghi chi phí chưa xác định. |

| Trạng thái tác vụ | Điều kiện và chuyển tiếp |
| --- | --- |
| `queued` | Tạo thành công hoặc Retry hợp lệ. Bước đủ điều kiện được claim thì sang `running`. Có thể tạm dừng hoặc hủy. |
| `running` | Có bước đang chạy hoặc còn bước đủ điều kiện. Xong toàn bộ thì `completed`. Lỗi cần người dùng, hết ngân sách hoặc yêu cầu tạm dừng đưa về `paused`. Restart với lease cần đối chiếu đưa về `reconciling`. |
| `reconciling` | Đọc checkpoint và thu hồi lease chết hoặc quá hạn. Giữ bước đã hoàn tất; bước chưa lưu tiếp quản nếu chính sách cho phép, các trường hợp còn lại tạm dừng. Tác vụ đã tạm dừng vẫn giữ yêu cầu dừng qua restart. |
| `paused` | Lý do `user`, `cap_reached`, `provider_error`, `invalid_output`, `recovery_exhausted`, `configuration_error` hoặc `source_changed` (S5.1a, chủ dự án duyệt đổi hợp đồng 2026-12-08: dữ kiện nguồn lưu trong bước không còn khớp nguồn đã lưu khi bước tới lượt chạy; `error_code` của bước là mã từ chối, ví dụ `fact_changed`, `fact_not_reconciled`, `source_outdated`; bước dừng **trước** khi giữ lượt gọi; từ FF2 chỉ bước đó thất bại và tác vụ giữ trạng thái, các bước khác vẫn chạy, và tác vụ chỉ `paused` với `source_changed` khi không còn bước `pending` hay `in_flight` mà còn bước `failed`). Bước đang chạy khi yêu cầu dừng vẫn có thể lưu. Nếu bước cuối lưu thành công, tác vụ hoàn tất. Cấp thêm lượt chỉ đổi ngân sách. Retry hợp lệ đưa về `queued` sau khi giải quyết lý do dừng. Với `source_changed`, Retry kiểm lại dữ kiện của mọi bước chưa xong trước: còn bước không khớp, hoặc chính lượt kiểm gặp lỗi bất ngờ (mã `source_check_failed`, S5.1b), thì `409 source_changed` và tác vụ giữ nguyên (không vòng lặp trên đầu vào cũ); muốn dùng chữ mới thì hủy tác vụ, cập nhật dữ kiện của Mục và tạo yêu cầu mới. |
| `completed`, `cancelled` | Trạng thái cuối. Tác vụ đã hủy vẫn cho truy xuất phần đã lưu trước mốc hủy. |

Bước bắt đầu `pending`, khi claim thì `in_flight`, khi giao dịch checkpoint thành công thì `completed`. Lỗi có kết quả rõ đưa bước về `failed`. Lease mất khi có lượt chưa khép sổ đưa bước về `unknown` và đánh dấu lượt tương ứng `unknown`. Mất lease trước mọi lượt đã giữ chỗ đưa bước về `pending`. Giai đoạn tiếp quản đưa bước chưa hoàn tất về `pending` nếu còn điều kiện. Hủy đánh dấu các bước chưa hoàn tất là `cancelled`; kết quả và lượt của bước đã xong giữ nguyên.

Một transaction kiểm tác vụ, bước, quyền lease, thứ tự thử và cap rồi giữ chỗ trước khi gửi. Ngay trước khi giao cho adapter, server giành quyền gửi bằng chuyển `reserved → dispatched` có điều kiện. Chuyển trạng thái tạm dừng/hủy chặn quyền gửi mới sau điểm này; lượt đã được giao cho adapter có thể đã đi tới nhà cung cấp. Không giữ transaction trong lúc gọi mạng. Ghi kết quả và chốt lần gọi trong cùng giao dịch còn đúng lease token. PID chết hoặc hết lease cho phép đối chiếu; worker cũ hết quyền ghi kể cả khi còn sống. Hạn lease được so với đồng hồ ngay tại mỗi biên giữ chỗ, gửi, ghi kết quả và heartbeat, không chờ lượt đối chiếu: lease đã hết hạn không được gia hạn, không gửi lượt mới và không ghi kết quả (#67). Kết quả bước là đầu vào cho bước phụ thuộc; chỉ dọn payload đã xác nhận sau khi các bước phụ thuộc đã có đầu vào checkpoint đủ để phục hồi.

T05 dùng SQLite local, có transaction ngắn, migration có phiên bản và bản sao SQLite nhất quán trước nâng cấp. Nếu migration lỗi, không mở tác vụ trên schema dở dang. `SQLITE_BUSY` được thử lại có giới hạn trước khi trả lỗi bận. Chưa có transaction giữ lượt hợp lệ thì không gọi adapter. Lỗi ghi checkpoint giữ tình trạng chưa rõ để đối chiếu. Kiểm PID chết, lease hết hạn, gửi muộn, hai worker tranh bước và crash tại ba mốc trước giữ chỗ, sau giữ chỗ và trước/sau commit kết quả.

Hạn mức đề xuất là `min(max(2 × estimated, 4), 100)` (tối thiểu 4 do chủ dự án duyệt 2026-12-23: một bước có thể cần đủ 4 lượt); người dùng xác nhận trước tạo và cấp thêm bằng hành động riêng. Nếu riêng kế hoạch lượt đầu đã vượt trần, yêu cầu giảm phạm vi trước khi tạo. Giữ lượt không rõ kết quả. Một bước tối đa một lần tự retry, một fallback đã cấu hình và một lần tự tiếp quản do mất lease cho mỗi lần chạy; các bộ đếm lưu qua restart. Retry do người dùng bắt đầu lần chạy mới cho bước chưa xong và giữ nguyên sổ lượt của tác vụ. Lỗi cấu hình tạm dừng. **Đầu ra sai (chủ dự án duyệt 2026-12-24):** hỏi lại ngay đúng một lần trên route đầu nếu cap còn lượt và chưa dùng lượt retry cho 503/hết giờ, cả hai lượt đều tính; vẫn sai thì tạm dừng `invalid_output`, không sang fallback. **429 (cùng quyết định):** lần gọi vẫn ghi `failed` trong `Attempt` nhưng `used` giảm 1; lần gọi đã bị đối chiếu thành `unknown` thì vẫn tính. Trên route đầu, 429 và đầu ra sai mỗi loại có một lượt retry riêng, nên bộ đếm `retries_used` có thể tới 2; một bước vẫn tính tối đa 4 lượt và gửi tối đa 5 lần. Bước hoàn tất giữ nguyên khi Retry. **Backoff 429 (#88):** retry cùng route chờ `min(Retry-After, 30 s)` (đọc từ header, `retryDelay` của Gemini hoặc thông báo Groq; không có thì 5 s) và chỉ với 429; chờ không tiêu lượt, lượt bị 429 cũng không, và dừng khi hủy, tạm dừng hoặc mất lease. `Retry-After` lớn hơn 30 s thì bỏ retry (không gọi sớm hơn nhà cung cấp yêu cầu): chuyển fallback nếu còn, không thì tạm dừng `provider_error`. Fallback không chờ; sau fallback không retry lại route cũ. **Fallback quá tải (chủ dự án duyệt 2026-12-23, mở rộng #88):** route fallback trả 503/504 hoặc hết giờ thì được gọi thêm đúng một lần sau 5 s, nếu cap còn lượt; lượt này ghi `kind: fallback`, tính vào `used` và `fallbacks_used`. Một bước vì vậy tính tối đa 4 lượt gọi mỗi lần chạy, chưa kể tự tiếp quản. 429, đầu ra sai và lỗi khác ở fallback vẫn dừng ngay; route đầu với 503/timeout vẫn retry ngay, không chờ.

### Quyền dựng hình tự học (#80 / #89)

Chủ dự án duyệt phạm vi API này ngày 2026-12-04. Đây là quyền dựng hình từ
nội dung cục bộ, không phải Xác nhận chuyên môn hoặc bằng chứng chấm điểm.
Không thay xác nhận `visual_confirmation` của Bàn làm việc.

Hai POST dưới `/api/v1/self-study/visuals` đều dùng `require_durable_owner`,
không nhận owner trong body và không tự enroll:

| Path | Request | Response |
| --- | --- | --- |
| `/authorize` | `lesson_id, version_id, scene_id, block_index, content_fingerprint, scene` | `render_token, content_fingerprint` |
| `/render` | Cùng nội dung trên, `render_token`, `viewport?: {x_min, x_max}` | `kind, content_fingerprint, block_index, data` |

`scene` là snapshot `{title, stage, blocks, status}`, không gửi toàn bản ghi IndexedDB.
Dấu vân tay tuân theo `sceneFingerprint` rules 1: title, stage và blocks;
question bỏ evidence/approval_history. ID bài/phiên bản/Cảnh và chỉ số block nằm
trong phạm vi token cùng owner; fingerprint Cảnh bao phủ cả spec hình.
Server tính lại hash, kiểm lại cổng lỗi cấp Cảnh và từ chối status blocked cả lúc
cấp quyền lẫn lúc render. Lỗi riêng một câu hỏi không chặn hình độc lập; render
không trả bằng chứng cho câu đó. Không tin nhãn ready/verified do client gửi.

Token ký bằng hạ tầng khóa máy hiện có nhưng purpose riêng `self_study_render`.
Không dùng ở API Bàn làm việc, xác minh chữ ký Ed25519 hoặc assessment.
Không tự hết hạn theo thời gian; mất/thay khóa, owner hết hạn/thu hồi, sai nội dung,
ID hoặc block đều phải yêu cầu quyền mới sau khi giải quyết nguyên nhân.
Token chỉ gắn request đã kiểm với owner hiện hành, không chứng minh người đó sở hữu
một bản ghi IndexedDB (server không giữ bản soạn); không có kho owner hay nội dung mới.

Graph dùng worker lấy mẫu hiện có và điểm đặc biệt qua Cổng toán; nhận
`expression`, `domain` rỗng/không có, `x_min/x_max` tùy chọn, mặc định cửa sổ
[-5, 5]. Cửa sổ là khung nhìn, không phải giả thiết miền xác định. Miền giới hạn
do người dùng khai báo và trường graph/BBT chưa hỗ trợ trả lỗi rõ, không bị bỏ qua.
BBT nhận expression và domain rỗng, giữ ba họ hàm và các chứng minh hiện có;
`data.status=verified` chỉ nói về các mệnh đề của bảng, không lan sang Cảnh.
Solid giữ đúng ba khối đã hỗ trợ; Oxyz giữ kiểm suy biến và các loại đối tượng cũ.
`data` giữ cấu trúc của renderer dùng chung cho frontend #90.

Lỗi quyền/hash/chặn hoặc hình ngoài phạm vi trả 409 `visual_needs_review`;
request sai cấu trúc trả 422 theo middleware; lỗi dữ liệu runtime trả
422 `self_study_render_invalid`; worker bận 503 `job_busy`, timeout 504
`job_timeout`, lỗi worker khác 422 theo code của worker. Khóa máy hỏng giữ
503 `signing_key_unavailable`. Envelope detail/code/message/request_id và
X-Request-ID giữ nguyên. Không ghi nội dung/lịch sử, không tạo ảnh thay thế khi lỗi.

Frontend (#90): `SelfStudyVisual.jsx` ghép hình vào Learn ở đúng block/bước; `GraphFigure`, `BbtFigure`,
`SpaceFigure` của Bàn làm việc nhận thêm prop `source` (`{ key, graph(viewport), load() }`) để lấy dữ liệu từ API này thay
cho API xác nhận hình, còn mặc định giữ nguyên. Học viên chỉ nhận hình do máy chủ vẽ: không tính biểu thức bằng JS, không sinh ảnh.

- Mỗi quyền và mỗi phản hồi thuộc một ngữ cảnh `bài|phiên bản|Cảnh|block|dấu vân tay` (`sceneFingerprint` tính lại lúc dùng).
  Ngữ cảnh đổi thì hình được dựng lại từ đầu; phản hồi sai dấu vân tay hoặc `block_index` bị loại. Cảnh `blocked` không vào Learn
  và không gửi yêu cầu. Câu bị chặn riêng vẫn hiện là câu bị chặn.
- Owner bền theo #79: chưa có quyền khôi phục thì hiện lời xin phép và không gửi gì; không tự enroll. `recovery_required` giữa chừng
  hỏi lại theo đúng lối đó.
- Lỗi dựng (mạng, 409 `visual_needs_review`, 422...) hiện thông báo của máy chủ kèm "Thử lại"; không có hình thay thế; Bản soạn, lịch sử và vị trí học giữ nguyên.
- Dựng hình không tạo `confirmation`, không gọi `/visuals/confirm`, `/confirmations` hay `/assessment/verify`, và không đổi nhãn
  bản nháp/chưa duyệt. Kiểm máy T11 (`MachineCheck`) vẫn riêng và nằm dưới hình.
- Giới hạn đã biết: API chỉ nhận khung nhìn theo trục x nên kéo/zoom theo y không gửi sang máy chủ; Cảnh có hơn 12 block bị từ chối (422);
  Cảnh chứa `user_image` hợp lệ (#75) đi qua `gate_scene` như khối trơ (#91): chỉ kiểm byte, MIME và SHA-256, không bằng chứng; ảnh hỏng,
  `source_figure` và loại lạ vẫn chặn. Giới hạn 12 block được giữ; bộ chuyển đổi tách slide dài (#93).

Seam frontend dùng Recorded Fixtures ưu tiên (`self_study_real_llm_2026-12-03.json`, phản hồi `v2-1`: hai đồ thị x², x³),
backend/renderer/Learn thật; BBT, khối đa diện, Oxyz và các ca lỗi dùng dữ liệu giả xác định vì chưa có bản ghi thật.
Offline không phải nghiệm thu chất lượng LLM; Real LLM Evaluation thuộc #76.

### Cảnh di trú trên 12 khối (#93, chủ dự án duyệt 2026-12-05)

Slide có hơn 12 khối thành các Cảnh liền nhau `Tên (k/n)` cùng Mục. Cắt chỉ ở ranh giới nhóm: chú thích đi cùng khối đứng trước.
Nhóm dài hơn 12 buộc cắt và được báo. Giữ thứ tự, nội dung và `legacy_origin`; không bỏ khối; không sửa bản gốc; mọi phần `needs_review`.
Chỉ áp dụng lúc chuyển đổi mới; Bài học đã di trú không bị đổi.

### Ảnh di trú `user_image` (#75, chủ dự án duyệt 2026-12-04)

Một khối `SceneBlock` thêm: `{ kind: "user_image", image: { mime_type: png|jpeg|webp, data_base64, sha256, width, height, alt }, legacy_origin: { schema_version: 2|3, project_id, slide_id, element_id|null, source_path } }`. Chỉ `convertLessonToSelfStudy` tạo khối này; `ScenesDraft`, prompt và công cụ AI không đổi, và không có upload hay URL ảnh mới. Ảnh không thành `source_figure`: Learn gắn nhãn "Ảnh từ Bài giảng cũ — chưa đối chiếu nguồn".

- Giới hạn (`shared/storage/userImage.js`, `LIMITS`): 2 MiB byte giải mã/ảnh; 8 MiB/Bài học tính từng lần xuất hiện ở mọi phiên bản (không dedup); mỗi chiều 1–4096 px; 16 triệu pixel; alt tối đa 1000 ký tự (không tự cắt). Chỉ PNG, JPEG, WebP tĩnh; từ chối SVG, GIF, APNG/WebP động, URL/blob/file, base64 hỏng, MIME không khớp byte, kích thước ghi không khớp header, sai SHA-256. Độ dài base64 kiểm trước khi giải mã. Giữ nguyên byte, không nén, không tải gì từ ngoài.
- Kiểm hai lớp: `normalizeSelfStudyLesson` (đồng bộ: cấu trúc, header, giới hạn, tổng 8 MiB) và `assertUserImages` (SHA-256), chạy khi lưu, tải và nhập, trước mọi ghi. Learn chỉ hiện ảnh qua `displayableImage`; ảnh trình duyệt không giải mã được hiện thông báo thay vì ảnh.
- Ảnh không chuyển được (hỏng, quá giới hạn, vượt 8 MiB) không có pixel thay thế: Cảnh vẫn `needs_review`, báo cáo có `slide_id`, `element_id`, `source_path`, lý do; bản gốc nguyên vẹn. `report.images = { converted, bytes }`.
- v3: phần tử `image` có `src` là data URL, đúng vị trí phần tử gốc. v2: ảnh PNG/JPEG trong `blocks` của slide được `convertLegacyProjectToV3` chuyển thành phần tử `image`, nguồn vẫn ghi theo bản 2 (`source_path` tới khối gốc). Các trường raster thì hàm này bỏ và sắp lại slide theo Hoạt động, nên `previewConversion` cấp `slide_id` cố định cho bản sao trong bộ nhớ rồi `collectV2Images` đặt ảnh về đúng Cảnh. Ngoài `blocks`, chỉ ba trường của `SlideSchema` v2 (`snapshot_3d_base64`, `chart_image_base64`, `formula_image_base64`) được nhận; trường ảnh lạ được báo "chưa nhận diện", không đoán. Mapping này dựa vào schema backend, chưa có Bài giảng v2 thật của giáo viên (AC05 MISSING).
- `sceneFingerprint` bao phủ toàn khối ảnh nên đổi bất kỳ trường nào làm mất hiệu lực xác nhận Cảnh. Không mang token cũ. IndexedDB `lessonai-self-study` giữ version 2 và envelope backup `schema_version: 1`; bản ứng dụng cũ không đảm bảo hiển thị khối này.

### API

Tất cả đường dẫn bên dưới có prefix `/api/v1/self-study`. Chủ sở hữu bền được suy ra trên server từ phiên 24 giờ đã liên kết bằng cookie phục hồi; cookie host-only, `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/self-study`, `Secure` khi dùng HTTPS. Phiên cũ vẫn lấy qua `POST /api/v1/session`. Khởi tạo/thu hồi phục hồi là thao tác POST rõ ràng; phiên còn liên kết mất quyền khi thông tin xác thực hết hạn hoặc bị thu hồi. Hai tab gọi đăng ký trên cùng phiên phải nhận cùng kết quả liên kết. Resource bên ngoài phạm vi owner trả 404.

| Method và path | Request | Response thành công |
| --- | --- | --- |
| `POST /recovery` | `action: enroll \| bind \| revoke`. `enroll` tạo chủ mới với hành động rõ ràng; `bind` dùng cookie có sẵn, refresh 180 ngày khi thành công; `revoke` thu hồi liên kết hiện tại. | `200 { recovery_status }`. Cookie hết hạn hoặc mất trả lỗi khi bind; UI có thể đề nghị bắt đầu mới, không tự gán tác vụ cũ. |
| `POST /tasks/estimate` | `{ targets: TaskTarget[] }` | `200 { estimated, suggested_cap, max_cap }`. Ước lượng theo kế hoạch bước, không tiêu lượt. |
| `POST /tasks` | `TaskInput` | `202 Task`. Cùng owner và `request_id`, cùng nội dung trả về cùng tác vụ. Cùng khóa, nội dung khác trả 409. |
| `GET /tasks` | `cursor?`, `limit?` | `200 { items: Task[], next_cursor? }`. |
| `GET /tasks/{task_id}` | Không có body. | `200 Task`. |
| `POST /tasks/{task_id}/actions` | `{ request_id, expected_revision, action: pause \| retry \| cancel \| grant_calls, additional_calls? }`. Số lượt tăng bắt buộc và dương khi `grant_calls`. | `200 Task`. Khớp khóa gửi trùng trước khi kiểm revision. Revision lệch, chuyển trạng thái sai hoặc vượt cap trả 409. |
| `GET /tasks/{task_id}/results/{result_id}` | Không có body. | `200 StepResult`. Sau khi dọn payload chỉ metadata còn trên tác vụ, route trả 410 kèm mã riêng. |
| `POST /tasks/{task_id}/results/{result_id}/receipt` | `{ disposition: applied \| discarded, input_fingerprint }`. `applied` chỉ gửi sau khi IndexedDB ghi nội dung và dấu nhận cùng transaction. Dấu nhận là một mục của `lesson.applied_results[]` (`task_id`, `step_id`, `result_id`, `input_fingerprint`, `applied_at`) trong chính bản ghi Bài học; mở lại thấy dấu thì chỉ gửi lại biên nhận, không ghi lại nội dung. Kết quả có Mục đã đổi nội dung, đã mất hoặc Dàn ý nháp đã có Mục thì ở trạng thái Cần xem lại, chỉ phần còn khớp được áp dụng (#78). | `200 { disposition }`. Gửi trùng cùng disposition trả cùng kết quả; khác trả 409. |
| `POST /sources` | Multipart `file`, nhận DOCX/PPTX/PDF có lớp chữ trong giới hạn upload hiện hành. | `201 { source: Source, references: SourceRef[] }`. Không dùng OCR. |
| `GET /sources/{source_id}/assets/{asset_id}` | Không có body. | `200` với byte học liệu của đúng nguồn và loại nội dung tương ứng. |
| `POST /sources/{source_id}/resolve` | `{ request_id, original_sha256, reference: SourceRef, candidate_id?, conditions_confirmed? }` | `200 SourceRef` sau khi server đối chiếu căn cước nguồn và tính hợp lệ của vị trí được chọn. Với `candidate_id` (#72) server chỉ nhận ứng viên do chính nó đưa ra cho hình này: cùng `original_sha256`, cùng bản render, chưa gắn cho hình khác; vị trí, vùng và vùng cắt do server dựng từ bản render đã lưu, mọi toạ độ client gửi bị bỏ qua. Chọn vị trí không bao giờ tự thành `resolved`: cần `conditions_confirmed` hoặc liên kết điều kiện. |
| `POST /assessment/verify` | `{ evidence: AssessmentEvidence[], question_fingerprint, question? }`, gồm phần bằng chứng được máy tạo hoặc chữ ký giáo viên để xác minh. `question` (FF1.2) là nội dung câu đúng các trường đã tạo vân tay: `prompt` (1–2000), `conditions` (≤ 8), `options` (≤ 4, `option_id` ≤ 40, `text` 1–500) hoặc `null`, `answer_option_id` (≤ 40) hoặc `null`, `solution_steps` (≤ 12); trường lạ bị `422`. Bằng chứng máy không có `question`, hoặc có `question` mà vân tay không khớp, trả `unknown`; chữ ký giáo viên không dùng `question`. | `200 { evidence: { evidence_id, status: valid \| revoked \| unknown }[] }`. Chỉ trả `valid` sau kiểm chữ ký hoặc kiểm lại bằng Cổng toán. Bản ghi giáo viên `valid` khi `signature` là mã `POST /confirmations` trả cho đúng câu, đúng `question_fingerprint` và `evidence_id`, khóa còn trong danh sách; `revoked` khi giáo viên đã thu hồi. Bằng chứng máy còn phải qua `binding_problem` và quy tắc phương án nhiễu của lúc dựng Cảnh trên chính nội dung đã gửi (đề, điều kiện, đáp án hiển thị, đại lượng): không đạt thì `unknown`, một phương án nhiễu được chứng minh đúng thì `revoked`. UI thiếu bằng chứng còn hiệu lực thì đưa về Luyện tập. |
| `POST /confirmations` | `{ scope: scene \| question, lesson_id, version_id, subject_id, content_fingerprint }`. Cần phiên owner (`Depends(require_owner)`) và một khóa giáo viên trong danh sách, chưa gỡ, được phép ký `scope` đó, có khóa bí mật trên máy (#71). | `200 { evidence_id, confirmed_at, signer_key_id, token }`. `token` là bản ghi đã ký Ed25519. Không có khóa phù hợp trả 403 `teacher_key_unavailable`. |
| `POST /confirmations/verify` | `{ items: { token, scope, subject_id, content_fingerprint }[] }`, tối đa 50. | `200 { items: { subject_id, status: valid \| invalid \| key_not_listed \| revoked, key_id?, revoked_at?, reason? }[] }`. Đọc lại danh sách khóa và bản ghi thu hồi ở mỗi lần kiểm. Mã HMAC cũ trước #71 là `invalid`, lý do "cần ký lại bằng khóa giáo viên". |
| `POST /confirmations/{evidence_id}/revoke` | `{ token, reason }`. Cần phiên owner và khóa bí mật đã ký bản ghi đó trên máy. | `200 { evidence_id, key_id, revoked_at, reason }`. Chỉ ghi thêm; thu hồi lần nữa trả bản ghi đầu. `evidence_id` không khớp mã trả 422 `invalid_request`; máy không giữ khóa đã ký trả 403 `teacher_key_unavailable`. |
| `GET /confirmations/keys` | Không có body; cần phiên owner. | `200 { keys: { key_id, label, scopes, status: active \| removed, can_sign, added_at?, removed_at? }[] }`. Không trả khóa công khai hay khóa bí mật. |

Các lỗi giữ `detail.code`, `detail.message`, `detail.request_id` và `X-Request-ID`. Mã mới dự kiến gồm `recovery_required`, `recovery_unavailable`, `task_conflict`, `cap_reached`, `result_payload_removed`, `source_position_unresolved`, `source_renderer_unavailable`, `teacher_key_unavailable` (403), `teacher_config_unreadable` và `teacher_config_unwritable` (503). Không đưa UUID chủ sở hữu, token hay đường dẫn tệp máy vào phản hồi. Các thao tác có thể lặp do mạng ưu tiên đáp ứng theo khóa idempotency lưu bền. Khóa lưu theo owner và đích thao tác, cùng khóa với payload khác trả 409.

### Khóa giáo viên (#71, ADR 0016)

Xác nhận chuyên môn tự học là chữ ký Ed25519 (`cryptography`), không dùng `signing.key` của máy. Ba tệp nằm trong `config_dir()` (ghi đè bằng `LESSONAI_CONFIG_DIR`), ngoài Git:

- `self_study_teacher_keys.json`: danh sách do chủ dự án quản lý, `{ "version": 1, "keys": [{ "public_key", "label", "scopes": ["scene", "question"], "added_at", "removed_at"? }] }`. `public_key` là base64 của 32 byte khóa công khai. `key_id` luôn là 16 ký tự đầu SHA-256 của khóa công khai; mục ghi `key_id` khác bị bỏ qua. Muốn gỡ khóa, thêm `removed_at`; xác nhận ký bằng khóa đó thành `key_not_listed`. Tệp hỏng trả 503 `teacher_config_unreadable`, không bao giờ coi là "không có khóa".
- `self_study_teacher_signing/<key_id>.pem`: khóa bí mật PKCS#8 của giáo viên, quyền 0600, chỉ trên máy giáo viên. Tạo bằng `PYTHONPATH=app/backend/src app/backend/venv/bin/python scripts/self_study/teacher_key.py --label "Cô A"`; lệnh in mục JSON cho chủ dự án và không tự sửa danh sách.
- `self_study_revocations.json`: bản ghi thu hồi chỉ ghi thêm, `{ evidence_id, key_id, revoked_at, reason }`.

Bản ghi đã ký gồm `method`, `scope`, `lesson_id`, `version_id`, `subject_id`, `content_fingerprint`, `evidence_id`, `confirmed_at`, `key_id`. Trình soạn và Learn đều kiểm lại mã với máy chủ: nhãn "đã duyệt" chỉ hiện khi kết quả là `valid`. Bài học giữ `confirmation_history` (`confirmed_at`, `revoked_at`, lý do: nội dung đổi, Cảnh tạo lại, giáo viên thu hồi, có xác nhận mới thay thế). Lượt trả lời đã nộp giữ `assessment_at_submission` và `evidence_ids`; điểm hiện hành tính lại từ căn cứ còn `valid`. Test và E2E sinh khóa thử nghiệm trong thư mục cấu hình tạm.

### 5512, chất lượng và các lát triển khai

- Luồng tự học lấy Dàn ý đã xác nhận để dựng Cảnh. Duyệt nguồn và kiểm Toán theo [ADR zero-fallback](../adr/0001-zero-fallback-khi-ai-that-bai.md), [Phạm vi công bố](../adr/0008-verified-chi-do-may-chung-minh.md) và [luật tầng](../adr/0011-luat-tang-do-may-cuong-che.md). Thu hồi duyệt gỡ căn cứ hiện hành; nếu xác định đề hoặc đáp án sai, chặn phần sai dù có xác nhận cũ. Phần thiếu căn cứ vẫn luyện được với nhãn phù hợp và không vào mẫu số. LLM không được cấp bằng chứng, và adapter tự học chặn năng lực sinh ảnh.
- Hai endpoint ứng viên nghỉ đường sinh mới khi có quyết định riêng sau nghiệm thu tương thích là `POST /api/v1/lesson-plan/generate` và `POST /api/v1/workbench/lesson-plan`. Giữ các endpoint mở, kiểm và xuất cũ trong giai đoạn chuyển đổi, gồm `/api/v1/lesson-plan/export-docx`, `/api/v1/workbench/export-pptx`, `/api/v1/lesson-plan/export-slide` và `/api/v1/lesson-plan/export-dual-package`.
- Giữ trạng thái 410 đã có cho `/api/v1/rag/preview`, `/api/presentation/outline`, `/api/v1/presentation/outline`, `/api/v1/slide/generate`, `/api/v1/validation/audit-deck`, và các route geometry `apex-coordinates`, `edge-topology`, `unfolded-net`, `vertex-labels`, `raycast-occlusion`, `parametric-coordinates`. Handbook cũng cấm khôi phục `/api/v1/test-cases`; route này không có trong fixture hiện tại.
- T10.1 dùng parser DOCX/PPTX hiện có, LibreOffice chạy cục bộ với hồ sơ render riêng, và pypdfium2 để đọc chữ/render PDF. Ghi phiên bản renderer và hash snapshot. Thiếu công cụ trả lỗi có cấu trúc ở phần phụ thuộc. [LibreOffice](https://help.libreoffice.org/latest/en-GB/text/shared/guide/start_parameters.html) · [pypdfium2](https://pypdfium2-team.github.io/pypdfium2/python_api.html) · [Probe T01/T02](../../reports/t01-t02-probe-2026-12-03/followup-e7a8905/FINDINGS.md)
- Điểm vào ở Bàn làm việc hiện tại. Giữ `App.jsx` làm nơi phối hợp state dùng chung, dùng state cục bộ cho màn hình theo dõi và không tách kho state ở T03/T05. SQLite dùng thư viện chuẩn Python; phê duyệt dependency đọc/render đã chốt cho T10.1. T03 chỉ thay tài liệu.

| Lát | Phạm vi và bằng chứng khi triển khai |
| --- | --- |
| T05.1 · Nền server | Kho SQLite, migration/backup, bind owner, tác vụ/bước, lease, retry/budget, API nền. Provider giả kiểm số biên nhận và phục hồi quanh crash. Ước lượng probe 8–10 tệp; kê danh sách trước sửa, tối đa 15. |
| T05.2 · Dàn ý và giao diện | Nối Dàn ý qua nền server, xác nhận phạm vi/cap, theo dõi, điều khiển, lưu và xác nhận kết quả, khóa sinh ảnh, E2E một bài. Ước lượng probe 7–9 tệp; tối đa 15. T06/T12 dùng cùng nền. |
| T10.1 · Nhập và truy nguồn [#77](https://github.com/nguyennhan18/lesson-plan-generator/issues/77) | Adapter và hợp đồng nguồn, bằng chứng DOCX Toán thật với vị trí khó, PPTX lồng nhóm, PDF có lớp chữ. Ước lượng probe 8–10 tệp; tối đa 15. |
| T10.2 · Dùng nguồn trong Cảnh [#72](https://github.com/nguyennhan18/lesson-plan-generator/issues/72) | Từ nhập tới Cảnh, mở đúng nguồn, đối chiếu vị trí/điều kiện, giữ phần độc lập và nghiệm thu hình trong luồng Learn. Ước lượng probe 7–9 tệp; tối đa 15. |
| T12 · Nhiều Bài học | Tái dùng checkpoint, lease và một cap tổng. Kiểm một bước hoàn tất được giữ khi chuyển bài hoặc Retry và toàn chuỗi không vượt cap. |

Bằng chứng crash trên SQLite, TTL/revoke trên phiên thật, dữ liệu v2/v3 thật, đối chiếu nguồn trên mẫu Toán thật và ký duyệt giáo viên vẫn là đầu ra của các lát tương ứng. Probe hiện có chỉ là bằng chứng chọn thiết kế.

## Đối chiếu điều kiện T03

| Điều kiện | Thiết kế hoặc bằng chứng |
| --- | --- |
| AC01 | Trạng thái tác vụ, bước và lượt gọi; các mốc gửi/lưu, tạm dừng/Retry/hủy và kết quả chưa rõ. |
| AC02 | Bảng dữ liệu, schema version, quy tắc ID/dấu vân tay, di trú, API và danh mục đường 5512. Q19/Q20 duyệt hợp đồng và sao lưu kèm nguồn. |
| AC03 | Lease, quyền phục hồi, transaction SQLite, cap, lỗi cạnh tranh, giữ kết quả và phiên bản đầu vào. |
| AC04 | Căn cứ Đánh giá/Luyện tập, phạm vi bằng chứng, thu hồi và dữ liệu lịch sử. |
| AC05 | [ADR 0016](../adr/0016-bai-hoc-tu-hoc-va-tac-vu-phuc-hoi.md), phạm vi [ADR 0002](../adr/0002-dan-y-la-nguon-chung.md) và [Glossary](../../GLOSSARY.md). |
| AC06 | Q13–Q18 duyệt dependency, owner, App state, chia lát và định dạng mới. Q19–Q21 duyệt hợp đồng và cơ chế tin cậy khóa giáo viên. |


### Ứng viên vị trí có vùng (#72, chủ dự án duyệt 2026-12-05)

`SourceRef.candidates` là danh sách `Candidate` = `Locator` + `candidate_id` (ổn định theo tệp, bản render và vùng), `original_sha256`, `page_asset_id`, `box`
(`x`, `y`, `width`, `height` chuẩn hóa theo trang, gốc trên-trái). Mọi trường thêm đều tùy chọn: ứng viên đã lưu trước #72 (chỉ có trang) vẫn đọc được và chọn được theo trang,
không có vùng nên không bao giờ `resolved`. Chỉ DOCX có ứng viên vùng; PPTX/PDF giữ hành vi cũ. Sau khi chọn, ứng viên được giữ để người dùng đổi lại;
một vùng chỉ thuộc một hình trong cùng nguồn.


### Trích xuất lại nguồn đã nhập (#95, chủ dự án duyệt 2026-12-05)

`meta.json` của nguồn có `extraction_version` nội bộ (thiếu = 0; bản 2 từ W10: số mũ/chỉ số dưới của run DOCX/PPTX thành `$^{…}$`/`$_{…}$`, trang PDF bị làm phẳng thành `unclear`; bản hiện tại `EXTRACTION_VERSION = 3` từ S5.1b: số mũ/chỉ số dưới khai trong style Word (`rStyle`, `pStyle` theo chuỗi `basedOn`, style đoạn mặc định, `docDefaults`; giá trị trực tiếp trên run thắng) cũng được giữ, chữ bị dời bằng `w:position` khác 0 hoặc nằm trong bảng có style nâng/hạ/dời chữ thành `unclear` không đoán LaTeX, và chữ lân cận của hình đổi như mục "Chữ quanh hình" bên dưới), cùng `fingerprints` (hình → SHA-256 ảnh), `claims` (ứng viên → hình) và `previous_extractions`. Không trường nào ra API: không đổi `api_contract.json`; thông báo đi qua `warnings` sẵn có.

- Nhập lại đúng tệp đã lưu: bản hiện tại thì trả nguyên bản lưu và không trích xuất lại. Bản cũ thì trích xuất lại dưới khóa theo `source_id`; hai lượt nhập đồng thời chỉ trích xuất một lần.
- **Không ghi đè, không xóa**: tài sản (`assets/`) chỉ thêm; snapshot và vùng cắt cũ vẫn mở được theo `asset_id` nên Bài học đã sao chép chúng không đổi. Kết quả cũ được xếp vào `previous_extractions`.
- Hình `resolved` chỉ giữ nguyên khi **tất cả** đều đúng: danh sách hình khớp (số lượng, `figure_kind`, chữ lân cận), dấu vân tay ảnh đã lưu khớp, căn cứ điều kiện còn hợp lệ, cùng trang/slide, vùng IoU ≥ 0,9 (điều kiện cần, không đủ), ảnh của vùng giống (aHash 16×16, Hamming ≤ 20), và với hình mơ hồ chỉ có đúng một ứng viên mới khớp. Không chắc thì `needs_*_review` và ghi chú lý do. Lựa chọn chưa xác nhận điều kiện không được mang sang.
- Thất bại: bản cũ nguyên vẹn, tài sản mới bị bỏ, cảnh báo `source_reextract_failed`. Thành công: `source_reextracted` nêu số hình giữ và số hình cần đối chiếu lại, kèm "Bài học đã tạo không bị đổi".
- **Chữ quanh hình (`nearby_text`, S5.1b).** DOCX: đúng chữ của đoạn chứa ảnh như đơn vị của đoạn được đọc (công thức OMML, số mũ), không cắt; `null` khi đoạn trống, chưa rõ, có đối tượng nhúng hoặc nằm trong bảng có style dời chữ. PPTX: toàn bộ chữ các đoạn của slide (không còn cắt ở 160 ký tự), `null` khi có đoạn chưa rõ. PDF: luôn `null`. Thiếu chữ quanh hình **không** phải bằng chứng hình không có điều kiện: hình vẫn chỉ thành dữ kiện khi người dùng xác nhận điều kiện; dữ kiện hình có `text: ""`, prompt nhận `"nội dung": null` kèm ghi chú thiếu chữ, giao diện nói rõ ở thẻ hình và khung nguồn gốc. Chữ lân cận là một điều kiện ghép của quy tắc trên, nên khi lên bản 3 mọi hình đã đối chiếu của nguồn có chữ lân cận đổi (mọi PDF có hình; PPTX có slide dài hơn 160 ký tự) phải đối chiếu lại, và hình mang id mới.
- **Kiểm dữ kiện cũng trích xuất lại (S5.1a, 2026-12-08).** Khi máy chủ kiểm dữ kiện (tạo tác vụ, bước tới lượt chạy, Retry của tác vụ `source_changed`) của một nguồn còn ở bản cũ, `stored_source` trích xuất lại từ **tệp gốc đã lưu** (`original_asset_id`, kiểm SHA-256 khớp `content_sha256`) bằng đúng quy trình trên, dưới cùng khóa; người dùng không cần nhập lại tệp. Không được (thiếu tệp gốc, hash lệch, trích xuất lỗi) thì dữ kiện bị từ chối bằng `source_outdated` và nguồn đã lưu không đổi một byte; chữ của bản cũ không bao giờ được dùng làm dữ kiện.


### Dữ kiện đã đối chiếu (#82, chủ dự án duyệt 2026-12-06)

Dữ kiện là phần của một nguồn đã nhập mà người dùng dựa vào được ngay. Chỉ có hai loại: đoạn chữ hoặc bảng `status: clear`, và hình `status: resolved` (người dùng đã xác nhận vị trí và điều kiện, #72). Đoạn `unclear`, hình chưa `resolved` và chữ do người dùng tự sửa trên màn hình là **chờ đối chiếu**: không bao giờ là dữ kiện, không vào prompt, không vào nội dung hay đáp án phụ thuộc. Chữ tự sửa không thành dữ kiện vì máy chủ không kiểm lại được bản sửa.

`SourceFact` (JSON, `services/self_study/source_facts.py` và `factsFromImport` trong `selfStudyApi.js` phải cho cùng một dạng):

| Trường | Ý nghĩa |
| --- | --- |
| `fact_id` | `unit_id` của đoạn/bảng hoặc `ref_id` của hình; ổn định qua trích xuất lại (#95). |
| `source_id`, `original_sha256`, `display_name` | Căn cước nguồn và tệp. |
| `kind` | `paragraph`, `table` hoặc `figure`. Bảng thêm `rows`; hình thêm `figure_kind`. |
| `text` | Chữ của đoạn/bảng, hoặc chữ quanh hình (`""` nếu không có). |
| `locator` | `{ kind: slide \| page, index, snapshot_sha256? }`, hoặc `null` khi nguồn không có trang (đoạn DOCX); không bịa vị trí. |
| `status` | `clear` hoặc `resolved`. |

Máy chủ không tin dữ kiện từ trình duyệt. `verify_facts` dựng lại từng dữ kiện từ nguồn đã lưu **của chính owner** và chỉ nhận bản giống hệt: nguồn của owner khác, tệp lạ, mục chờ đối chiếu, thiếu/thừa khóa hoặc đổi bất kỳ trường nào đều bị từ chối cả yêu cầu bằng `422 invalid_request` (mã sẵn có), không tạo tác vụ. *(Từ W8, S3: quy tắc "cả yêu cầu" chỉ còn cho bước Dàn ý; bước Cảnh từ chối theo Mục, xem "Khắc phục sau Final Code Review" cuối tài liệu.)* Mỗi yêu cầu tối đa 60 dữ kiện và 30000 ký tự chữ. Kiểm xảy ra khi tạo tác vụ và **lại một lần khi mỗi bước tới lượt chạy** (S5.1a): dữ kiện lưu trong đầu vào của bước (dấu vân tay đầu vào bao phủ chúng) được kiểm lại trước khi giữ lượt gọi, và bước chạy với **bản chuẩn của máy chủ** vừa dựng lại, không phải bản chép trong `input_json`. Không còn khớp thì bước thất bại với mã từ chối, không tốn lượt gọi, và tác vụ `paused` với `source_changed` khi không còn bước nào để chạy *(từ FF2: các bước khác của tác vụ vẫn chạy trước, kết quả của chúng áp dụng được trong lúc tác vụ dừng; trước FF2 tác vụ dừng ngay ở bước lỗi)*. Mã từ chối: `source_not_found`, `fact_not_found`, `fact_not_reconciled`, `fact_changed`, `fact_invalid`, `source_outdated` (S5.1a: nguồn bản cũ không trích xuất lại được).

Bước Dàn ý (`OutlineTarget.source_facts`, trường tùy chọn, mặc định rỗng; `api_contract.json` đổi đúng schema này) đưa dữ kiện vào prompt trong khóa ghi rõ là DỮ LIỆU trích dẫn, không phải chỉ dẫn; chữ của dữ kiện không bao giờ vào system prompt, schema trả lời hay khóa chặn sinh ảnh. Mỗi Mục AI trả về có `fact_ids`; id không có trong yêu cầu là đầu ra sai (`invalid_output`, không giữ kết quả nào). `OutlineItem.source_refs` của Mục là chính các dữ kiện chuẩn đó (Mục không dựa vào dữ kiện nào có `source_refs: []`). Dàn ý vẫn là bản nháp: người dùng sửa và xác nhận trước khi dựng Cảnh. Dữ kiện không bao giờ tạo bằng chứng chấm điểm; chỉ Cổng toán hoặc Xác nhận chuyên môn làm việc đó.

Bước Cảnh (#86; `ScenesTarget.source_facts` đã có trong hợp đồng, **không** đổi `api_contract.json`): mỗi dữ kiện gắn với đúng một Mục đang dựng qua khóa `item_id` (khóa duy nhất ngoài các khóa của chính dữ kiện; `verify_facts` bỏ khóa này trước khi so với bản chuẩn, và từ chối dữ kiện không gắn Mục hoặc gắn Mục không nằm trong `item_ids`). `plan_steps` chỉ đưa vào bước của một Mục những dữ kiện gắn với Mục đó, nên Mục không có nguồn không nhận dữ kiện nào và dữ kiện của Mục này không lọt sang bước của Mục khác. Prompt của bước Cảnh dùng cùng khóa DỮ LIỆU trích dẫn (`quoted_facts`) và chỉ thêm `SOURCE_RULE` tĩnh vào system prompt khi có dữ kiện. `Scene.source_refs` là các dữ kiện chuẩn đã đưa vào bước đó (nghĩa là "được cung cấp cho bước", AI không bị yêu cầu gán nguồn theo từng câu); Cảnh không dựa nguồn nào có `source_refs: []`. Giao diện Cảnh hiển thị tài liệu và vị trí khi có. Khi dữ kiện lưu trên Mục không còn khớp nguồn đã lưu (ví dụ nhập lại tệp làm đổi chữ), yêu cầu bị từ chối 422 `invalid_request` thay vì chạy với nguồn cũ. *(Từ W8: chỉ Mục có dữ kiện không còn khớp bị từ chối và bỏ khỏi lượt chạy, các Mục khác vẫn chạy.)*


## Khắc phục sau Final Code Review (S1–S7.1, 2026-12-06 đến 2026-12-11)

Mục này ghi hợp đồng **đã có trong mã** sau các gói W1–W12 và S7.1. `api_contract.json` chỉ đổi ở ba chỗ: `OutlineTarget.source_facts` (#82, đã nêu ở trên), giá trị `source_changed` của `pause_reason` (S5.1a, chủ dự án duyệt 2026-12-08) và `question` tùy chọn của `VerifyRequest` (FF1.2, chủ dự án duyệt 2026-12-13); không đổi `schema_version`, không thêm route. Mô tả bằng chứng, đột biến và commit của từng gói nằm ở `project-management/PROGRESS.md` (Update Log) và [quyết định 2026-12-06](../../project-management/decisions/self-study-review-fixes-2026-12-06.md).

### Căn cước nguồn và dữ kiện theo tài liệu (W8, S3 `b474b7d`)

- `source_id = uuid5(NAMESPACE_URL, "lessonai-source:" + sha256 của tệp)` (`document_source_id`): **không còn thành phần owner**, nên hai owner nhập cùng tệp có cùng `source_id`. Thư mục lưu vẫn nằm dưới `self_study_sources/<owner>/`. Id kiểu cũ có owner (`legacy_source_id`) chỉ còn để **đọc**: thư mục tên cũ vẫn mở và dùng được, không bắt nhập lại.
- `fact_id` (`unit_id` của đoạn/bảng, `ref_id` của hình) là `uuid5(source_id, địa chỉ cấu trúc)`: DOCX theo chỉ số con của `body` (do parser đưa), PDF theo số trang, PPTX theo `slide + loại + thứ tự trong slide`, hình DOCX theo thứ tự giữa mọi hình (số trang chỉ biết sau khi dựng, có thể thiếu). Cùng tệp nhập lại cho cùng `fact_id`.
- **`fact_aliases`** (trong `meta.json`, không ra API): mỗi lần trích xuất lại (`_reextract`) nối `fact_id` cũ với `fact_id` mới. Hai danh sách đơn vị chỉ được ghép khi cùng số lượng, `kind` và vị trí; không thì không nối gì và id cũ chỉ tìm lại được khi chữ khớp đúng. Alias cũ được dời sang id mới nhất; id đang sống không bao giờ là alias. Dữ liệu đã lưu bằng UUID cũ vẫn tra được; **chữ đã đổi không tự được chấp nhận** (dữ kiện về trạng thái cần đối chiếu, mã `fact_not_reconciled` hoặc `fact_changed`, kèm `replacement_fact_id` khi có).
- **Cách ly owner dẫn xuất từ owner hiện tại**: tra cứu chỉ nhìn thư mục của chính owner. Một gói sao lưu của owner khác nêu `source_id` mà thư mục owner này không có thì máy chủ thử đúng id mà cùng tệp có với owner này (id tài liệu, rồi id cũ có owner), và chỉ nhận khi thư mục đó giữ tệp đúng SHA-256 mà bản nêu. Owner khác không đọc được nguồn dù biết `source_id` (kiểm ở tầng HTTP).
- **Khóa** của `resolve`, `import_source` và `_reextract` theo `(owner, source_id)`, không theo `source_id` một mình: hai owner nhập cùng tệp không chờ nhau. `resolve` với `source_id` không tồn tại, của owner khác hoặc không hợp lệ không tạo mục khoá nào. `resolve` chạy trong khoá và `meta.json` ghi bằng tệp tạm tên riêng, `fsync` rồi `os.replace` (W4, B5). Thu hồi khoá đã dùng là backlog.
- **Từ chối theo Mục.** Bước Cảnh: `verify_item_facts` từ chối từng Mục có dữ kiện không kiểm được; target mang `rejected_items = [{item_id, code, message, fact_id, replacement_fact_id?}]`, các Mục đó bị bỏ khỏi `item_ids` và `items`, các Mục còn lại chạy. Mọi Mục bị từ chối thì cả yêu cầu bị `422 invalid_request`. **Bước Dàn ý vẫn từ chối cả yêu cầu** khi có một dữ kiện sai (không có Mục). Dữ kiện không gắn Mục hoặc gắn Mục ngoài `item_ids` vẫn là yêu cầu sai cả yêu cầu.
- Giao diện (W9, S4 `a5e59ca`): "Cập nhật dữ kiện từ nguồn" (chữ cũ cạnh chữ mới, chỉ ghi điều người dùng chọn), "Gỡ nguồn khỏi Mục" (chỉ `source_refs` của Mục đó) và danh sách Mục bị từ chối. `source_refs` và dấu vân tay (`itemFingerprint`) ghi trong cùng giao dịch. Đổi nguồn của một Mục **không** đổi Cảnh hay Xác nhận chuyên môn của Cảnh (dấu vân tay Cảnh chỉ phủ tiêu đề, giai đoạn và khối, không phủ `source_refs`); chỉ "Tạo lại" thay Cảnh, UI báo trước và đáp án giáo viên đã duyệt bị thu hồi vào lịch sử duyệt.

### Trần dung lượng gói sao lưu (W11, S6 `47ffd9e`)

Học liệu nguồn nằm trong gói JSON (`sources`, `assets`) và kho `source_assets` của trình duyệt. Trần tính theo **byte thật**, không theo độ dài base64: `MAX_SOURCE_BYTES` = 24 MiB cho tổng mọi học liệu của một nguồn, `MAX_PACK_BYTES` = 48 MiB cho toàn gói (`selfStudySources.js`).

- Nguồn vượt trần không vào gói và được báo qua kênh `missing` sẵn có với `reason: 'too_large'`. Trần 48 MiB áp theo thứ tự `source_id`: nguồn không vừa bị bỏ nguyên, nguồn nhỏ hơn đứng sau vẫn có thể vào.
- Gói không đầy đủ (`not_stored`, `incomplete`, `too_large`): người dùng phải xác nhận trong hộp thoại của ứng dụng (`SelfStudyBackupConfirm.jsx`) **trước khi** tệp được ghi; Hủy hoặc Escape không ghi tệp nào. Áp dụng cho cả hai đường xuất (một Bài học, toàn bộ).
- Nhập kiểm độ dài base64 **trước khi giải mã** và từ chối cả gói vượt trần; mặc định không ghi gì. `schema_version` của gói không đổi.
- **Nhập một phần khi gói vượt trần (FF2, F2).** Gói do bản trước S6 xuất có thể có nguồn vượt trần. Nhập mặc định vẫn từ chối và ném `SelfStudyOversizedPackError` (là `SelfStudyDataError`) kèm `leftOut` = [{ `source_id`, `display_name`, `bytes`, `reason: 'too_large'` }]. Giao diện mở hộp thoại (`SelfStudyImportConfirm.jsx`) nêu từng nguồn sẽ bị bỏ và chỉ khi người dùng đồng ý mới gọi `importSelfStudyBackup(text, { leaveOutOversizedSources: true })`; Hủy hoặc Escape không ghi gì. Nguồn bị bỏ theo đúng quy tắc của lúc xuất: nguồn trên 24 MiB bị bỏ, các nguồn còn lại xét theo `source_id`, nguồn nào không vừa 48 MiB thì bị bỏ và nguồn nhỏ hơn đứng sau vẫn ở lại. Trần không đổi. Bài học, Khóa học, lịch sử và các nguồn trong trần được nhập và kiểm hash như nhập thường. Với nguồn bị bỏ chỉ kiểm **những gì tệp khai**: hình dạng nguồn và các mục học liệu (id, loại, dạng hash), liên kết tệp gốc và snapshot, trùng lặp, và hash Bài học trích dẫn so với `content_sha256` của nguồn; **byte của chúng không được giải mã hay băm, nên không có khẳng định nào rằng các tệp đó còn nguyên**. Lỗi ở các kiểm tra trên vẫn từ chối cả gói. Dung lượng vượt trần nằm ở học liệu không thuộc nguồn nào trong tệp là gói hỏng, từ chối thường. Không ghi đè hay xóa bản sao nguồn đã có trên máy; nguồn bị bỏ được báo trong `result.sources.left_out` và qua `missing` với `reason: 'too_large'` (trừ khi máy đã có đủ bản sao). Thứ tự và tính nguyên tử ghi giữ như cũ (nguồn một giao dịch trước, rồi Bài học, Khóa học, lịch sử; lỗi giữa chừng thì nhập lại cùng tệp hoàn tất). Tệp sao lưu không bị đổi nên nhập lại sau này vẫn được.
- Hạn chế đã biết (chi tiết ở "Hạn chế của S6" trong PROGRESS): trần tính trên tổng mọi học liệu của nguồn nên tệp gốc sát giới hạn tải lên 16 MiB cùng snapshot có thể vượt 24 MiB; nguồn quá lớn không có cách vào gói (từ FF2 gói cũ có nguồn vượt trần nhập được phần còn lại, bỏ các nguồn đó, sau khi người dùng xác nhận); các lỗi toàn vẹn khác của gói (liên kết hỏng, hash lệch, base64 sai) vẫn từ chối cả gói; `file.text()` và `JSON.parse` vẫn đọc cả tệp trước khi kiểm độ dài base64 (chưa có trần theo kích thước tệp nhập).

### Phương án nhiễu và câu bị chặn (W1, W2, S1)

- **Câu bị chặn không gỡ được ở client (B2).** `updateQuestion` trên câu `blocked` giữ nguyên `blocked` và `problems`, và dòng lý do cấp Cảnh không bị lọc bỏ; `approveQuestion`, `confirmScene` và `submitAttempt` vẫn từ chối câu bị chặn. Cách gỡ duy nhất là "Tạo lại Cảnh này".
- **Phương án nhiễu không khai mệnh đề (R1, `assess_question`).** Chỉ xét khi câu đã có mệnh đề của đáp án (`function`, `kind`) và sắp được cấp bằng chứng. Với mỗi công thức `$…$` hiển thị trong phương án nhiễu **không có `claim`**, máy thử cùng `(function, kind)` của đáp án qua `check_claim`: `verified` (nhiễu cũng đúng) ⇒ **chặn câu** với lý do "câu có nhiều hơn một đáp án đúng" (`DOUBLE_ANSWER`), không cấp bằng chứng, không hạ xuống Luyện tập; `failed` ⇒ không đổi gì; công thức có mà **không kiểm chứng được** (`unverified`, mọi `cause`) ⇒ **không cấp bằng chứng máy**, câu xuống Luyện tập, không chặn; phương án **không có công thức** ⇒ bỏ qua. Phương án có `claim` vẫn đi qua đường kiểm cũ. Không gọi LLM, không thêm route.
- **Điều phương án nhiễu hiển thị (FF1, 2026-12-11, thay đoạn trên ở các điểm sau).** Sau đường kiểm claim, **mọi** phương án nhiễu (kể cả có `claim`) được xét theo text của nó. Bỏ nhãn của chính phương án ở đầu text ("Đáp án a", "Phương án A:", "A.", "a)"). Công thức chỉ là phần giữa `$$…$$`, `$…$`, `\(…\)` hoặc `\[…\]`; chữ ngoài dấu phân cách không bao giờ được đọc thành công thức. (1) Chỉ có lời, không dấu hiệu Toán ⇒ bỏ qua (W2.AC4). (2) Không phải **đúng một** công thức đứng một mình, gồm: có dấu hiệu Toán ngoài dấu phân cách (chữ số, ký hiệu, chữ Hy Lạp, chữ cái Latin đứng riêng, tên hàm), có lời quanh công thức, nhiều công thức nối nhau ⇒ **không cấp bằng chứng máy**, không chặn. (3) Công thức có `<`, `>`, `≤`, `≥`, `≠` hoặc có `=` mà vế trái không đúng là biến của hàm ⇒ **không cấp bằng chứng máy**, không chặn: Cổng toán đọc giá trị và bỏ qua vế trái (đo: `y=0`, `f(0)=0`, `x_0=0` được chứng minh là điểm dừng 0; `x≠1`, `x=1,y=1` được chứng minh là điểm loại trừ 1). Quy tắc (3) cũng áp vào đường claim của phương án nhiễu: claim `y=0` đúng không chặn câu. (4) Còn lại, công thức sau `_math` được thử qua `check_claim`: `verified` ⇒ chặn (`DOUBLE_ANSWER`), `failed` ⇒ giữ bằng chứng, khác ⇒ không cấp bằng chứng. Prompt Cảnh yêu cầu mọi phương án chỉ là một biểu thức trong `$...$`, nhưng backend không dựa vào prompt. Từ FF1.1 quy tắc (3) đi theo loại mệnh đề (`_reads_as_asked`, xem đoạn dưới).
- **Đề và đáp án phải nói đúng đại lượng Cổng toán kiểm (FF1.1, 2026-12-11, `binding_problem`).** Chỉ quyết định việc cấp bằng chứng máy, không thêm đường chặn. Cổng toán vẫn phán claim của đáp án trước, theo thứ tự đã duyệt: claim bị chứng minh sai, ngoài phạm vi hoặc không đọc được vẫn chặn câu.
  1. **Đề (danh sách trắng toàn đề, chủ dự án chọn).**
     - Đề được chuẩn hoá NFC. Mọi công thức giữa dấu phân cách phải là chính hàm số (`F`, `f(x)=F`, `y=F` sau `_math`); câu đạo hàm còn nhận `y'` và `f'(x)`. Phải có ít nhất một công thức là hàm số.
     - Ngoài dấu phân cách không có dấu hiệu Toán (`_LOOSE_MATH`).
     - Mọi từ phải thuộc cụm hỏi của loại (`KIND_WORDS`), từ phụ của loại (`dấu`/`đạo hàm` cho dấu đạo hàm) hoặc từ trung tính (`cho`, `hàm số`, `đã cho`, `của`, `là`, `bằng`, `tìm`, `tính`, `hãy`, `các`, `tất cả`, `đồ thị`, `có`, `nào`), và phải có cụm hỏi của loại.
     - Cụm hỏi: đạo hàm `đạo hàm`; nghiệm `nghiệm thực`, `nghiệm`; điểm dừng `điểm dừng`; dấu đạo hàm `xét dấu`, `dấu của đạo hàm`; cực trị `(điểm) cực trị`, `(điểm) cực đại` chỉ khi danh sách không có cực tiểu, `(điểm) cực tiểu` chỉ khi không có cực đại; điểm loại trừ `không xác định (tại)`; tiệm cận `(đường) tiệm cận`.
     - `tập xác định`, `đồng biến`, `nghịch biến` không còn là từ hỏi: đáp án của chúng là một tập hay một khoảng, không phải giá trị loại trừ hay dòng dấu.
  2. **Đáp án.**
     - Đọc như phương án nhiễu (`_shown`): đúng một công thức giữa dấu phân cách, chỉ kèm nhãn của chính nó, và sau `_math` trùng `claim.expression`. Đáp án chữ thuần không dấu phân cách không còn được bằng chứng.
     - Công thức phải đọc đúng đại lượng theo loại (`_reads_as_asked`). Nghiệm, điểm dừng, điểm loại trừ: mỗi mảnh là giá trị hoặc đúng `x=…`, vì Cổng toán bỏ vế trái. Tiệm cận: `x=…` hoặc `y=…`, vì Cổng toán đọc cả hai vế. Các loại khác: không có `=`.
     - Mọi loại: không có `<`, `>`, `≤`, `≥`, `≠`.
     - Phương án nhiễu (đường hiển thị và đường claim) dùng cùng `_reads_as_asked`, nên tiệm cận `$y=1, x=1$` trùng đáp án nay chặn câu.
  3. **Không đổi.** Route, `schema_version` và Cổng toán đều giữ nguyên; `api_contract.json` chỉ thêm `question` tùy chọn vào `VerifyRequest` (FF1.2, xem dòng cuối của mục này). Bản sao frontend `proofBindsQuestion` đã bị xóa ở FF1.2: quy tắc chỉ còn ở máy chủ và áp lại khi kiểm lại bằng chứng đã lưu (`POST /assessment/verify` nhận `question`).

### Áp dụng kết quả, tác vụ và Learn (W3, W5, W6, W7, S1–S2.1)

- **Áp dụng kết quả đúng loại bước (B4).** `findTask` chỉ nhận tác vụ đúng `kind` của màn đang mở; `applyCompletedStep` và `deliverStep` nhận `expectedKind` (`outline` hoặc `scenes`) và từ chối kết quả khác loại bằng `wrong_kind`, không ghi gì vào kho.
- **`rememberSource` một giao dịch (B8):** đọc và ghi bản ghi nguồn trong cùng một giao dịch IndexedDB; hai lần ghi chồng nhau giữ đủ học liệu của cả hai hoặc báo lỗi rõ.
- **Một `TaskService` cho mỗi store (R5):** `get_service` khởi tạo trong khoá, `reconcile(startup=True)` chạy đúng một lần mỗi đường dẫn store, và một dịch vụ mà lượt reconcile đầu lỗi thì không được lưu (lần sau thử lại). `get_store` cũng tạo một lần (S2.1).
- **Learn gắn đúng phiên bản (B6):** `learnVersion` trả bản **đã xác nhận mới nhất** kể cả khi bản đang hoạt động là nháp; nút "Học" không phụ thuộc `locked`; nhiều bản đã xác nhận thì người dùng chọn bản để học; lịch sử học của bản cũ mở lại đúng bản đó.
- **Danh sách Bài học không mất cảnh báo (#97, S7.1 `474947b`):** màn hình danh sách đọc lại khi mở và sau mỗi thay đổi nên các lượt đọc có thể chồng nhau. `refresh()` không bao giờ ghi vào cảnh báo của thao tác khác (lỗi đọc danh sách có `readError` riêng, tự hết khi đọc lại thành công) và chỉ lượt đọc mới nhất được áp dụng (`latestRead`, `features/self-study/listRead.js`).

### Nhãn máy ở Bàn làm việc (#98, 2026-12-18)
- Nhãn "Cổng toán kiểm chứng" / "đã kiểm bằng máy" ở Bàn làm việc không còn đọc bằng chứng đã lưu: chỉ hiện khi máy chủ trả `valid` (`POST /assessment/verify`, cùng `acceptedEvidence` mà Learn dùng, nên hai màn hình không thể bất đồng về bằng chứng máy nào được tính). Máy chủ vẫn là nơi duy nhất quyết bằng chứng; frontend không có bản sao quy tắc. Không đổi route, `api_contract.json`, `schema_version`, Cổng toán hay dữ liệu IndexedDB (kiểm tra không ghi gì).
- **Kiểm cho Cảnh đang mở.** Workspace liệt kê mọi Cảnh cùng lúc, nên "đang mở" là Cảnh giáo viên vừa bấm hoặc focus vào. Cảnh chưa mở không gọi máy chủ. Mỗi lượt chỉ gửi bằng chứng máy của câu (chữ ký giáo viên không đi cùng), từng câu một vì mỗi lượt là một lần chạy Cổng toán.
- **Năm trạng thái.** Chưa kiểm (Cảnh chưa mở), đang kiểm, `valid`, không hợp lệ (máy chủ trả `unknown`/`revoked`, hiện kèm lý do của máy chủ), không gọi được máy chủ. Chỉ `valid` có nhãn máy; còn lại câu ghi "đáp án chưa xác minh", trừ khi giáo viên đã duyệt đáp án (nhãn đó đọc bản lưu và giữ nguyên, Learn kiểm lại chữ ký).
- **Khóa và bộ nhớ đệm.** Đáp án được giữ theo `evidenceKey`: đề, điều kiện, phương án, đáp án, lời giải và toàn bộ nội dung từng bằng chứng máy, không chỉ id. Chỉ sống cùng màn hình, không ghi đâu cả. Đáp án đến muộn sau khi sửa câu, thay bằng chứng, đổi Cảnh hay bỏ màn hình chỉ thuộc đúng nội dung nó được hỏi và bị bỏ nếu nội dung đó không còn trên màn hình. Lỗi gọi không lưu đệm và không thử lặp; mở lại Cảnh thì thử lại.
- Mã: `features/self-study/machineEvidence.js` (hàm thuần và `createMachineChecker`), `SelfStudyScenes.jsx`. `SelfStudyLearn.jsx` không đổi vì đã dùng `acceptedEvidence`.

### Điều đã điều tra nhưng không đổi hợp đồng (S7, S7.1)

- Ca E2E "hai tab thật cùng áp dụng một kết quả" (#87) chập chờn do đua **trong test** (mỗi tab đọc kết quả hai lần, rào chắn chỉ giữ lần đầu); không mất dữ liệu: cùng thứ tự gây đỏ vẫn đúng một Cảnh, một biên nhận `applied`, tab thua không ghi. Biên nhận làm máy chủ dọn payload (`410 result_payload_removed`) nên tab thua có thể nhận lỗi đó thay vì bị từ chối khi ghi; thông báo dễ hiểu cho trường hợp này là backlog.
- Một Bảng biến thiên do máy chủ dựng bằng 5 tiến trình `spawn` nối tiếp, mỗi tiến trình có hạn 5 s (`JobRunner.run`); 1,25–2,2 s khi máy rảnh, đã đo 5021 ms khi máy tải nặng. E2E dùng khung chờ riêng 25 s (`e2e/serverFigure.js`) chỉ cho hai assertion chờ bảng; nguyên nhân lượt đỏ S1 của ca tự học vẫn **chưa xác minh**. Giảm số tiến trình là backlog.
