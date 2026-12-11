# Bàn giao — Khắc phục sau Final Code Review của MVP tự học (2026-12-06)

Làm việc trên `feature/self-study-mvp`. HEAD khi bàn giao: `fad9220`, cây sạch trước phiên tài liệu này. Spec cha [#62](https://github.com/nguyennhan18/lesson-plan-generator/issues/62) không đóng và không sửa.

Kế hoạch đầy đủ, bằng chứng từng finding, Acceptance Criteria từng gói và chiến lược kiểm thử: [quyết định 2026-12-06](../decisions/self-study-review-fixes-2026-12-06.md). Phần ảnh hưởng nghiệm thu: mục 5 của [hồ sơ T14](../../docs/architecture/self-study-mvp-acceptance.md).

## Trạng thái

- Final Code Review đã xong (tuần tự, không subagent, không worktree, không gọi LLM thật). Tái hiện được B1, B2, B5 và R1 bằng probe cục bộ; B3, B4, B6, B8, R5 xác định bằng đọc mã và giới hạn đã ghi của #82/#86/#84.
- Chủ dự án đã duyệt Q1–Q8 và bốn điều chỉnh ngày 2026-12-06 (trần sao lưu, chặn câu khi nhiễu được chứng minh đúng, kiểm thử UUID cũ sang owner mới, W12 phải sửa nếu có mất dữ liệu thật).
- **S1 (W1–W3) đã triển khai ngày 2026-12-06** trên `feature/self-study-mvp`: `90c98ae` (W2), `4a9dafd` (W1), `a193dda` (W3). **S2 (W4–W7) đã triển khai ngày 2026-12-07**: `e29d571` (W4), `f902f6d` (W5), `ff43f2a` (W6), `8575fa8` (W7). Chưa push. P0 (W1–W7) đã xong. Bằng chứng và đột biến ở Update Log của PROGRESS. **S2.1** (`d505e17`, 2026-12-07): `get_store` tạo kho tác vụ đúng một lần (khoá toàn cục trong `core/recovery.py`). **S3 (W8) đã triển khai ngày 2026-12-07: `b474b7d`** (căn cước nguồn/dữ kiện theo tài liệu, khoá (owner, `source_id`), từ chối theo Mục). **S4 (W9) đã triển khai ngày 2026-12-07: `a5e59ca`** (UI xử lý `rejected_items`, cập nhật và gỡ nguồn khỏi Mục, cùng giao dịch với dấu vân tay). P1 (W8, W9) đã xong. **S5 (W10) đã triển khai ngày 2026-12-08: `a5d53d3`** (số mũ/chỉ số dưới DOCX/PPTX, PDF bị làm phẳng thành `unclear`, `EXTRACTION_VERSION = 2`). P2 đã xong. **Chủ dự án duyệt thêm S5.1 trước S6 (2026-12-08), tách S5.1a (W10.1) và S5.1b (W10.2).** **S5.1a (W10.1) đã triển khai ngày 2026-12-08: `acc2858`.** **S5.1b (W10.2) đã triển khai ngày 2026-12-08: `f7e7931`.** **S6 (W11) đã triển khai ngày 2026-12-09: `47ffd9e`.** P3 đã xong. **S7 (W12, #87) đã xong ngày 2026-12-11: `f4bf8a1`** (đua trong test, không mất dữ liệu, chỉ sửa test). P4 đã xong. Phiên kế tiếp là S8 (W13); S8 chưa làm.
- Phiên ghi kế hoạch (trước S1) chỉ ghi quyết định và cập nhật tài liệu: `project-management/decisions/DECISIONS.md`, `project-management/decisions/self-study-review-fixes-2026-12-06.md`, `docs/architecture/self-study-mvp-acceptance.md`, `project-management/PROGRESS.md` và tệp bàn giao này. Không chạy lại test (không đổi mã), không tạo vé, không push.
- **#76 không được ký khi P0–P2 chưa xong.** M1–M5, AC03 của #77, AC05 của #72/#75 và ngưỡng #94 trên PDF thật thứ hai vẫn `MISSING`; không phiên nào trong kế hoạch này được nâng chúng lên.

## Thứ tự và chia phiên đã duyệt

`P0 (W1–W7) → P1 (W8, W9) → P2 (W10) → P3 (W11), P4 (W12), P5 (W13)`. P1 phải xong **trước** P2: W10 tăng `EXTRACTION_VERSION` nên mọi nguồn bị trích xuất lại và chữ dữ kiện đổi; thiếu `fact_aliases`, căn cước theo tài liệu và UI cập nhật/gỡ nguồn thì mọi Mục trích dẫn dữ kiện chữ bị từ chối `422` và người dùng không có cách sửa.

| Phiên | Gói | Nội dung | Phụ thuộc |
|---|---|---|---|
| S1 ✅ | W1, W2, W3 | B2 giữ `blocked` khi sửa tay; R1 phương án nhiễu không khai mệnh đề; B4 lọc `kind` khi áp dụng kết quả | — |
| S2 ✅ | W4, W5, W6, W7 | B5 `resolve` trong khoá + tên tạm riêng; B8 `rememberSource` một giao dịch; R5 khoá `get_service`; B6 Learn gắn phiên bản | độc lập S1 |
| S3 ✅ | W8 | B3 backend: `source_id`/`fact_id` theo tài liệu, `fact_aliases`, tra cứu dẫn xuất theo owner, từ chối theo Mục | S1, S2 |
| S4 ✅ | W9 | B3 frontend: cập nhật dữ kiện từ nguồn, gỡ nguồn khỏi Mục, cùng giao dịch với dấu vân tay | S3 |
| S5 ✅ | W10 | B1 số mũ/chỉ số dưới ở `office_math`, PDF `unclear`, `EXTRACTION_VERSION = 2`, regression nhập Office | S3, S4 |
| S5.1a ✅ | W10.1 | Dữ kiện của bản trích xuất cũ không vào prompt: trích xuất lại từ tệp gốc đã lưu khi kiểm dữ kiện, `source_outdated`, kiểm lại khi bước chạy, `pause_reason = "source_changed"` (đổi hợp đồng đã duyệt), Retry kiểm trước | S5 |
| S5.1b ✅ | W10.2 | `nearby_text` DOCX/PDF (PDF `None`), PPTX nếu tái dùng được, style ký tự DOCX, `w:position` bảo thủ, `EXTRACTION_VERSION = 3` | S5.1a |
| S6 ✅ | W11 | R2 trần 24 MiB/nguồn và 48 MiB/gói, `too_large` qua kênh `missing`, xác nhận trước khi ghi gói thiếu | S5.1b |
| S7 ✅ | W12 | Điều tra #87 và sửa nếu có mất dữ liệu thật | S1–S6 |
| S8 | W13 | T03, hồ sơ T14, PROGRESS, AGENTS | S1–S7 |

Mỗi phiên tối đa 15 tệp. Một phiên = một gói. Một commit cho mỗi chủ đề; chỉ `git add` tệp có tên.

## S1 — đã xong (giữ lại để đối chiếu)

Gói W1, W2, W3 theo AC ở mục 3 của tài liệu quyết định:

- **W1 (B2):** `updateQuestion` trong `app/frontend/src/shared/storage/selfStudy.js` giữ `blocked`, `problems` và dòng lý do cấp Cảnh; `approveQuestion`, `confirmScene`, `submitAttempt` vẫn từ chối; `SelfStudyScenes.jsx` hiện lý do và chỉ dẫn "Tạo lại Cảnh này"; không có đường gỡ chặn ở client; không đổi `api_contract.json`.
- **W2 (R1):** trong `app/backend/src/lessonai/services/self_study/assessment.py`, tổng hợp mệnh đề thử cho từng phương án nhiễu từ `(function, kind)` của đáp án cộng biểu thức hiển thị của phương án, kiểm bằng `check_claim` đang có. `verified` ⇒ **chặn câu hỏi** (nhiều hơn một đáp án đúng), không cấp bằng chứng, không hạ xuống Luyện tập. `failed` ⇒ không đổi gì. Phương án **không chứa công thức** ⇒ bỏ qua. Có công thức nhưng **không kiểm chứng được** (mọi `cause`) ⇒ **không cấp bằng chứng máy**, câu xuống Luyện tập, không chặn. Không thêm route, không gọi LLM.
- **W3 (B4):** `findTask` trong `app/frontend/src/features/self-study/SelfStudyTasks.jsx` lọc theo `kind`; `applyCompletedStep` trong `app/frontend/src/shared/api/selfStudyApi.js` nhận `expectedKind` và từ chối kết quả khác loại mà không ghi gì.

Kết quả S1: xem mục "Ghi chú từ S1" bên dưới. TDD: test đỏ trước cho từng AC, rồi chỉ viết đủ mã để xanh; mỗi kiểm tra mới phải có một đột biến làm nó đỏ.

## Ghi chú từ S1 (cho S2 trở đi)

- **Phiên kế tiếp là S2 (W4–W7)**, độc lập với S1. HEAD sau S1: `a193dda` (cộng commit tài liệu của S1).
- W1 đóng thêm một khe ngoài mô tả B2: `confirmScene` trước đây chỉ từ chối Cảnh `blocked`, nên Cảnh `needs_review` còn câu bị chặn vẫn xác nhận được. Nay từ chối qua `hasBlockedQuestion`.
- W3: `applyCompletedStep`/`deliverStep` có tham số `expectedKind` **bắt buộc**; mọi đường áp dụng mới (S4/W9 nếu có) phải truyền loại bước.
- W2: câu có phương án nhiễu hiển thị công thức máy không đọc được nay xuống Luyện tập (không còn bằng chứng máy). Có thể làm số câu "đã kiểm bằng máy" giảm trên đề thật; chưa đo, thuộc nghiệm thu #76.
- **Dùng cổng E2E sạch** (ví dụ `LESSONAI_TEST_PORT=18083`). Ca `self-study-render.spec.js:140` đỏ 3 lượt ở cổng 18080 mà xanh ở ba cổng khác trên cùng mã; nguyên nhân chưa rõ (xem Update Log). Kiểm `lsof -i :<cổng>` trước khi chạy.
- Chạy backend ở worktree này: `GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LESSONAI_CONFIG_DIR="$(mktemp -d)" PYTHONPATH=app/backend/src /Users/nguyennhan18/Documents/Lesson-Plan-Generator/app/backend/venv/bin/python -m pytest -c app/backend/pyproject.toml ...`; `make lint LINT_IMPORTS=<venv>/bin/lint-imports PYTHON=<venv>/bin/python`. Một lượt backend đầy đủ ~2,5 phút, E2E ~4,5 phút.

## Ghi chú từ S2 (cho S3 trở đi)

- **Phiên kế tiếp là S3 (W8, B3 backend).** HEAD sau S2 (trước S2.1): `8575fa8` (cộng commit tài liệu của S2). W8 phụ thuộc S1, S2: cả hai đã xong.
- W4: `resolve` nay gọi `_lock_for(source_id)`; `_reextract` vẫn chạy dưới khoá của `import_source`. **Khoá là `threading.Lock` không tái nhập**: W8 không được gọi `resolve` (hoặc hàm nào lấy `_lock_for` cùng `source_id`) từ trong một vùng đã giữ khoá đó. Mọi ghi `meta.json` mới (ví dụ `fact_aliases` trong `_reextract`) phải đi qua `_write_meta`, đã có tên tạm riêng và `fsync`.
- **W8 phải điều chỉnh khoá nguồn (chủ dự án duyệt 2026-12-07, AC8 trong kế hoạch).** Hôm nay `source_id` gắn owner nên `_lock_for(source_id)` thực chất đã theo owner. Khi `source_id = uuid5(digest)` không còn owner, khoá đó thành **khoá chung giữa các owner**: đổi khoá thành (owner, `source_id`) (hoặc theo thư mục nguồn của owner). `resolve` hiện gọi `_lock_for` ngay sau kiểm UUID, **trước** khi biết nguồn có thật hay thuộc owner: phải kiểm sự tồn tại và quyền (đọc `meta.json` của đúng owner, không tạo gì) rồi mới lấy khoá, và đọc lại `meta` trong khoá. Nguồn không có hoặc của owner khác ⇒ `SourceNotFound`, **không** thêm mục nào vào bảng khoá (test khẳng định kích thước bảng khoá không đổi, kể cả qua HTTP). Chỉ `import_source` (tải lên hợp lệ) được tạo khoá cho nguồn chưa có. Thu hồi khoá: backlog.
- W5: `rememberSource` giữ bản ghi nguồn lưu **lần đầu** (`existing?.source ?? source`) và chỉ thêm học liệu; đã có test. `updateRow` chạy `change` đồng bộ trong `onsuccess`: **không `await` trong đó** (giao dịch IndexedDB tự kết thúc khi không còn yêu cầu chờ).
- W6 + S2.1: `get_service` khoá toàn cục `_services_lock` (không theo từng store); `reconcile(startup=True)` chạy trong khoá nên các yêu cầu đầu tiên chờ nhau. `core/recovery.get_store()` nay có `_stores_lock` toàn cục: kho mới được tạo và migrate đúng một lần, kho mở lỗi không bị lưu. Hai test W6 không còn tạo store trước.
- W7: `learnVersion(record, versionId?)` và `confirmedVersions(record)` thay cho cách chọn theo `active_version_id`; mọi đường mở Learn mới phải truyền `versionId` của bản đang chọn. `SelfStudyOutline` giữ `persistedVersionIds` (đặt lại sau mỗi `saveSelfStudyLesson`): nút "Học" dựa vào đó chứ không dựa vào `saveState`.
- **Bất thường ca Bảng biến thiên không tái hiện trên môi trường sạch** (cổng 18080 kiểm `lsof` trống: ca đó 8/8, cả `self-study-render.spec.js` 30/30; toàn bộ E2E ở 18086 74/74). Nguyên nhân chưa được xác minh; giữ ghi nhận cho S7. Vẫn kiểm `lsof -nP -iTCP:<cổng>` và tiến trình `uvicorn`/`playwright` sót lại trước mỗi lượt E2E.
- Cách chạy đa luồng và đột biến trong S2 (để S3 dùng lại): test dùng `ThreadPoolExecutor` + `threading.Barrier`; cửa sổ đọc–ghi được kéo dài bằng cách bọc `_write_meta` (W4) hoặc `TaskService.__init__`/`reconcile` (W6) với `time.sleep`. Đột biến áp từng cái một lên tệp thật rồi khôi phục (không dùng `git stash`).

## Ghi chú từ S3 (cho S4 trở đi)

- **Phiên kế tiếp là S4 (W9, B3 frontend).** HEAD sau S3: `b474b7d` (cộng commit tài liệu của S3). W9 phụ thuộc S3: đã xong. Không đổi API contract; mọi thứ dưới đây là JSON tự do trong `targets[]` hoặc hành vi server.
- **Hợp đồng W9 phải dùng.** Tác vụ Cảnh có Mục bị từ chối trả 202 và `targets[0].rejected_items = [{item_id, code, message, fact_id, replacement_fact_id?}]`; `item_ids`, `items`, `source_facts` của target đã bỏ các Mục đó và `task.steps` chỉ có Mục còn lại. UI chưa đọc trường này: **W9/AC4 phải hiện rõ Mục nào và vì sao** (`message` tiếng Việt, `code` máy đọc được). Mã: `source_not_found` (nguồn không thuộc owner), `fact_not_found`, `fact_not_reconciled` (hình hay đoạn chưa/không còn đối chiếu; có `replacement_fact_id` nếu id còn trong nguồn), `fact_changed` (chữ hoặc vị trí đổi sau trích xuất lại; `replacement_fact_id` là dữ kiện mới để hiện cạnh chữ cũ — chữ mới lấy từ bản trả về của lần nhập lại nguồn). Mọi Mục bị từ chối → 422 `invalid_request` với thông điệp nêu từng `[item_id]`. Yêu cầu **Dàn ý** vẫn bị từ chối cả yêu cầu khi một dữ kiện sai.
- Dữ kiện trong tác vụ là **dữ kiện của máy chủ**, không phải bản client gửi: sau khôi phục từ gói kiểu cũ, `source_facts` trả về mang `source_id`/`fact_id` mới (cùng chữ, cùng vị trí). W9 phải ghi lại `source_refs` và dấu vân tay theo bản trả về trong cùng giao dịch (AC3) thay vì giữ id cũ.
- Căn cước: `source_id` giống nhau cho mọi owner nhập cùng tệp; **chỉ thư mục của owner quyết định ai đọc được**. Asset id (uuid4) vẫn theo từng owner và từng lần nhập: client không được giả định asset id giống giữa hai owner, kể cả khi `source_id` giống. Với nguồn đã lưu dưới id cũ gắn owner, nhập lại đúng tệp trả về chính nguồn đó (id cũ), không phải id mới.
- `fact_aliases` nằm trong `meta.json` của nguồn, **không** nằm trong phản hồi nhập (`ImportResponse` là `extra="forbid"`); client chỉ biết ghép chữ cũ–mới qua `replacement_fact_id` của `rejected_items`. Nếu W9 cần ghép sớm hơn (trước khi gửi tác vụ), cần một kênh mới và phải xin duyệt vì đụng contract.
- Địa chỉ cấu trúc (đã ghim bằng test): DOCX `body:<chỉ số con của body>` (khoá `address` riêng của parser, bị bỏ khỏi phản hồi), PPTX `slide:<n>:<paragraph|table>:<thứ tự>` và `slide:<n>:figure:<thứ tự>`, PDF `page:<n>`, hình DOCX `figure:<thứ tự>`. **W10 (S5) tăng `EXTRACTION_VERSION`: `_reextract` sẽ dựng lại id cho nguồn dùng id cũ và ghi alias**; nguồn đã dùng id mới sẽ giữ nguyên id nếu số và vị trí đoạn không đổi. Thay đổi cách đánh địa chỉ về sau cũng phải đi qua `fact_aliases`.
- Khoá nguồn: `_LOCKS` khoá theo `(owner_key, source_id)`; `_lock_for(owner, source_id)` chỉ gọi sau khi xác nhận nguồn tồn tại cho owner (resolve) hoặc trong đường nhập hợp lệ. Vẫn là `threading.Lock` không tái nhập: không gọi `resolve` từ trong vùng giữ khoá nhập. Thu hồi khoá: backlog.
- Hạn chế đã ghi ở Known Issues của PROGRESS ("Hạn chế của S3"): UI chưa đọc `rejected_items` (khoảng trống giữa S3 và S4), bảng khoá không thu hồi, hình kiểu cũ không khớp theo nội dung, gói id mới → owner có thư mục id cũ bị `fact_not_found`.
- Test E2E đọc `meta.json` trực tiếp (`e2e/self-study-sources.spec.js`) phải tìm thư mục theo `source_id` **và** `original_asset_id` (một lượt chạy có nhiều owner cùng id). Cách chạy đột biến trong S3: một script ngoài repo áp từng cặp (mẫu cũ, mẫu mới) lên tệp thật rồi khôi phục từ bản sao (không dùng `git stash`).

## Ghi chú từ S4 (cho S5 trở đi)

- **Phiên kế tiếp là S5 (W10, B1).** HEAD sau S4: `a5e59ca` (cộng commit tài liệu của S4). P1 (W8, W9) đã xong nên W10 được phép tăng `EXTRACTION_VERSION`: mọi Mục trích dẫn dữ kiện chữ đã có đường xử lý trên UI. **Không đổi mã backend ở S4**; không có API mới.
- Nơi đặt mã W9: thuần túy ở `shared/storage/selfStudy.js` (`removeItemSources`, `applyFactDecisions`, `sourceChangeNotice`, `itemSceneImpact`, `sceneReplacementImpact`) và `shared/api/selfStudyApi.js` (`rejectedItemsOf`, `rejectionAdvice`, `reconcileItemFacts`); giao diện ở `features/self-study/SelfStudyItemSources.jsx` (mới), `SelfStudyScenes.jsx` (panel Mục bị từ chối, cảnh báo thu hồi khi tạo lại) và `SelfStudyOutline.jsx` (`changeSources` lưu ngay qua `save`). Nếu W10 đổi chữ dữ kiện, các Mục cũ sẽ bị `fact_changed` ở lần tạo Cảnh kế tiếp: **luồng này đã có E2E** (`e2e/self-study-source-recovery.spec.js`, ca đầu), W10 nên thêm một ca tương tự cho số mũ/chỉ số dưới thay vì sao chép logic.
- `reconcileItemFacts` đọc, không ghi, và không đoán (xem comment hàm). Nếu W10 làm máy chủ đổi `kind` hoặc `locator` của dữ kiện thì kiểm lại quy tắc ghép theo vị trí (`placeKey`: loại vị trí + chỉ số, cùng `kind` dữ kiện, mỗi bên đúng một ứng viên; hình chỉ ghép theo mã hoặc nội dung giống hệt).
- **E2E phục vụ `app/frontend/dist`**: khi làm đột biến giao diện phải `npm run build` trước mỗi lượt, nếu không đột biến không vào trình duyệt và "sống sót" giả (S4 đã dính một lần).
- Playwright so `getByLabel`/`hasText` theo chuỗi con, không phân biệt hoa thường: nhãn hay lời báo mới (ví dụ chứa "đã lưu" hoặc "Nguồn của Mục N") có thể làm ca cũ vi phạm strict mode. Kiểm bằng cả bộ E2E sau mỗi thêm nhãn.
- Hạn chế của S4 ở mục Known Issues của PROGRESS (nhất là: lý do từ chối lấy từ tác vụ Cảnh mới nhất; ghép chỉ sau khi chọn lại tệp; chưa có người dùng thật thao tác). AC05 của #75, AC03 của #77 và ngưỡng #94 vẫn MISSING; #76 vẫn không ký được khi W10 chưa xong.
- Cách chạy đột biến S4: một script ngoài repo (thư mục tạm của phiên) áp từng cặp (mẫu cũ, mẫu mới) lên tệp thật, chạy `node --test tests/self-study-item-sources.test.js`, rồi khôi phục từ bản sao; 3 đột biến tương đương được giải thích ở Update Log.

## Ghi chú từ S5 (cho S6 trở đi)

- *(Đã thay bằng quyết định S5.1 ngày 2026-12-08: phiên kế tiếp sau S5 là S5.1a, rồi S5.1b, rồi S6. Bốn điểm cần quyết dưới đây đã được quyết, xem mục 2 của kế hoạch.)* **Phiên kế tiếp từng là S6 (W11, R2: trần 24 MiB/nguồn, 48 MiB/gói, `too_large` qua kênh `missing`, xác nhận trước khi ghi gói thiếu).** HEAD sau S5: `a5d53d3` (cộng commit tài liệu của S5). W11 chỉ phụ thuộc S5 về thứ tự; S5 không đổi mã frontend nào ngoài E2E và tệp mẫu, nên `selfStudySources.js`, `selfStudyStore.js`, `SelfStudyOutline.jsx` giữ nguyên như sau S4.
- Định dạng mới của chữ nguồn: `x$^{2}$`, `u$_{1}$`, `a$_{n+1}{}^{2}$` (một span cho một đoạn nâng/hạ liền nhau). Mọi chuỗi chữ nguồn có thể chứa `$`: test hoặc nhãn mới dựa trên chữ nguồn phải dùng chuỗi chính xác hoặc regex, và `MathText` mới là nơi dựng (ô nguồn và so sánh chữ cũ/mới cố ý hiện chữ thô).
- `EXTRACTION_VERSION = 2`. Test nào cần "bản kế tiếp" phải dùng `sources.EXTRACTION_VERSION + 1` (như `reextract_with` ở `test_self_study_source_identity.py`), không gán số cứng. Bản 1 dựng lại được bằng cách tắt `office_math.SCRIPT_MARKS` và `office_math._baseline_mark` (`as_version_one` ở `test_self_study_source_formulas.py`); E2E làm tương tự bằng `page.route` + ghi `meta.json` (`servedByVersionOne`).
- **Bẫy đột biến Python: `.pyc` cũ.** Đột biến giữ nguyên kích thước tệp (đổi một ký tự) rồi khôi phục trong cùng giây thì `.pyc` của bản đột biến vẫn hợp lệ (CPython so mtime theo giây và kích thước), và backend của lượt sau chạy mã đột biến. S5 gặp một lần ở E2E. Chạy đột biến với `PYTHONDONTWRITEBYTECODE=1` (cả lệnh Playwright, vì webServer kế thừa biến môi trường) hoặc xoá `__pycache__` sau khi khôi phục. Kết quả đột biến của S1–S4 với đột biến cùng kích thước chưa được kiểm lại theo bẫy này: lượt kế sau mỗi đột biến luôn ghi tệp mới nên chỉ trạng thái **sau** chuỗi đột biến mới có thể sai, và các lượt test đầy đủ cuối mỗi phiên đều xanh.
- **Cần chủ dự án quyết (không làm ở S5, ghi ở "Hạn chế của S5" của PROGRESS):** (1) nguồn bản 1 chỉ được trích xuất lại khi người dùng nhập lại đúng tệp; cho tới khi đó chữ phẳng vẫn là dữ kiện vào prompt (máy chủ có tệp gốc nên có thể trích xuất lại không cần người dùng, nhưng là đổi quy tắc #95); (2) ghép hình #95 "tất cả hoặc không" theo `nearby_text`: PPTX có số mũ trên slide có hình thì mọi hình đã đối chiếu của tệp phải đối chiếu lại (tệp 04: 2/86 hình đổi `nearby_text`); (3) `nearby_text` của hình DOCX/PDF vẫn phẳng và vẫn vào prompt như nội dung dữ kiện hình; (4) số mũ khai trong style ký tự DOCX không được đọc.
- AC05 của #75, AC03 của #77 và ngưỡng #94 trên PDF thật thứ hai vẫn MISSING. Ngưỡng của bộ phát hiện PDF mới cũng cần PDF Toán thật thứ hai (cùng chỗ thiếu với #94).

## Ghi chú từ S5.1a (cho S5.1b trở đi)

- **Phiên kế tiếp là S5.1b (W10.2):** `nearby_text` DOCX bằng văn bản của đoạn qua `_get_docx_paragraph_text`, không cắt, `None` khi đoạn `unclear` hoặc có đối tượng nhúng; PDF luôn `None` (thiếu `nearby_text` không phải bằng chứng hình không có điều kiện Toán: phải kiểm cách prompt và UI trình bày); PPTX chỉ khi tái dùng được logic hiện có; style ký tự DOCX (`rStyle`, `pStyle`, `basedOn`, `docDefaults`); style bảng có `vertAlign` và `w:position` trên run chữ thì `unclear`; `EXTRACTION_VERSION = 3`. HEAD sau S5.1a: `acc2858` (cộng commit tài liệu của S5.1a).
- **S5.1b phải cập nhật `AGENTS.md` §10** (dời từ S5.1a vì giới hạn 15 tệp): nguồn bản cũ cũng được trích xuất lại khi máy chủ kiểm dữ kiện (`stored_source`, tệp gốc đã lưu, `source_outdated`), bước kiểm lại `source_facts` khi chạy và chạy với bản chuẩn, `pause_reason = "source_changed"`, Retry kiểm trước. Viết theo mã tại HEAD lúc đó (T03 đã ghi hợp đồng này).
- Từ S5.1a, **nâng `EXTRACTION_VERSION` làm mọi nguồn cũ được trích xuất lại ngay lần đầu máy chủ kiểm dữ kiện của nó**, không chờ người dùng nhập lại. Với bản 3 (đổi `nearby_text`), quy tắc #95 làm hình đã đối chiếu của nguồn PDF (và DOCX có đoạn chứa hình đổi chữ) mất `resolved` ngay ở lần kiểm đó: Mục trích dẫn hình sẽ bị `fact_not_reconciled` theo Mục và Retry của tác vụ đang chờ bị `409 source_changed` cho tới khi hình được đối chiếu lại. Đo trên kho mẫu trước khi bật.
- Test cần nguồn "lưu bởi bản cũ" mà vẫn dựng được Dàn ý phải tạo Dàn ý khi bản đó còn là bản hiện hành (backend: tạo tác vụ khi `as_version_one` còn bật, rồi `undo`; E2E: `servedByVersionOne` giữ số phiên bản của máy chủ, `serverUpgraded` đặt 1 sau khi xác nhận Dàn ý). Tác vụ tạo thẳng qua `TaskService` phải dùng nguồn của chính owner tác vụ, vì bước kiểm lại theo owner đó.
- Bộ test có ca kiểm nhiều tác vụ chạy chậm (~1 phút mỗi lượt các tệp nguồn/tác vụ): lượt đột biến 17 cái mất khoảng 15 phút. Đột biến chỉ được tính bị bắt khi nền đang xanh (S5.1a gặp một ca đỏ sẵn làm bốn đột biến trông như bị bắt).

## Ghi chú từ S5.1b (cho S6 trở đi)

- **Phiên kế tiếp là S6 (W11, R2):** trần 24 MiB/nguồn, 48 MiB/gói, `too_large` qua kênh `missing`, xác nhận trong ứng dụng trước khi ghi gói thiếu (AC ở mục P3 của kế hoạch). HEAD sau S5.1b: `f7e7931` (cộng commit tài liệu của S5.1b). S5.1b chỉ đổi `SelfStudySources.jsx` ở frontend (ghi chú thiếu chữ quanh hình); `selfStudySources.js`, `selfStudyStore.js`, `SelfStudyOutline.jsx` giữ nguyên như sau S4.
- `EXTRACTION_VERSION = 3`. Test cần nguồn "lưu bởi bản 2" ghi lại `meta.json` như bản 2 để lại (`as_stored_by_version_two` ở `test_self_study_source_formulas.py`: chữ phẳng của style, chữ slide cắt 160) rồi để máy chủ tự trích xuất lại; E2E dùng `servedByVersionOne` + `serverUpgraded(source, 2)` (hằng `CURRENT` trong `self-study-source-recovery.spec.js` phải đổi khi nâng phiên bản).
- **Lên bản 3 làm hình đã đối chiếu của mọi nguồn PDF có hình và của PPTX có slide dài hơn 160 ký tự mất `resolved` và đổi id** ngay lần đầu máy chủ kiểm dữ kiện của nguồn đó (đo kho mẫu: 377/377 và 73/73). Người dùng phải đối chiếu lại và gắn lại hình; Cảnh đã gắn vẫn mở vùng cắt cũ. Nếu chủ dự án thấy chi phí này quá cao thì việc cần làm là "đối chiếu riêng từng hình" trong backlog, không phải hạ phiên bản.
- `DocxStyles` (`parsers/office_math.py`) là chỗ duy nhất đọc thuộc tính run DOCX theo style; mọi thuộc tính run mới (ví dụ chữ ẩn) nên đọc qua `run_value` để có cùng thứ tự ưu tiên. `docx_parser.document_styles(part)` lưu theo part bằng `WeakKeyDictionary`.
- Đột biến S5.1b chạy bằng script ngoài repo trên tệp thật với `PYTHONDONTWRITEBYTECODE=1`; tệp test S5.1b chạy ~30 s nên một lượt 30 đột biến backend mất ~10 phút. Đột biến làm vòng lặp vô hạn cần giới hạn thời gian ở tầng script.
- Chưa có DOCX thật có số mũ khai trong style (kho mẫu: 0 `vertAlign` trong `styles.xml`) và vẫn chưa có PDF Toán thật thứ hai; AC05 #75, AC03 #77, ngưỡng #94 giữ MISSING.

## Ghi chú từ S6 (cho S7 trở đi)

- **Phiên kế tiếp là S7 (W12, #87):** điều tra ca `e2e/self-study-scenes.spec.js` "hai tab thật cùng áp dụng một kết quả (#87)" (lưu commit, lệnh, trình duyệt, số lượt đỏ/tổng lượt, trace trong `reports/<thư mục mới>`); mất dữ liệu thật thì **bắt buộc sửa** kèm test đỏ trước; không retry, không skip, không nới assertion. Giữ cả bất thường ca Bảng biến thiên (`self-study-render.spec.js:140`, ghi ở S1/S2). HEAD sau S6: `47ffd9e` (cộng commit tài liệu của S6). S6 không đổi backend, API, `api_contract.json` hay `schema_version` của gói.
- Nơi đặt mã W11: hằng và logic ở `shared/storage/selfStudySources.js` (`MAX_SOURCE_BYTES`, `MAX_PACK_BYTES`, `buildSourcePack`, `refuseOversizedPack` trong `parseSourcePack`, `describeMissingSources`, `isBase64`); hộp thoại và hook ở `features/self-study/SelfStudyBackupConfirm.jsx` (`useBackupDownload`, `saveText` dời từ `SelfStudyOutline.jsx`). **Mọi đường ghi tệp sao lưu mới phải đi qua `offer` của `useBackupDownload`**, không gọi `saveText` thẳng, để không quay lại kiểu "ghi tệp trước, báo thiếu sau".
- Regex `BASE64` cũ tràn stack ở học liệu lớn hơn ~3,2 MiB (đo bằng Node 26): đã thay bằng `isBase64` (độ dài bội của bốn + `/^[A-Za-z0-9+/]*={0,2}$/`). Đừng đưa lại nhóm lặp `(?:…{4})*` vào kiểm tra chuỗi lớn.
- Test cần gói ở sát trần phải dùng byte thật (`sizedSource` trong `tests/self-study-backup-limits.test.js` đệm tệp gốc cho đủ tổng byte); không hạ hằng để test rẻ hơn. Cả tệp test chạy ~13 s, một lượt E2E của `self-study-source-backup.spec.js` ~1 phút.
- Đột biến S6: hai script ngoài repo (module chia sẻ chạy `node --test`, giao diện chạy `npm run build` rồi Playwright cho đúng các ca W11). **Bộ lọc `-g` phải chọn trúng ca**: lượt đầu một đột biến "sống" chỉ vì bộ lọc bỏ sót ca đường một Bài học. E2E phục vụ `app/frontend/dist`, nên phải build lại sau mỗi đột biến và sau khi khôi phục.
- Hạn chế của S6 ở Known Issues của PROGRESS (nhất là: trần tính trên tổng mọi học liệu; gói cũ vượt trần bị từ chối cả gói; chưa có trần theo kích thước tệp khi đọc; chưa kiểm hiệu năng bộ nhớ gần 48 MiB). AC05 của #75, AC03 của #77, ngưỡng #94 và M1–M5 vẫn MISSING.

## Ghi chú từ S7 (cho S8)

- **Phiên kế tiếp là S8 (W13, tài liệu):** T03, hồ sơ T14, PROGRESS, AGENTS (AC ở mục P5 của kế hoạch). HEAD sau S7: `f4bf8a1` (cộng commit tài liệu của S7). S7 chỉ đổi `e2e/self-study-scenes.spec.js`; không đổi mã sản phẩm, backend, API hay `schema_version`.
- Kết luận #87: đua trong test (rào chắn chỉ giữ lần đọc đầu trong hai lần đọc kết quả của mỗi tab; biên nhận của tab thắng dọn payload trước lần đọc thứ hai của tab kia). Không mất dữ liệu nên AC2 không bật. Hồ sơ T14 (S8) nên ghi #87 là đã điều tra, ca hai tab nay xác định; **không** nâng dòng nào đang `MISSING`.
- Ba mục mới ở Known Issues cần chủ dự án quyết, S8 chỉ ghi lại, không sửa: (1) Bảng biến thiên có thể vượt khung chờ 5 s của E2E khi máy tải nặng (có trace ở Bàn làm việc: `visuals/bbt` 5021 ms); lượt đỏ S1 của ca tự học vẫn chưa xác minh; (2) cảnh báo nhập gói sao lưu lỗi bị lượt đọc đầu của màn hình danh sách xoá (lỗi sản phẩm có sẵn, tái hiện xác định 3/3, không mất dữ liệu); (3) tab thua của #87 hiện nguyên văn lỗi máy chủ khi payload đã dọn.
- **Lượt E2E đầy đủ cuối S7 là 87/89**: hai ca đỏ ở trên, không chạy lại để lấy màu xanh. S8 chỉ đổi tài liệu; nếu chạy E2E thì so với con số này và ghi tải máy (`uptime`) cùng kết quả, vì hai ca đó nhạy với tải.
- Cách đo của S7 (dùng lại được): sao chép spec sang `e2e/zz-probe-*.spec.js` bằng script chèn đoạn đo hoặc trễ vào đúng một ca (không sửa tệp gốc), chạy `-g` đúng ca, rồi xoá bản sao; đột biến sản phẩm áp lên tệp thật, `npm run build` sau mỗi đột biến và sau khi khôi phục. Script ở `reports/self-study-87-w12-2026-12-10/` (cục bộ).

## Ghi chú từ S7.1 (cho S8)

- **Phiên kế tiếp vẫn là S8 (W13, tài liệu).** HEAD sau S7.1: `1cf0401` (cộng commit tài liệu của S7.1). S7.1 đổi mã giao diện (`SelfStudyOutline.jsx`, `listRead.js` mới) và test; không đổi backend, API hay `schema_version`.
- Vé **#97** (cảnh báo nhập sao lưu bị `refresh()` xoá) đã sửa ở `474947b` nhưng vé còn mở: chưa push. Hồ sơ T14 nên ghi nó là đã sửa và có test, **không** nâng dòng `MISSING` nào.
- Bảng biến thiên: khung chờ riêng `SERVER_FIGURE_TIMEOUT` (25 s, `e2e/serverFigure.js`) cho hai assertion chờ bảng do máy chủ dựng; căn cứ ở Update Log. Nguyên nhân lượt đỏ S1 vẫn **chưa xác minh**; đừng ghi là đã giải thích.
- Backlog mới: giảm số tiến trình `spawn` của Bảng biến thiên; thông báo dễ hiểu cho tab thua khi payload đã dọn. Chưa làm, không chặn nghiệm thu.
- Lượt E2E cuối S7.1 là **91/91** ở cổng 18080 (tải 11–18); một lượt đỏ chưa giải thích của ca #97 ở lần chạy đầu (1/50, tải ~56) đã ghi ở Update Log.
- Hạn chế: chưa có test giao diện cho việc `refresh()` bỏ kết quả lượt đọc cũ (chỉ unit test của `latestRead`).

## Ghi chú từ S8 (cho Final Review)

- **S8 (W13) xong ở S8: chỉ tài liệu**; kế hoạch S1–S8 đã chạy hết. Bản bàn giao cho Final Review: [self-study-final-review-2026-12-11.md](self-study-final-review-2026-12-11.md). S8 không chạy lại test; số liệu kiểm thử là của S7.1 (91/91 E2E).
- Không dòng `MISSING` nào được nâng; US5 giữ `MISSING` kèm ghi chú hiện trạng. #76 chưa ký.

## Lệnh xác minh mỗi phiên

```bash
GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LESSONAI_CONFIG_DIR="$(mktemp -d)" PYTHONPATH=app/backend/src \
  app/backend/venv/bin/python -m pytest -c app/backend/pyproject.toml app/backend/tests -m 'not corpus_integration'
make lint
npm --prefix app/frontend test
npm --prefix app/frontend run build
LESSONAI_CONFIG_DIR="$(mktemp -d)" LESSONAI_TEST_PORT=18080 LESSONAI_SELF_STUDY_PROVIDER=fake \
  npm --prefix app/frontend run test:e2e
```

Worktree này không có `app/backend/venv`: dùng trình thông dịch của checkout chính và truyền `LESSONAI_TEST_PYTHON` cho Playwright.

## Ràng buộc giữ nguyên cho mọi phiên

- Không subagent, không worktree mới, không gọi LLM thật, không push, không merge.
- Không tạo vé GitHub trừ khi chủ dự án yêu cầu riêng (S7.1 tạo #97 theo yêu cầu).
- Không xoá, bỏ qua hay nới test để lấy màu xanh; không thêm retry cho ca chập chờn.
- Không tự đánh PASS các AC còn `MISSING` và không đóng M1–M5.
- Không đổi `api_contract.json`, `schema_version`, giới hạn upload/worker hay dependency mà không xin duyệt riêng (AGENTS §9).
- Bốn ca `corpus_integration` và mọi ca cần tài liệu giáo viên thật không chạy được ở các phiên này: ghi lại là không chạy, không coi là đạt.

## Việc còn chờ chủ dự án hoặc đầu vào bên ngoài

- Tài liệu giáo viên thật đã ẩn danh: DOCX Toán có ảnh nổi/neo, PDF có lớp chữ kèm hình, Bài giảng v2/v3 — cần cho AC03 của #77, AC05 của #72/#75 và ngưỡng #94.
- Chữ ký chuyên môn Toán 12, biên bản thiết bị thật, người duyệt nguồn RAG: M1–M5.
- Phương án "byte giống hệt thì cùng ảnh" cho EMF/WMF (#95) vẫn chờ quyết định, ngoài phạm vi W1–W13.
