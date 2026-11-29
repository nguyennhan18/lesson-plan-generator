---
status: superseded
superseded: 2026-11-29
---

> **Đã gỡ bỏ (2026-11-29, quyết định chủ dự án; xem ADR 0014).** Cơ chế Grounding with Google Search không dùng được trên free-tier: Gemini trả `429 RESOURCE_EXHAUSTED` ngay cả với một lượt gọi đơn lẻ, đổi model, thêm backoff hay giảm song song đều không hết lỗi (hạn mức Grounding tính riêng, theo project). `LLMGateway.research_*`, trường `web_sources` và schema `WebSourceRef` đã bị xóa khỏi mã và khỏi `api_contract.json`. Nội dung bên dưới chỉ giữ để tra lịch sử.


# Nghiên cứu nguồn ngoài qua Grounding with Google Search, tách khỏi RAG nội bộ tạm ngừng

Trước ADR này, mọi vai trò sinh nội dung (Dàn ý, Bộ slide, Kế hoạch bài dạy) chỉ được dùng kiến thức huấn luyện sẵn của Gemini và dữ kiện giáo viên nhập; `used_sources`/`source_refs` luôn phải là `[]` vì RAG nội bộ (`reviewed_sources.json`) tạm ngừng chờ con người duyệt nguồn (xem Current Status trong `PROGRESS.md`). Chủ dự án yêu cầu không ràng buộc AI theo một nguồn cố định nữa, mà cho AI tự nghiên cứu nguồn ngoài để trả lời/soạn nội dung chính xác hơn.

Quyết định: thêm một lớp nghiên cứu nguồn ngoài **độc lập, không thay thế** RAG nội bộ. `LLMGateway.research_sources()` gọi Gemini kèm tool Grounding with Google Search (không ép `response_schema`) để lấy văn bản nghiên cứu thật và trích dẫn web (`url`, `title`) qua `grounding_metadata`. Mỗi chuỗi sinh nội dung (Dàn ý, Bộ slide, Kế hoạch bài dạy — cả bản Bàn làm việc và chuỗi 3 vai trò cũ) gọi nghiên cứu **một lần**, nhúng kết quả vào khối `"[NGHIÊN CỨU NGUỒN NGOÀI]"` trong prompt của mọi vai trò trong chuỗi đó, và gắn danh sách trích dẫn vào trường mới `web_sources` trên schema cuối cùng trả cho giáo viên (`WorkbenchOutlineResponse`, `WorkbenchSlidesResponse`, `LessonPlanSchema`, `SlideDeckSchema`, `OutlineResponse`). `used_sources` và `source_refs` (RAG nội bộ) giữ nguyên quy tắc và cổng kiểm định cũ, không đổi.

## Considered Options

- **Gọi đồng thời tool Google Search và `response_schema` ép JSON trong một lệnh.** Bị loại: Gemini không bảo đảm hỗ trợ đồng thời tool grounding và JSON mode ép schema trong cùng một lệnh; không thể kiểm chứng trực tiếp bằng API thật ở thời điểm này (quota free-tier `GEMINI_API_KEY` đã hết, xem `demo-free-tier-only` trong bộ nhớ phiên làm việc), nên chọn phương án không phụ thuộc hành vi chưa xác minh.
- **Bỏ hẳn ràng buộc nguồn mà không gọi tìm kiếm thật.** Bị loại: Gemini sẽ chỉ trả lời từ kiến thức huấn luyện sẵn, giữ nguyên rủi ro bịa công thức/định lý như trước nhưng mất luôn cơ chế cảnh báo nguồn.
- **Gọi nghiên cứu riêng cho từng vai trò trong một chuỗi (3 lượt/chuỗi).** Bị loại: tốn gấp 3 lượt gọi AI mỗi chuỗi trên hạ tầng vốn đã giới hạn bởi hạn mức miễn phí (ADR 0001 hệ quả quota); một lượt nghiên cứu dùng chung cho cả chuỗi đủ để các vai trò tham khảo cùng ngữ cảnh.

## Consequences

- `research_sources()` không bao giờ ném lỗi; thất bại (hết quota, không có khoá, SDK lỗi...) trả về rỗng và chuỗi sinh nội dung tiếp tục như trước ADR này — không áp dụng ADR 0001 (Zero-Fallback) cho lớp bổ sung này vì nó không phải nội dung chính.
- Thêm trường `web_sources: list[WebSourceRef]` vào 5 schema, đổi `app/backend/tests/fixtures/api_contract.json` (chỉ thêm, không đổi/xoá trường cũ). Mọi thay đổi khoá OpenAPI tiếp theo trên các schema này vẫn cần qua `AGENTS.md` mục Boundaries.
- Giáo viên vẫn phải tự kiểm chứng `web_sources` — đây không phải nguồn đã qua con người duyệt như `reviewed_sources.json`; không được dùng để tự động đánh dấu bất kỳ mục nghiệm thu nào ở mục 2 `AGENTS.md` là `PASS`.
- Gate "RAG source" (mục 2 `AGENTS.md`, cần `reviewed_sources.json` khác rỗng và chữ ký người duyệt) nói về RAG nội bộ, không nói về `web_sources`; ADR này không thay đổi điều kiện đóng gate đó. Chủ dự án nên xem lại văn bản mục 2 nếu muốn `web_sources` tính vào một gate nghiệm thu khác.
- `OutlineResponse.web_sources` không xuất hiện trong `api_contract.json` vì hàm `generate_presentation_outline`/route `/api/v1/presentation/outline` đã bị thu hồi `410 Gone`; trường này chỉ có hiệu lực qua lời gọi hàm trực tiếp trong test, không qua API.
