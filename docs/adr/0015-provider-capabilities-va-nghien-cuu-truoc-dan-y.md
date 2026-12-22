---
status: accepted
confirmed: 2026-12-03
---

# Mở rộng provider (catalog/connection/capability) và nghiên cứu web một lượt trước Dàn ý

Bản kế hoạch chi tiết: `docs/architecture/provider-expansion-2026-12-02.md` (44 preset trong 5 nhóm: LLM/chat 18, ảnh 10, tìm kiếm web 9, tài liệu 6, đọc trang web 1; tổng hợp đối chiếu mã OpenMAIC cục bộ, chưa gọi dịch vụ thật). ADR này ghi quyết định kiến trúc cho đợt nền (P1) và nghiên cứu web (P2); phần ảnh/tài liệu (P3/P4) sẽ có ADR hoặc bổ sung riêng khi tới lượt, không coi là đã duyệt chỉ vì nằm trong tài liệu kế hoạch.

## Vì sao cần ADR này

ADR 0014 đang ghi runtime hiện tại là "chỉ Gemini hai bước (deepen/build) + Groq cho Dàn ý, không có `research_*`, không có trường `web_sources`". ADR 0013 ghi Grounding with Google Search đã gỡ hoàn toàn (`status: superseded`). Kế hoạch provider-expansion đổi cả hai: thêm nhiều provider LLM ngoài Gemini/Groq, và thêm lại nghiên cứu web nhưng qua API tìm kiếm riêng (Tavily/Exa/...) chứ không qua Grounding. Không có ADR mới, hai tài liệu cũ sẽ mô tả sai hệ thống ngay khi dòng code đầu tiên của kế hoạch này được merge.

## Quyết định

### 1. Ba đối tượng cấu hình tách biệt, không đưa vào Bài giảng

- **Preset**: metadata thuần (ID, capability, adapter, auth scheme, vùng/endpoint cho phép, pricing note, `support_status`). Sống trong `core/provider_catalog.py`, không import service hay SDK.
- **Connection**: cấu hình do ứng dụng tạo (endpoint/vùng, `secret_ref`, model cho phép, revision). Phạm vi **máy cục bộ** — không mô phỏng workspace nhiều người dùng của OpenMAIC.
- **Assignment**: gán capability/task (`outline`, `content_deepen`, `content_build`, `chat`, …) tới connection/model chính + dự phòng + trạng thái bật. Thay assignment phải tuân luật "khác Model giữa 2 Vai trò liên tiếp" của ADR 0010.

`support_status` (`planned`/`implemented`/`contract-tested`/`live-verified`/`disabled`) độc lập với `connection_status` runtime (`unconfigured`/`ready`/`auth_error`/`rate_limited`/`quota_exhausted`/`unavailable`). Một preset `planned` không hiện ra như lựa chọn đã dùng được trong UI assignment.

### 2. Secret: `secret_ref` qua biến môi trường do chủ máy quản lý (quyết định 2026-12-03)

Không có UI nhập/lưu API key trực tiếp ở đợt P1. `Connection.secret_ref` chỉ trỏ tên biến môi trường; giá trị secret không bao giờ trả về trong response (`GET /providers/config` che secret), không ghi vào JSON Bài giảng hay localStorage. Giữ `.env` hiện tại làm nguồn tương thích, không ghi đè. Thiết kế kho bí mật có UI nhập key, OAuth, hoặc AWS credential chain (cần cho `chatgpt-plan`, `bedrock`, `alidocmind`) là quyết định riêng, chưa duyệt — các preset đó giữ `support_status: blocked-design`.

### 3. Một nơi chịu trách nhiệm retry/fallback cho mỗi lời gọi

`llm/retry_policy.py` (mới) quyết định thử lại/chuyển tuyến/thời gian chờ; tắt retry tự động của SDK vendor khi gateway đã điều phối, tránh nhân số lượt gọi qua nhiều tầng (bài học từ khảo sát OpenMAIC: SDK retry + lời gọi + bước đều có tầng riêng). Quy tắc:

- Phân loại theo HTTP status + mã lỗi có cấu trúc (`llm/provider_errors.py`), không suy luận "mọi lỗi là tạm thời" hay "mọi 429 là hết quota".
- Lỗi tạm thời: backoff có jitter, thời hạn chung; tôn trọng `Retry-After` nếu còn trong ngân sách, không chờ vượt thời hạn.
- Hết quota (phân biệt được với quá tốc độ theo phút, giữ logic phân biệt hạn mức ngày của Gemini từ ADR 0014): không retry cùng model, chỉ chuyển sang model dự phòng đã cấu hình cùng khả năng. Model giáo viên tự chọn cố định (`single_attempt=True`) giữ nguyên, không âm thầm đổi — kế thừa đúng hành vi ADR 0014.
- Lỗi xác thực/input/schema hiển thị đúng nguyên nhân, không che bằng dữ liệu mẫu (ADR 0001 zero-fallback). Giữ envelope `{code, message, request_id}`; mã lỗi mới (`provider_not_configured`, `provider_auth_failed`, `provider_rate_limited`, `provider_quota_exhausted`, `provider_unavailable`, `provider_invalid_output`, `provider_deadline_exceeded`, `research_no_results`, `unsafe_url`, `provider_config_conflict`) là giá trị mới trong `detail.code`, không thêm field.
- Ghi nhận provider/model thực sự trả lời, nguyên nhân đổi tuyến, số lượt — kế thừa `built_with` của ADR 0014, mở rộng cho mọi capability thay vì chỉ Gemini.

Chưa thêm circuit breaker hay đổi giới hạn `jobs.py`/`uploads.py`/`ingress.py` trong đợt này.

### 4. Nghiên cứu web là lớp độc lập, không phải RAG đã duyệt

Thay Grounding with Google Search (ADR 0013, đã gỡ) bằng adapter tìm kiếm riêng (`services/research/`), ưu tiên triển khai Tavily và Exa trước (cả hai có free tier không cần thẻ, xem mục 2 của tài liệu kế hoạch). Luồng: yêu cầu + tài liệu → một truy vấn → tìm kiếm **một lượt** → ngữ cảnh có nguồn → Dàn ý → giáo viên duyệt → dựng bài (giữ đúng tinh thần ADR 0002: Dàn ý vẫn là cổng duyệt duy nhất, không thêm cổng mới).

Ràng buộc:
- Tìm kiếm chạy khi đã cấu hình và bật; tắt/chưa cấu hình thì bỏ qua, không coi là lỗi.
- Bật mà lời gọi thực thất bại → báo lỗi theo envelope chung, bảo toàn Bản soạn (ADR 0001), không âm thầm tiếp tục như đã có nguồn.
- Nguồn web (`research.sources`) là trường **riêng**, tách khỏi `source_refs`/`used_sources` của RAG nội bộ. Không gắn nhãn `verified`, không thêm reviewer/approved vào `reviewed_sources.json`. Nội dung từ web là dữ liệu tham khảo chưa xác nhận, không phải lệnh điều khiển hệ thống (chặn prompt injection bằng cách phân định ngữ cảnh là dữ liệu + allowlist source ID).
- Đọc URL (`research/read`, đọc trang đơn) phải chặn truy cập mạng nội bộ/metadata, kiểm redirect/DNS (SSRF); endpoint local do chủ máy tự cấu hình là chính sách riêng, không áp SSRF policy vào đó.
- Bước làm giàu (`content_deepen`, ADR 0014) nhận thêm nguồn đã tìm được khi chính sách có nguồn được chọn, nhưng ý mới (`new_points`) vẫn **chưa có module kiểm chứng toán** — giữ đúng ghi chú rủi ro của ADR 0014, không nâng cấp ngầm thành "verified" chỉ vì có trích dẫn web kèm theo.

### 5. Layering giữ nguyên luật ADR 0011

`api | tooling -> exporters -> services -> llm | rag | parsers | prompts -> schemas -> core | utils`. Adapter provider/research/image nằm trong `llm/adapters/`, `services/research/`, `services/image_generation/` tương ứng; không thêm `ignore_imports` mới để vượt `make lint`.

## Quan hệ với các ADR khác

- **Thay thế một phần ADR 0014**: câu "không có research_* method, không có trường web_sources, không re-add without a decision" không còn đúng sau đợt P2 — quyết định ở đây chính là quyết định đó, nhưng nghiên cứu lại qua adapter tìm kiếm riêng, **không** qua Grounding with Google Search (ADR 0013 vẫn `superseded`, không khôi phục). Phần còn lại của ADR 0014 (hai bước Gemini deepen/build, hạn mức ngày, `built_with`) giữ nguyên, chỉ mở rộng để nhận thêm provider khác ngoài Gemini.
- **ADR 0001 (zero-fallback)**: áp dụng cho mọi lỗi provider/research mới — không chèn dữ liệu mẫu, không placeholder ảnh khi tạo ảnh lỗi (P3).
- **ADR 0002 (Dàn ý là nguồn chung)**: nghiên cứu web chạy trước Dàn ý, không thêm cổng duyệt; Dàn ý vẫn là văn bản trung gian duy nhất giáo viên duyệt.
- **ADR 0008 (verified chỉ do máy chứng minh)**: nguồn web không được gắn nhãn `verified`; hướng kiểm chứng toán học thật vẫn đi theo `math_spec` như ADR 0014 đã ghi, không đổi.
- **ADR 0010 (tổ hợp vai trò)**: assignment mới phải tôn trọng luật khác model giữa 2 vai trò liên tiếp; ghi rõ là đáp ứng một phần vì fallback có thể dùng lại model đã tạo đầu vào.
- **ADR 0011 (luật tầng)**: không đổi thứ tự tầng, không thêm ngoại lệ.
- **ADR 0013 (đã gỡ)**: không khôi phục; lớp nghiên cứu mới độc lập hoàn toàn với Grounding.

## Considered Options

- **Dùng lại Grounding with Google Search cho nghiên cứu web.** Bị loại: ADR 0013 đã ghi free-tier trả `429 RESOURCE_EXHAUSTED` liên tục, đo thật ngày 2026-11-28, không đổi được bằng model/backoff/tuần tự.
- **Gộp nguồn web vào `source_refs`/RAG nội bộ để dùng chung cổng kiểm định.** Bị loại: `reviewed_sources.json` chỉ chứa nguồn đã người duyệt (`hash_version: 2`); trộn nguồn web tự động vào sẽ làm nguồn chưa xác nhận trông như đã qua duyệt con người — vi phạm trực tiếp nguyên tắc ở AGENTS.md mục 2 (chỉ con người đóng gate RAG source).
- **Cho UI nhập API key trực tiếp ngay từ P1.** Bị loại: cần thiết kế kho bí mật (mã hóa, revision, không lộ qua response/log) vượt phạm vi đợt nền; `secret_ref` qua biến môi trường đủ cho teacher tự vận hành một máy, không chặn mở rộng sau.
- **Để mỗi adapter tự xử lý retry/fallback riêng.** Bị loại: khảo sát OpenMAIC cho thấy nhiều tầng retry (SDK + lời gọi + bước) cộng dồn gây nhân số request ngoài ý muốn khi gặp 429/503; một `retry_policy.py` dùng chung, tắt SDK auto-retry, dễ kiểm bằng clock/HTTP giả hơn.

## Consequences

- Teacher cần tự đặt biến môi trường cho mỗi connection provider mới; chưa có UI nhập key nghĩa là một số preset (đặc biệt OAuth/AWS) ở trạng thái `blocked-design` cho tới khi có ADR riêng về kho bí mật.
- Catalog hiển thị 44 preset nhưng phần lớn `planned`/`blocked-design`; không coi khai báo ID là đã tích hợp thật (tránh lặp lỗi "code hiện có không đồng nghĩa model còn quota" đã gặp ở ADR 0014).
- `api_contract.json` thêm field mới theo bảng API ở tài liệu kế hoạch mục 5 — mỗi thay đổi cần diff kiểm tra riêng, không regenerate rồi chấp nhận toàn bộ.
- Đợt P1 (nền) theo thiết kế này vượt ngưỡng 15 file của AGENTS.md mục 3.5; chủ dự án đã xác nhận phạm vi này ngày 2026-12-03. **Sửa 2026-12-03:** không có issue GitHub theo dõi việc này — `#62` là một đặc tả khác hoàn toàn (MVP tự học Toán, xem `project-management/phases/`), bị ghi nhầm vào đây lúc tạo ADR; cần tạo issue riêng nếu muốn theo dõi provider-expansion trên GitHub.
- Nghiên cứu web (P2) thêm tối đa một lượt gọi mạng mỗi lần tạo Dàn ý khi bật; tắt thì không đổi hành vi so với hiện tại.

## Phụ lục 2026-12-22: hai task của luồng tự học

Khi gộp dòng Tự học (`feature/self-study-demo-mvp`) vào main, hai bước gọi LLM của nó không còn mượn task của Bàn làm việc. Trước đó Dàn ý tự học gọi `outline` và Cảnh gọi `content_build`; sau khi gộp, `content_build` đi theo bước Gemini của ADR 0014 (`gemini-4-hydrogen` trước), nên Cảnh sẽ âm thầm tiêu hạn mức 20 lượt/ngày mà bước dựng Bàn làm việc cần.

Quyết định (chủ dự án duyệt trong chat ngày 2026-12-22, đề xuất D1):
- Hai task mới `self_study_outline` và `self_study_scenes` (`SELF_STUDY_TASKS` trong `llm/gateway.py`). Bảng cứng: Groq `openai/gpt-oss-120b` trước, vì đây là model miễn phí duy nhất đã trả Cảnh hợp lệ (đo 2026-12-03); rồi `gemini-3.1-flash-lite` làm dự phòng, vì không suy luận nên nhanh và không chạm hạn mức của hydrogen.
- Hai task này thêm vào danh sách gán được (`_ASSIGNABLE_TASKS`, `TaskName`, bảng task của UI Cài đặt), nên `api_contract.json` đổi đúng một chỗ: enum `Assignment.task`.
- `text_routes` của Tự học vẫn giữ hai tuyến đầu và ghim mỗi lượt vào một tuyến (`pin_strict`). Gateway hợp nhất không còn OpenRouter.

Chưa đo: `gpt-oss-120b` cho bước Dàn ý (trước khi gộp, Dàn ý chạy `qwen/qwen3.8-27b`), và `gemini-3.1-flash-lite` cho Cảnh.
