# Quyết định và kế hoạch khắc phục sau Final Code Review — MVP tự học (2026-12-06)

Nhánh `feature/self-study-mvp`, HEAD lúc chốt kế hoạch: `fad9220`, cây sạch. Spec cha [#62](https://github.com/nguyennhan18/lesson-plan-generator/issues/62) (không đóng, không sửa). Hợp đồng: `docs/architecture/self-study-mvp-t03.md`. Nghiệm thu: `docs/architecture/self-study-mvp-acceptance.md`.

Tài liệu này ghi (1) kết quả Final Code Review, (2) các quyết định chủ dự án đã duyệt, (3) kế hoạch W1–W13 kèm Acceptance Criteria từng gói, (4) cách chia phiên. **Chưa triển khai mã.** Không vé GitHub mới trong phiên chốt kế hoạch; các vé liên quan đang mở được ghi theo tên.

Giới hạn của chính phiên này: toàn bộ bằng chứng tái hiện dưới đây chạy bằng tệp tổng hợp, probe cục bộ và provider giả. Không gọi LLM thật, không tài liệu giáo viên thật. Kế hoạch này **không** nâng trạng thái AC nào: M1–M5, AC03 của #77, AC05 của #72/#75 và ngưỡng #94 trên PDF thật thứ hai vẫn `MISSING`.

## 1. Findings phải sửa trước nghiệm thu

Phân loại theo mức rủi ro nghiệp vụ. "Tái hiện" nghĩa là đã có probe/đọc mã chỉ ra đúng dòng gây lỗi trong phiên review.

| Mã | Mức | Vị trí | Nguyên nhân | Hệ quả thực tế | Tái hiện |
|---|---|---|---|---|---|
| B1 | Critical | `parsers/office_math.py:323` `extract_docx_paragraph_text`, `:384` `extract_pptx_paragraph_text`; `parsers/source_extract.py:42` `_unit_status`, `:287` `extract_pdf` | Hai hàm đọc `<w:r>` → `<w:t>` và bỏ định dạng run, nên `x²` thành `x2`, `a₁` thành `a1`. `_unit_status` chỉ bắt PUA, `�` và ô bảng trống nên đoạn bị san phẳng vẫn `clear`. | Dữ kiện sai về mặt toán được đánh "đã đối chiếu", vào prompt dựng Dàn ý/Cảnh và hiện trong Learn như chữ của tài liệu gốc. Ảnh hưởng cả luồng nhập Office của Bàn làm việc. | có |
| B2 | Critical | `shared/storage/selfStudy.js:469` `updateQuestion`, `:487` `delete question.blocked` | Sửa tay một ký tự ở `prompt`/`answer_option_id` xoá `blocked`, `problems` và dòng lý do cấp Cảnh. | Câu đã bị Cổng toán chứng minh sai (hoặc có hai đáp án đúng) trở lại thành nháp chưa kiểm, mở đường nộp đáp án và Xác nhận chuyên môn trong khi khoá đáp án sai vẫn còn. | có |
| B3 | High | `services/self_study/sources.py:181` `source_id = uuid5(... owner-hash ... digest)`; `source_facts.py` `verify_facts`; `fingerprints[ref_id]`/`unit_id` dùng `uuid4()` | Căn cước nguồn gắn owner, căn cước dữ kiện sinh mới mỗi lần trích xuất. | Khôi phục sang owner khác hoặc trích xuất lại làm mọi Mục trích dẫn dữ kiện bị từ chối `422` cho **cả yêu cầu**; không có nút gỡ nguồn khỏi Mục nên Bài học bị kẹt. | có (đọc mã + giới hạn #82/#86 đã ghi) |
| B4 | High | `features/self-study/SelfStudyTasks.jsx:66` `targets.some(entry => entry.lesson_id === lessonId)`; `shared/api/selfStudyApi.js:210` `applyCompletedStep` | Không lọc theo `kind`. | Kết quả bước Cảnh áp dụng được vào chỗ Dàn ý (và ngược lại); payload bị ghi sai chỗ, mất dữ liệu đã tạo. | có |
| B5 | High | `services/self_study/sources.py:372` `resolve`, `:65` `_write_meta` (tên tạm cố định `meta.json.tmp`) | `resolve` đọc–sửa–ghi `meta.json` ngoài `_lock_for(source_id)`; tên tệp tạm dùng chung. | Hai yêu cầu đối chiếu cùng lúc: `FileNotFoundError` 500, hoặc mất một bản ghi đối chiếu. | có (`FileNotFoundError`) |
| B6 | High | `shared/storage/selfStudyHistory.js:166` `learnVersion`; `features/self-study/SelfStudyOutline.jsx:141,153` | `learnVersion` chỉ trả bản đang hoạt động và chỉ khi `outline_status === 'confirmed'`; nút "Học" chỉ hiện khi `locked`. | Bấm "Sửa tiếp" tạo bản nháp mới là mất đường vào Learn của bản đã xác nhận; lịch sử học của bản cũ không mở lại được. | có |
| B8 | Medium | `shared/storage/selfStudySources.js:94` `rememberSource` | `readRow` rồi `writeRow` ở hai giao dịch. | Hai tab nhập cùng nguồn: học liệu của một tab bị mất mà không báo. | có (đọc mã) |
| R1 | Critical | `services/self_study/assessment.py` `assess_question` | Vòng lặp `if not claim: continue`: phương án nhiễu **không khai mệnh đề** không bao giờ được kiểm. | Câu có hai đáp án đúng vẫn được cấp bằng chứng máy và vào Đánh giá; học sinh chọn phương án tương đương bị chấm sai. Cùng lỗi đó **bị chặn** khi phương án có khai mệnh đề. | có (probe: nhiễu không khai mệnh đề → vẫn cấp bằng chứng máy) |
| R5 | Medium | `api/routes/self_study.py` `get_service` | Khởi tạo `TaskService` không có khoá. | Hai yêu cầu đầu tiên sau restart tạo hai service, `reconcile(startup=True)` chạy hai lần: tốn thêm lượt gọi provider. | có (đọc mã) |
| R2 | Medium | `shared/storage/selfStudyStore.js:206` `buildBackup`; `selfStudySources.js:186` `buildSourcePack`; `SelfStudyOutline.jsx:59,250` | Gói sao lưu nhúng nguyên tệp nguồn base64, không có trần dung lượng; cả hai đường xuất đều **ghi tệp trước, báo thiếu sau**. | Gói vài trăm MB không mở lại được; người dùng nhận bản sao lưu không đầy đủ mà không được hỏi. | có (giới hạn #84 mục 6 đã ghi) |

Đưa vào backlog, không chặn nghiệm thu: R3 (`/render` chạy lại `gate_scene` mỗi lần), R4 (chỉ quét 10 tác vụ gần nhất), R6 (thiếu `onblocked`/`onversionchange` của IndexedDB), R7 (`cap` có thể vượt `max_cap`, chưa dọn bản ghi cũ), mô hình con trỏ cho dữ kiện và địa chỉ cấu trúc thật cho PPTX (đổi parser dùng chung), route kiểm lại câu hỏi phía máy chủ sau khi sửa tay (phương án B của B2).

## 2. Quyết định chủ dự án đã duyệt (Q1–Q8 + điều chỉnh 2026-12-06)

- **Q1 · B1.** Sửa tại `parsers/office_math.py` dùng chung cho DOCX và PPTX. Bảo toàn **chính xác** số mũ và chỉ số dưới, không suy đoán cấu trúc công thức. PDF phát hiện dấu hiệu mất định dạng thì đánh `unclear` kèm lý do, không đoán LaTeX. Chấp nhận ảnh hưởng tới Bàn làm việc và yêu cầu regression luồng nhập Office. Tăng `EXTRACTION_VERSION` nhưng bảo toàn snapshot cũ. Kiểm cả khả năng hiển thị công thức và dữ kiện truyền vào AI.
- **Q2 + Q3 · B3.** Căn cước dữ kiện và nguồn ổn định **theo tài liệu**, độc lập owner và lần nhập: `source_id = uuid5(digest)`, `fact_id = uuid5(digest, địa chỉ cấu trúc)`. Địa chỉ: DOCX theo chỉ số con của `body`, PDF theo số trang, PPTX theo `slide + loại + thứ tự trong slide`. Luôn kiểm nguồn thuộc owner hiện tại qua tra cứu dẫn xuất (có đường lùi cho `source_id` cũ), giữ kiểm nội dung và trạng thái đối chiếu. `fact_aliases` ghi trong `_reextract` để dữ liệu dùng UUID cũ còn dùng được. Chỉ chặn Mục có lỗi, các Mục khác vẫn chạy, không bỏ lỗi âm thầm. Bổ sung hai thao tác UI: "Cập nhật dữ kiện từ nguồn" (hiện chữ cũ cạnh chữ mới) và "Gỡ nguồn khỏi Mục". Cập nhật `source_refs` và dấu vân tay trong **cùng một giao dịch**. Không tự chấp nhận dữ kiện mới chưa đối chiếu. Mô hình con trỏ và địa chỉ cấu trúc PPTX thật: backlog.
- **Q4 · B2.** Phương án A cho MVP: giữ `blocked` và `problems` khi sửa tay, không cho nộp đáp án hay Xác nhận chuyên môn khi còn bị chặn, chỉ gỡ chặn khi kết quả mới vượt cổng kiểm chứng ở backend, hiển thị rõ lý do và hướng tới "Tạo lại Cảnh này". **Không đổi API** trong phạm vi B2. Route kiểm lại phía máy chủ (phương án B): backlog.
- **Q5 · R1.** Bắt buộc sửa. Tái dùng `check_claim`, không thêm API, không gọi LLM. Phân biệt phương án **không chứa công thức** với công thức **không phân tích được**; không đủ khả năng kiểm chứng thì **không cấp bằng chứng máy**. Điều chỉnh 2026-12-06: nếu Cổng toán **chứng minh** phương án nhiễu cũng đúng thì **chặn câu hỏi**, không hạ xuống Luyện tập.
- **Q6 · B4, B5, B8, R5.** Duyệt cả bốn, làm theo TDD, đặc biệt kiểm thử tranh chấp đồng thời và toàn vẹn dữ liệu.
- **Q7.** B6 sửa ở mức tối thiểu, gồm cả nút "Học" và lựa chọn phiên bản, bảo toàn lịch sử bản cũ. Các mục còn lại vào backlog, **trừ**: R2 (trần dung lượng sao lưu), điều tra ca E2E nhiều tab chập chờn (#87) trước nghiệm thu, và ghi rõ các yêu cầu T03 chưa hoàn thành — không tự coi là đã nghiệm thu.
- **Q8.** Cập nhật toàn bộ tài liệu liên quan, **không** nâng trạng thái các AC còn MISSING và M1–M5.
- **Điều chỉnh R2 (2026-12-06).** Duyệt trần **24 MiB mỗi nguồn** và **48 MiB toàn gói**, tính theo byte thật trước base64. Không âm thầm loại nguồn: nguồn vượt trần được báo qua kênh `missing` hiện có với lý do `too_large`, và người dùng **phải xác nhận** trước khi tệp sao lưu không đầy đủ được ghi ra.
- **Điều chỉnh W8/W9 (2026-12-06).** Bổ sung kiểm thử khôi phục gói sao lưu **dùng UUID cũ** sang owner mới. Không đánh đổi tính toàn vẹn và cách ly owner để đổi lấy khả năng khôi phục.
- **Điều chỉnh W10 (2026-12-06).** Kiểm chứng cả ba khâu: chuỗi trích xuất, bản dựng/hiển thị thật, và dữ kiện truyền vào prompt.
- **Điều chỉnh S2.1 và khoá nguồn của W8 (2026-12-07, sau S2).** (1) Thêm **S2.1** trước S3: `core/recovery.get_store()` phải tạo và migrate kho tác vụ đúng một lần khi nhiều yêu cầu đầu tiên đến cùng lúc trên thư mục cấu hình mới (phát hiện khi làm W6; hai `TaskStore` cùng migrate cho `table owners already exists` và `database is locked`). Khoá toàn cục quanh kiểm tra–tạo trong `get_store`; store mở lỗi không được lưu. Test W6 không còn tạo store trước. (2) W8 phải kiểm chứng và **điều chỉnh khoá nguồn**: khi `source_id = uuid5(digest)` không còn owner, `_lock_for(source_id)` sẽ là khoá chung giữa các owner. Khoá phải theo cặp (owner, `source_id`) hay theo thư mục nguồn của owner. `resolve` (và mọi đường khác) chỉ lấy khoá **sau khi** xác nhận nguồn có thật và thuộc owner đang gọi; nguồn không tồn tại hoặc không có quyền trả `SourceNotFound` mà không tạo khoá nào. Chỉ đường nhập tệp mới (một lần tải lên hợp lệ tạo dữ liệu thật) được tạo khoá cho nguồn chưa có. Thu hồi khoá: **backlog**, trừ khi đo được ảnh hưởng đáng kể. (3) Bất thường E2E Bảng biến thiên (`self-study-render.spec.js:140`) vẫn giữ cho S7.
- **Điều chỉnh W12 (2026-12-06).** Nếu điều tra #87 phát hiện lỗi mất dữ liệu thật thì **bắt buộc sửa**. Không thêm retry, không skip, không nới assertion để che lỗi.
- **S5.1 (duyệt 2026-12-08, sau S5).** Thêm S5.1 trước S6, tách **S5.1a** (W10.1: dữ kiện của bản trích xuất cũ) và **S5.1b** (W10.2: `nearby_text`, style ký tự DOCX, `w:position`, `EXTRACTION_VERSION = 3`), tối đa 15 tệp mỗi phiên, S5.1a trước. (1) Chọn phương án B: thêm `pause_reason = "source_changed"`; duyệt đổi `api_contract.json` **chỉ trong phạm vi này**, phải kiểm tương thích với tác vụ cũ. (2) `nearby_text` của PDF là `None`; thiếu `nearby_text` **không** được coi là bằng chứng hình không có điều kiện Toán. (3) `w:position` trên run chữ xử lý bảo thủ (đánh `unclear`), không suy đoán LaTeX. (4) Giữ nguyên quy tắc ghép hình "tất cả hoặc không" của #95; đối chiếu riêng từng hình vào backlog. (5) `nearby_text` của PPTX: kiểm và xử lý nếu tái dùng được logic hiện có mà không mở rộng refactor (S5.1b). AC bổ sung: tác vụ tạm dừng vì nguồn đổi có đường tiếp tục rõ ràng sau khi cập nhật nguồn, không Retry vô hạn trên `input_json` cũ; dữ kiện đã kiểm lại dùng bản chuẩn của máy chủ; trích xuất lại thất bại không làm hỏng dữ liệu hay snapshot cũ; không làm mất điều kiện Toán quan trọng của hình.

## 3. Kế hoạch W1–W13 và Acceptance Criteria

Thứ tự phụ thuộc: **P0 (W1–W7) → P1 (W8, W9) → P2 (W10) → P3, P4, P5**.

Lý do **P1 trước P2**: W10 tăng `EXTRACTION_VERSION`, nên mọi nguồn đã nhập bị trích xuất lại và chữ của dữ kiện đổi. Nếu `fact_aliases`, căn cước theo tài liệu và hai thao tác UI của W8/W9 chưa có, mỗi Mục trích dẫn dữ kiện chữ sẽ bị từ chối `422` ngay sau khi W10 vào, và người dùng không có cách sửa.

### P0 — chốt an toàn (W1–W7)

**W1 · B2 — sửa tay không gỡ chặn.**
- Scope: `shared/storage/selfStudy.js` (`updateQuestion`), `features/self-study/SelfStudyScenes.jsx`, test Node.
- AC1: sau `updateQuestion` trên một câu đang `blocked`, `question.blocked` và `question.problems` còn nguyên, và dòng lý do cấp Cảnh (`scene.problems`) không bị lọc bỏ.
- AC2: `approveQuestion` và `confirmScene` vẫn từ chối; `submitAttempt` vẫn ném lỗi cho câu bị chặn (đặc tả cũ không đổi).
- AC3: UI hiện lý do bị chặn và chỉ dẫn "Tạo lại Cảnh này"; không có đường gỡ chặn nào ở client.
- AC4: không đổi `api_contract.json`.

**W2 · R1 — phương án nhiễu không khai mệnh đề.**
- Scope: `services/self_study/assessment.py`, `tests/test_self_study_assessment.py` (hoặc tệp test tương ứng).
- AC1: chỉ xét khi câu đã có mệnh đề của đáp án (`function`, `kind`) và câu sắp được cấp bằng chứng; mệnh đề thử được tổng hợp từ `(function, kind)` của đáp án cộng biểu thức hiển thị của phương án nhiễu, kiểm bằng `check_claim` hiện có.
- AC2: `verified` (nhiễu cũng đúng) ⇒ **chặn câu hỏi** với lý do "câu có nhiều hơn một đáp án đúng", **không** cấp bằng chứng, **không** hạ xuống Luyện tập.
- AC3: `failed` (nhiễu sai) ⇒ không đổi gì, câu vẫn được cấp bằng chứng như trước.
- AC4: phương án **không chứa công thức nào** ⇒ bỏ qua, câu vẫn được cấp bằng chứng (phân biệt rõ với AC5).
- AC5: có công thức nhưng **không kiểm chứng được** (`unverified` với mọi `cause`, gồm `invalid_input`, `out_of_scope`, `no_check`, `gate_unavailable`) ⇒ **không cấp bằng chứng máy**, câu xuống Luyện tập, không chặn.
- AC6: không thêm route, không đổi `api_contract.json`, không gọi LLM.

**W3 · B4 — áp dụng kết quả đúng loại bước.**
- Scope: `features/self-study/SelfStudyTasks.jsx`, `shared/api/selfStudyApi.js`, test Node.
- AC1: `findTask` chỉ nhận tác vụ có `kind` đúng với màn đang mở.
- AC2: `applyCompletedStep` nhận `expectedKind` và từ chối kết quả khác loại; từ chối không ghi gì vào kho.
- AC3: test đỏ trước với kết quả Cảnh cố áp vào chỗ Dàn ý.

**W4 · B5 — `resolve` an toàn với ghi đồng thời.**
- Scope: `services/self_study/sources.py`, `tests/test_self_study_sources.py`.
- AC1: `resolve` chạy trong `_lock_for(source_id)`.
- AC2: `_write_meta` dùng tên tệp tạm không trùng và `fsync` trước `os.replace`.
- AC3: test đa luồng thật: N lần `resolve` đồng thời trên cùng nguồn không sinh `FileNotFoundError`, `meta.json` luôn là JSON hợp lệ, và không mất bản ghi đối chiếu nào.

**W5 · B8 — `rememberSource` một giao dịch.**
- Scope: `shared/storage/selfStudySources.js`, test Node.
- AC1: đọc và ghi bản ghi nguồn nằm trong cùng một giao dịch IndexedDB.
- AC2: hai lần ghi chồng nhau giữ đủ học liệu của cả hai, hoặc báo lỗi rõ; không im lặng mất học liệu.
- AC3: các kiểm tra hash/liên kết/ghi đè hiện có không đổi hành vi.

**W6 · R5 — một `TaskService` cho mỗi store.**
- Scope: `api/routes/self_study.py`, `tests/test_self_study_tasks.py`.
- AC1: khởi tạo nằm trong khoá; nhiều lời gọi `get_service` đồng thời trả về đúng một đối tượng.
- AC2: `reconcile(startup=True)` chạy đúng một lần cho mỗi đường dẫn store.
- AC3: test đa luồng thật đếm số lần khởi tạo.

**W7 · B6 — Learn gắn đúng phiên bản.**
- Scope: `shared/storage/selfStudyHistory.js` (`learnVersion`), `features/self-study/SelfStudyOutline.jsx`, test Node.
- AC1: `learnVersion` trả bản **đã xác nhận mới nhất**, kể cả khi bản đang hoạt động là nháp.
- AC2: nút "Học" không còn phụ thuộc `locked`; khi có nhiều bản đã xác nhận, người dùng chọn được bản để học.
- AC3: lịch sử học của bản cũ mở lại đúng bản đó; không ghi đè, không chuyển lịch sử sang bản khác.

### P1 — căn cước nguồn và dữ kiện (W8 backend, W9 frontend)

**W8 · B3 backend.**
- Scope: `services/self_study/sources.py`, `services/self_study/source_facts.py`, `api/routes/self_study_sources.py` (nếu cần cho hai thao tác UI), `tests/test_self_study_sources.py`, `tests/test_self_study_source_facts.py`.
- AC1: `source_id = uuid5(NAMESPACE_URL, "lessonai-source:" + sha256(tệp))`, không còn thành phần owner; thư mục nguồn theo `source_id` cũ vẫn đọc và dùng được (đường lùi), không bắt nhập lại.
- AC2: `fact_id = uuid5(source_id, địa chỉ cấu trúc)` với DOCX theo chỉ số con của `body`, PDF theo số trang, PPTX theo `slide + loại + thứ tự trong slide`; cùng tệp nhập lại cho cùng `fact_id`.
- AC3: `_reextract` ghi `fact_aliases` nối `fact_id` cũ với mới; dữ liệu đã lưu dùng UUID cũ vẫn tra được.
- AC4: tra cứu nguồn **dẫn xuất theo owner hiện tại**: owner khác không đọc được nguồn của owner này dù biết `source_id` — kiểm ở tầng HTTP, không chỉ ở hàm.
- AC5: `verify_facts` từ chối **theo từng Mục** (`item_id`) thay vì cả yêu cầu; Mục hợp lệ vẫn chạy, Mục bị từ chối có lý do máy đọc được.
- AC6: dữ kiện có chữ đổi sau trích xuất lại **không** tự được chấp nhận; trạng thái quay về cần đối chiếu.
- AC8 (điều chỉnh 2026-12-07, khoá nguồn): khoá của `resolve`, `import_source` và `_reextract` theo **(owner, `source_id`)**, không theo `source_id` một mình; hai owner nhập cùng tệp không chờ nhau (test đa luồng hai owner chứng minh). `resolve` với `source_id` không tồn tại, của owner khác hoặc không hợp lệ **không tạo mục khoá nào** (test khẳng định bảng khoá không đổi kích thước, kiểm cả ở tầng HTTP). Thu hồi khoá: backlog.
- AC7 (điều chỉnh): khôi phục gói sao lưu **chứa `source_id`/`fact_id` kiểu cũ** sang **owner mới** thì nguồn và dữ kiện dùng lại được mà không phá cách ly owner; test chứng minh cả hai nửa (dùng được **và** owner khác vẫn bị từ chối).

- **Thực hiện (S3, `b474b7d`, 2026-12-07).** AC1–AC8 xong, kể cả khôi phục UUID cũ sang owner mới (AC7) và khoá (owner, `source_id`) (AC8). Biểu diễn "từ chối theo Mục" của AC5 (không đổi contract): target của tác vụ Cảnh mang `rejected_items = [{item_id, code, message, fact_id, replacement_fact_id?}]` và đã bỏ các Mục đó; mọi Mục bị từ chối → 422. Chi tiết ở Update Log của PROGRESS và "Ghi chú từ S3" của bản bàn giao.

**W9 · B3 frontend.**
- Scope: `shared/storage/selfStudy.js`, `shared/storage/selfStudyStore.js`, `shared/api/selfStudyApi.js`, `features/self-study/SelfStudySources.jsx`, `features/self-study/SelfStudyOutline.jsx`, test Node + E2E.
- AC1: "Cập nhật dữ kiện từ nguồn" hiện chữ cũ cạnh chữ mới, chỉ ghi khi người dùng chấp nhận.
- AC2: "Gỡ nguồn khỏi Mục" xoá `source_refs` của Mục đó và chỉ Mục đó.
- AC3: `source_refs` và dấu vân tay (`itemFingerprint`) ghi trong **cùng giao dịch** (`saveSelfStudyLesson` + `sealFingerprints`).
- AC4: một Mục bị từ chối không chặn các Mục khác trong cùng Bài học; UI nêu rõ Mục nào và vì sao.
- AC5: Cảnh, lịch sử và Xác nhận chuyên môn của nội dung cũ không bị đổi âm thầm khi dữ kiện đổi; thay đổi nào làm mất hiệu lực xác nhận thì hiện lý do.

- **Thực hiện (S4, `a5e59ca`, 2026-12-07).** AC1–AC5 xong, kèm kiểm thử khôi phục gói id mới gặp kho nguồn id cũ (điều chỉnh 2026-12-06) bằng E2E thật. Quyết định thiết kế: đổi nguồn của một Mục **không** đụng Cảnh; xác nhận chuyên môn của Cảnh vẫn hợp lệ vì dấu vân tay Cảnh chỉ phủ tiêu đề, giai đoạn và khối, không phủ `source_refs` của Mục. Mất hiệu lực xảy ra duy nhất khi "Tạo lại" thay một Cảnh: UI báo trước xác nhận và đáp án giáo viên đã duyệt sẽ bị thu hồi (vào lịch sử duyệt). Chi tiết, đột biến và hạn chế ở Update Log của PROGRESS và "Ghi chú từ S4" của bản bàn giao.

### P2 — trích xuất công thức (W10)

**W10 · B1.**
- Scope: `parsers/office_math.py`, `parsers/source_extract.py`, `tests/test_office_math.py` (hoặc tệp tương ứng), test nhập nguồn tự học, regression nhập Office của Bàn làm việc.
- AC1: `extract_docx_paragraph_text` và `extract_pptx_paragraph_text` giữ số mũ và chỉ số dưới theo `vertAlign` của run, phát ra `$^{…}$` / `$_{…}$`; không suy đoán cấu trúc nào khác.
- AC2: `extract_pdf` phát hiện dấu hiệu mất định dạng (ví dụ qua `get_charbox`) và đánh `unclear` kèm lý do; không sinh LaTeX đoán.
- AC3: `EXTRACTION_VERSION = 2`; snapshot, vùng cắt và `previous_extractions` của bản cũ được bảo toàn như #95 đã quy định.
- AC4 (điều chỉnh): kiểm chứng ba khâu — (a) chuỗi trích xuất trên fixture tổng hợp cả ba định dạng, (b) bản dựng/hiển thị thật của công thức trong Learn, (c) chữ dữ kiện **thực sự truyền vào prompt** (khẳng định trên payload gửi bước Dàn ý/Cảnh).
- AC5: regression luồng nhập Office của Bàn làm việc xanh; nếu đầu ra đổi thì đổi có chủ ý và được ghi lại.

- **Thực hiện (S5, `a5d53d3`, 2026-12-08).** AC1–AC5 xong. Biểu diễn: một đoạn nâng/hạ liền nhau là một `$…$`, nhóm khác loại nối bằng `{}` (`a$_{n+1}{}^{2}$`), ký tự đặc biệt LaTeX được thoát, không có `$` trần. PDF: so cặp ký tự liền nhau theo ma trận của từng ký tự (nhỏ hơn, lệch chân chữ, tiếp nối dòng), chữ giữ nguyên. Luồng nhập Office của Bàn làm việc đổi có chủ ý (`x2` → `x$^{2}$`), có test. Bốn điểm cần chủ dự án quyết (nguồn bản 1 chỉ trích xuất lại khi nhập lại; ghép hình "tất cả hoặc không" theo `nearby_text` làm mọi hình PPTX đối chiếu lại khi một slide có hình đổi chữ; `nearby_text` của hình DOCX/PDF vẫn phẳng; số mũ khai trong style ký tự DOCX) ghi ở "Hạn chế của S5" của PROGRESS và "Ghi chú từ S5" của bản bàn giao.

### P2.1 — dữ kiện của bản trích xuất cũ và chữ quanh hình (W10.1, W10.2; duyệt 2026-12-08)

**W10.1 · S5.1a — không cho chữ của bản trích xuất cũ vào prompt.**
- Scope: `services/self_study/sources.py` (`stored_source`), `services/self_study/source_facts.py`, `services/self_study/tasks.py` (`_drive`, `act`), `schemas/self_study_tasks.py` + `tests/fixtures/api_contract.json` (thêm `source_changed`), `shared/api/selfStudyApi.js` (`REJECTION_ADVICE`), `features/self-study/SelfStudyTasks.jsx` (`PAUSE_TEXT`), test Python/Node/E2E, T03.
- AC1: kiểm dữ kiện của nguồn lưu ở bản cũ (`extraction_version < EXTRACTION_VERSION`) thì máy chủ trích xuất lại từ **tệp gốc đã lưu** (`original_asset_id`, kiểm SHA-256) bằng đúng `_reextract`, dưới `_lock_for`; dữ kiện chữ `x2` thành `fact_changed` (kèm `replacement_fact_id`) và prompt không bao giờ nhận `x2`. Không cần người dùng nhập lại tệp.
- AC2: trích xuất lại không được (thiếu tệp gốc, hash lệch, lỗi dựng trang) thì từ chối bằng mã mới `source_outdated`, không dùng chữ cũ. `meta.json`, danh sách asset và snapshot cũ không đổi từng byte. Dàn ý: từ chối cả yêu cầu (envelope `invalid_request` như cũ); Cảnh: theo Mục qua `rejected_items`.
- AC3: hai yêu cầu cùng lúc chỉ trích xuất một lần; asset cũ vẫn mở được; Cảnh, xác nhận chuyên môn và lịch sử không đổi.
- AC4: bước của tác vụ đã lưu (đang chờ, tạm dừng, phục hồi) mang dữ kiện không còn khớp: khi tới lượt chạy thì bước thất bại với mã từ chối, tác vụ `paused` với `pause_reason = "source_changed"`, **không giữ và không tốn lượt gọi**, `executor.run` không được gọi. Bước có dữ kiện còn khớp chạy với **bản chuẩn của máy chủ** (`verify_facts`), không phải bản chép trong `input_json`.
- AC4b (đường tiếp tục): Retry tác vụ `source_changed` kiểm lại dữ kiện của mọi bước chưa xong **trước khi** đưa bước về `pending`; còn bước không khớp thì từ chối `409 source_changed` với lời nêu mã và hướng xử lý (Hủy tác vụ, cập nhật nguồn rồi tạo yêu cầu mới), tác vụ giữ nguyên, không vòng lặp. Khớp lại (ví dụ đã đối chiếu lại hình, hoặc lỗi dựng trang đã hết) thì Retry chạy tiếp. UI hiện lời giải thích riêng cho `source_changed`.
- AC4c (tương thích): tác vụ cũ với `pause_reason` cũ, tác vụ không có `source_facts` chạy như trước; cột `pause_reason` không có ràng buộc nên không cần migration; hợp đồng chỉ thêm một giá trị enum.
- AC5: quy tắc ghép hình của #95 không đổi (test hiện có xanh); backlog có "đối chiếu riêng từng hình".
- **Thực hiện (S5.1a, `acc2858`, 2026-12-08).** AC1–AC5, AC4b, AC4c xong; bằng chứng, đột biến (14/17 bị bắt, 3 tương đương; E2E 4/4) và hạn chế ở Update Log và "Hạn chế của S5.1a" của PROGRESS. `AGENTS.md` §10 dời sang S5.1b vì giới hạn 15 tệp.

**W10.2 · S5.1b — chữ quanh hình và định dạng DOCX (sau S5.1a).**
- AC6: `nearby_text` DOCX bằng đúng văn bản của đoạn qua `_get_docx_paragraph_text` (OMML, số mũ), không cắt; đoạn `unclear` hoặc có đối tượng nhúng cho `None`. PDF luôn `None`. Thiếu `nearby_text` không làm hình trông như "không có điều kiện": hình vẫn chỉ thành dữ kiện khi người dùng đã xác nhận điều kiện; cách prompt và UI trình bày việc thiếu chữ quanh hình phải được kiểm.
- AC6b: PPTX: nếu `nearby_text` cắt ở 160 ký tự làm vỡ span `$…$` hoặc cắt điều kiện thì sửa bằng logic hiện có (chữ của slide từ các đơn vị), không refactor parser; nếu không làm được thì ghi lại.
- AC7: `EXTRACTION_VERSION = 3`; số hình phải đối chiếu lại nằm trong cảnh báo `source_reextracted`; đo lại trên kho mẫu.
- AC8: số mũ/chỉ số dưới từ `rStyle`, `pStyle` (cả chuỗi `basedOn`) hoặc `docDefaults` thành `$^{…}$`/`$_{…}$`; `baseline` trực tiếp trên run thắng style; vòng lặp `basedOn` và style id lạ có test.
- AC9: style bảng có `vertAlign` khác baseline thì bảng `unclear`; `w:position` khác 0 trên run chữ thì đoạn `unclear` (không đoán LaTeX); regression luồng nhập Office của Bàn làm việc.
- **Thực hiện (S5.1b, `f7e7931`, 2026-12-08).** AC6–AC9 và AC6b xong; quy tắc #95 không đổi. Thêm: Retry của tác vụ `source_changed` khi lượt kiểm trước gặp lỗi bất ngờ trả `409 source_changed` (`source_check_failed`) thay vì lỗi máy chủ, phát hiện khi viết test cho `source_check_failed`. PPTX: chữ quanh hình `None` khi slide có đoạn chưa rõ (cùng nguyên tắc DOCX). Đo kho mẫu: PDF 03 377/377 và PPTX 04 73/73 hình đã đối chiếu phải đối chiếu lại khi lên bản 3. Bằng chứng, đột biến (backend 30/30, E2E 4/4) và hạn chế ở Update Log và "Hạn chế của S5.1b" của PROGRESS.

### P3 — trần dung lượng sao lưu (W11)

**W11 · R2.**
- Scope: `shared/storage/selfStudySources.js` (`buildSourcePack`, `importSources`), `shared/storage/selfStudyStore.js` (`buildBackup`), `features/self-study/SelfStudyOutline.jsx` (cả đường xuất một Bài học ở `:59` và đường xuất toàn bộ ở `:250`), test Node + E2E.
- AC1: nguồn có byte thật > **24 MiB** không vào gói; báo qua kênh `missing` hiện có với `reason: 'too_large'`.
- AC2: tổng byte thật của các nguồn trong gói ≤ **48 MiB**; phần vượt trần được báo cùng kênh, không im lặng.
- AC3: khi gói không đầy đủ (vì `not_stored`, `incomplete` hoặc `too_large`), **người dùng phải xác nhận trong hộp thoại trong ứng dụng trước khi tệp được ghi ra**; từ chối thì không ghi tệp nào. Áp dụng cho cả hai đường xuất.
- AC4: phía nhập kiểm độ dài base64 **trước khi giải mã** và từ chối gói vượt trần với thông báo rõ; không ghi một phần.
- AC5: `schema_version` của gói không đổi; không thêm route.
- **Thực hiện (S6, `47ffd9e`, 2026-12-09).** AC1–AC5 xong. Quyết định thiết kế trong phạm vi AC: trần 24 MiB tính trên tổng byte mọi học liệu của một nguồn; trần 48 MiB áp theo thứ tự `source_id`, nguồn không vừa bị bỏ nguyên và nguồn nhỏ hơn đứng sau vẫn có thể vào; nhập từ chối cả gói theo độ dài base64 trước khi giải mã. Sửa kèm một lỗi có sẵn: regex `BASE64` tràn stack với học liệu lớn, làm gói ở sát trần không nhập lại được. Backend không bị ảnh hưởng nên không thêm test backend. Bằng chứng, đột biến và hạn chế ở Update Log và "Hạn chế của S6" của PROGRESS.

### P4 — điều tra ca chập chờn (W12)

**W12 · #87.**
- Scope: điều tra, trace và báo cáo trong `reports/<thư mục mới>`; chỉ sửa mã nếu AC2 bật.
- AC1: lưu commit, lệnh, trình duyệt, số lượt đỏ/tổng lượt và trace của ca `e2e/self-study-scenes.spec.js` "hai tab thật cùng áp dụng một kết quả (#87)".
- AC2 (điều chỉnh): nếu trace cho thấy **mất dữ liệu thật** (kết quả bị ghi hai lần, payload bị ghi sai chỗ, hoặc bản ghi bị mất), thì lỗi đó **bắt buộc sửa** trong gói này kèm test đỏ trước.
- AC3: không thêm `retry`, không `skip`, không nới assertion. Nếu chỉ là ca đua trong chính test thì sửa test và nêu rõ, không đổi điều kiện nghiệm thu.
- **Thực hiện (S7, `f4bf8a1`, 2026-12-11).** AC1 xong: commit, lệnh, trình duyệt, số lượt và trace ở `reports/self-study-87-w12-2026-12-10/` (cục bộ) và Update Log của PROGRESS. AC2 không bật: trong thứ tự gây đỏ vẫn đúng một Cảnh, một biên nhận, tab thua không ghi. AC3: đua trong chính test (rào chắn chỉ giữ lần đọc đầu trong hai lần đọc kết quả của mỗi tab); test giữ mọi biên nhận tới khi một tab bị từ chối khi ghi, không đổi điều kiện nghiệm thu. Bất thường Bảng biến thiên: không tái hiện, chưa xác minh; cùng cơ chế quan sát được trên Bàn làm việc khi máy tải nặng, chờ chủ dự án quyết (Known Issues của PROGRESS).

### P5 — tài liệu (W13)

**W13.**
- Scope: `docs/architecture/self-study-mvp-t03.md`, `docs/architecture/self-study-mvp-acceptance.md`, `project-management/PROGRESS.md`, `AGENTS.md`.
- AC1: T03 ghi căn cước nguồn/dữ kiện theo tài liệu, `fact_aliases`, từ chối theo Mục, trần sao lưu và quy tắc mới của phương án nhiễu.
- AC2: bảng 24 US được sửa đúng hiện trạng — gồm các dòng đã cũ so với #81/#83/#84 — nhưng **không nâng** dòng nào đang `MISSING` lên `Đạt`.
- AC3: PROGRESS Current Status trỏ đúng snapshot sau các gói, Known Issues bỏ mục đã sửa và giữ mục còn lại.
- AC4: AGENTS §10 ghi đúng hành vi mới của nhập Office, nguồn và sao lưu.
- AC5: M1–M5, AC03 #77, AC05 #72/#75, #94 (PDF thật thứ hai) vẫn `MISSING`.
- **Thực hiện (S8, 2026-12-11, HEAD trước phiên `dfc8b9f`).** AC1: T03 có mục "Khắc phục sau Final Code Review" (căn cước theo tài liệu, `fact_aliases`, từ chối theo Mục, khóa `(owner, source_id)`, trần sao lưu, phương án nhiễu, B2/B4/B8/R5/B6, #97) và hai câu cũ về "từ chối cả yêu cầu" được đánh dấu. AC2: bảng 24 US đối chiếu với mã; **cột Trạng thái giữ nguyên, không dòng nào được nâng** (US5 vẫn `MISSING` dù mô hình Khóa học, UI thứ tự/phạm vi và sao lưu đã có, vì chưa có UI sửa tiên quyết và chưa nghiệm thu thực tế; chủ dự án quyết có xếp lại không); chỉ cột Ghi chú và các mục 4–6 được sửa. AC3: Current Status trỏ S7.1/`dfc8b9f` và tách bốn nhóm (mục 6 hồ sơ T14); Known Issues rút gọn các mục đã sửa (#87, #97, Bảng biến thiên) và giữ các hạn chế, hai điều chưa xác minh (bất thường S1, một lượt đỏ của ca #97) và backlog. AC4: AGENTS §10 có mục mới về nhập Office/nguồn/sao lưu và quy ước E2E. AC5: giữ nguyên. **Không chạy lại test** (chỉ đổi tài liệu); số liệu kiểm thử là của S7.1. #76 chưa được ký.

## 4. Chia phiên (duyệt 2026-12-06, tối đa 15 tệp mỗi phiên)

Một phiên = một gói = một nhóm commit theo chủ đề. Mỗi phiên bắt đầu bằng `git rev-parse --short HEAD`, `git status --short` và đọc PROGRESS, kết thúc bằng báo cáo theo AGENTS §3.7.

| Phiên | Gói | Tệp dự kiến (mã + test) | Phụ thuộc |
|---|---|---|---|
| S1 | W1, W2, W3 | ≤ 9 | — |
| S2 | W4, W5, W6, W7 | ≤ 11 | — (độc lập S1) |
| S2.1 | `get_store` tạo một lần (phát hiện ở S2) | ≤ 5 | S2 |
| S3 ✅ | W8 | ≤ 8 (thực tế 8: 4 mã nguồn, 3 test Python, 1 E2E) | S1, S2 |
| S4 ✅ | W9 | ≤ 10 mã và test, thực tế 7 (4 mã sửa, 1 thành phần mới, 1 test Node, 1 E2E) cộng 4 tài liệu | S3 |
| S5 ✅ | W10 | ≤ 10 mã và test, thực tế 10 (3 mã, 4 test Python, 3 tệp E2E) cộng 5 tài liệu | S3, S4 |
| S5.1a ✅ | W10.1 | ≤ 15 tệp kể cả tài liệu, thực tế 15 | S5 |
| S5.1b ✅ | W10.2 | ≤ 15 tệp kể cả tài liệu, thực tế 15 | S5.1a |
| S6 ✅ | W11 | ≤ 8 (thực tế 5: 3 mã frontend gồm 1 thành phần mới, 1 test Node, 1 tệp E2E) cộng 5 tài liệu | S5.1b |
| S7 ✅ | W12 | báo cáo + (nếu AC2 bật) mã; thực tế 1 tệp E2E (AC2 không bật) cộng 4 tài liệu | S1–S6 |
| S8 ✅ | W13 | 4 tài liệu theo kế hoạch; thực tế 4 cộng tệp quyết định này và hai tệp bàn giao (7 tệp) | S1–S7.1 |

## 5. Chiến lược kiểm thử

- **TDD cho mọi gói**: test đỏ trước, chỉ viết đủ mã để xanh. Mỗi kiểm tra mới phải có đột biến làm nó đỏ; đột biến nào sống sót thì bổ sung test.
- **Đồng thời phải là thật**: W4, W5, W6 dùng nhiều luồng/tiến trình thật (và IndexedDB thật trong E2E), không mô phỏng bằng cách gọi tuần tự.
- **Cách ly owner phải kiểm ở tầng HTTP** cho W8, không chỉ gọi hàm.
- **Fixture tổng hợp** cho W10 ở cả ba định dạng (DOCX, PPTX, PDF) với số mũ/chỉ số dưới thật trong XML.
- **Lệnh xác minh mỗi phiên**: `pytest -m 'not corpus_integration'`, `lint-imports`, `npm test`, `npm run build`, Playwright với provider giả (`LESSONAI_SELF_STUDY_PROVIDER=fake`, `LESSONAI_TEST_PORT=18080`).
- **Không chạy được trong mọi phiên** (ghi lại, không coi là đạt): 4 ca `corpus_integration` cần corpus cục bộ; mọi ca cần tài liệu giáo viên thật. Vì vậy AC03 của #77, AC05 của #72/#75 và ngưỡng #94 trên PDF thật thứ hai giữ `MISSING` sau khi W1–W13 xong.
- Không gọi LLM thật ở bất kỳ phiên nào. Không push, không merge, không tự đóng M1–M5.
