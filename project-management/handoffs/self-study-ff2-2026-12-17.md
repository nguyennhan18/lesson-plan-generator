# Bàn giao FF2: nhập một phần gói sao lưu cũ, bước lỗi dữ kiện không dừng cả tác vụ, sửa T03 (2026-12-17)

Nhánh `feature/self-study-mvp`, chưa push. HEAD trước phiên là `5e3ec4c` (FF1.2 xong). Phạm vi: F2, F3, F5 của Final Code Review 2026-12-11 (báo cáo chỉ có trong phiên chat, không có tệp trong repo; định nghĩa lấy lại từ phiên đó). **Dừng sau FF2.** **#76 chưa ký. M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING.**

## 1. Commit
| Commit | Nội dung |
| --- | --- |
| `c0b865c` | F2: `selfStudySources.js`, `selfStudyBackup.js`, `selfStudyStore.js`, `SelfStudyOutline.jsx`, `SelfStudyImportConfirm.jsx` (mới); test `self-study-backup-limits.test.js`, E2E `self-study-source-backup.spec.js` |
| `ccd868a` | F3: `tasks.py`; test `test_self_study_source_formulas.py` |
| commit tài liệu kế tiếp | F5 và đồng bộ: T03, hồ sơ T14, `AGENTS.md` §10, PROGRESS, tệp này |

14 tệp (trần 15).

## 2. Quyết định của chủ dự án (2026-12-17)
1. F2 phương án A: nhập một phần có xác nhận rõ ràng; trần 24 MiB mỗi nguồn và 48 MiB cả gói giữ nguyên.
2. Tách kiểm tra metadata/tham chiếu khỏi kiểm hash byte; không tuyên bố đã xác minh hash của học liệu bị bỏ; không xóa học liệu hợp lệ đã có; ghi nguyên tử.
3. F3 phương án A: các bước còn lại chạy tiếp; `provider_error`, Retry, Cancel, recovery giữ nguyên.
4. Sửa kỳ vọng test cũ theo hành vi F3 mới mà không làm yếu mục tiêu của nó.
5. Giữ E2E và bản bàn giao; duyệt F5.
6. Chấp nhận đánh đổi claim phương án nhiễu của FF1.2 cho MVP; mở hai vé riêng, chưa làm: [#98](https://github.com/nguyennhan18/lesson-plan-generator/issues/98) (nhãn workspace), [#99](https://github.com/nguyennhan18/lesson-plan-generator/issues/99) (chi phí kiểm lại).

## 3. F2: hợp đồng đã làm
- Nhập mặc định gói vượt trần vẫn từ chối và không ghi gì. Lỗi là `SelfStudyOversizedPackError` (con của `SelfStudyDataError`, thông điệp cũ không đổi) kèm `leftOut` = [{ `source_id`, `display_name`, `bytes`, `reason: 'too_large'` }].
- Giao diện (`SelfStudyImportConfirm.jsx`) nêu từng nguồn sẽ bị bỏ và ghi rõ nội dung của chúng không được đọc hay kiểm hash. "Hủy, không nhập" hoặc Escape không ghi gì; "Nhập phần còn lại, bỏ các nguồn này" gọi `importSelfStudyBackup(text, { leaveOutOversizedSources: true })`.
- Nguồn bị bỏ theo quy tắc của lúc xuất: nguồn trên 24 MiB; các nguồn còn lại theo `source_id`, nguồn nào không vừa 48 MiB thì bị bỏ, nguồn nhỏ hơn đứng sau vẫn ở lại. Biên theo từng byte, kể cả hai kiểu đệm base64.
- **Hai loại kiểm tra, không trộn.** Với nguồn bị bỏ chỉ kiểm điều tệp **khai**: hình dạng nguồn và các mục học liệu (id, loại nội dung, dạng hash, có chuỗi `data_base64`), liên kết tệp gốc và snapshot, trùng lặp, và hash Bài học trích dẫn so với `content_sha256` của nguồn. Byte của chúng không được giải mã, không được băm; thông báo và tài liệu không nói chúng còn nguyên. Nguồn trong trần được giải mã và kiểm hash như nhập thường. Lỗi ở bất kỳ kiểm tra nào vẫn từ chối cả gói.
- Dung lượng vượt trần nằm ở học liệu không thuộc nguồn nào trong tệp là gói hỏng, từ chối thường (không có hộp thoại).
- Bảo toàn: không xóa, không ghi đè bản sao nguồn đã có (kiểm bằng test: bản sao cục bộ của nguồn bị bỏ giữ nguyên từng byte). Lịch sử, xác nhận chuyên môn và Bài học nhập đúng như nhập thường. Tệp sao lưu không bị đổi, nhập lại sau này vẫn được.
- Nguyên tử: thứ tự và cơ chế ghi không đổi (nguồn một giao dịch trước, rồi Bài học, Khóa học, lịch sử; lỗi giữa chừng thì nhập lại cùng tệp hoàn tất). Test: hết dung lượng khi nhập một phần thì chưa có gì được ghi và nhập lại hoàn tất.
- Kết quả: `result.sources.left_out`; nguồn bị bỏ cũng nằm ở `missing` với `reason: 'too_large'` trừ khi máy đã có đủ bản sao. Thông báo nêu tên và dung lượng, và không nhắc lại nguồn đó như "thiếu".
- Không đổi `MAX_*`, định dạng gói, `schema_version`, backend hay `api_contract.json`.

## 4. F3: hợp đồng đã làm
- Bước có dữ kiện nguồn bị từ chối lúc tới lượt chạy (mã `fact_changed`, `source_outdated`, `source_check_failed`...) chỉ thất bại riêng nó, không tốn lượt gọi. Tác vụ giữ trạng thái, các bước khác chạy tiếp và kết quả của chúng áp dụng được.
- `_settle_task` đặt tác vụ `paused` với `source_changed` khi không còn bước `pending` hay `in_flight` mà còn bước `failed`. Nó nằm trong cùng giao dịch với lúc bước lỗi, nên tác vụ không kẹt `running`; `reconcile` khi khởi động cũng áp quy tắc này.
- Không đổi: mọi lý do dừng khác (`provider_error`, `invalid_output`, `configuration_error`, `cap_reached`, `recovery_exhausted`, `user`) vẫn dừng ngay; Retry vẫn kiểm lại mọi bước chưa xong và trả `409 source_changed` khi còn bước không khớp; Cancel và recovery không đổi.
- Test cũ đã sửa kỳ vọng (đã được duyệt): `test_retry_checks_the_steps_still_waiting_too…` trước kỳ vọng bước 2 còn `pending`, nay bước 2 được thử và bị từ chối cùng nguyên nhân (`source_outdated`). Mục tiêu của test (Retry vẫn kiểm bước còn chờ và từ chối với `fact_changed` khi nguyên nhân bước 1 đã hết) giữ nguyên.

## 5. F5
T03 dòng 281 và 319 sửa lại cho đúng: `api_contract.json` đổi ở ba chỗ (`OutlineTarget.source_facts`, `pause_reason = source_changed`, `VerifyRequest.question`). Dòng 319 là sai sót của FF1.2.

## 6. Bằng chứng
- Backend `-m 'not corpus_integration'`: 853 passed, 4 deselected (trước FF2: 849). `make lint`: 1 kept, 0 broken. `npm test`: 368/368 (trước 359). Build đạt. **Toàn bộ E2E 93/93** (6,4 phút, tải 7–8), gồm `ban-lam-viec` và `recovery-helper` mà FF1.1/FF1.2 chưa chạy lại.
- TDD: F2 chia lát dọc (lỗi mang danh sách `leftOut` đỏ vì thiếu export; nhập một phần đỏ vì tùy chọn bị bỏ qua), các test biên, tham lam, kiểm tra điều tệp khai, bản sao cục bộ, nguyên tử xanh ngay vì mã đã khái quát từ lát đầu nên được kiểm bằng đột biến, không bằng đỏ trước. F3: đỏ trước (`provider.given == []`), xanh sau; thêm test hai worker sau đột biến.
- Đột biến thủ công: F2 14 (M1–M16 trừ hai số bỏ), F3 7. Sống sót ở lượt đầu: M7 (thiếu ca học liệu mồ côi), M14 và M15 (ca của tôi dựng sai: bỏ một học liệu làm nguồn rơi xuống dưới trần nên không còn là đường nhập một phần). Đã viết lại ca (biên dư 1000 byte, điều kiện đầu "gói vẫn vượt trần") và thêm ca mồ côi; cả ba bị bắt. F3: G3 (`queued`) không tới được nên bỏ khỏi mã; G4 (bỏ `in_flight`) bắt được nhờ test hai worker. E2E: bỏ tùy chọn khi đồng ý thì hai ca đỏ.
- Không chạy `/code-review` (dùng subagent, phiên cấm); tự rà diff.
- Không gọi LLM thật; chưa push; không đóng hay comment vé nào ngoài việc mở #98 và #99.

## 7. Hạn chế và việc kế
- Nhập một phần chỉ xử lý **vượt dung lượng**. Các lỗi toàn vẹn khác của gói (liên kết hỏng, hash lệch, base64 sai) vẫn từ chối cả gói; không có đường nhập "bỏ nguồn hỏng".
- Quy tắc chọn nguồn bị bỏ là tham lam theo `source_id`; người dùng không chọn nguồn nào ở lại. Nguồn lớn vẫn không có cách vào gói; chia nhiều tệp là backlog.
- `file.text()` và `JSON.parse` vẫn đọc cả tệp trước khi kiểm; không thêm trần theo kích thước tệp vì mọi trần chặt sẽ chặn đúng các gói cũ cần khôi phục.
- Chưa đo trần 24/48 MiB trên tài liệu giáo viên thật.
- F3: Retry không chạy một phần (vẫn từ chối khi còn bước không khớp); lối ra cho Mục lỗi vẫn là Hủy rồi tạo yêu cầu mới cho Mục đó. Bước nào dùng kết quả của bước khác (chưa có: `depends_on` luôn rỗng) sẽ cần xét lại quy tắc này.
- Đo tỉ lệ Đánh giá/Luyện tập/Bị chặn trên LLM thật vẫn sau Final Regression (hồ sơ T14, mục 2.1); #98 và #99 chờ phân loại.
