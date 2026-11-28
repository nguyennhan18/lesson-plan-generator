---
status: accepted
confirmed: 2026-11-28
---

# Làm giàu nội dung có nguồn giữa Dàn ý đã duyệt và sản phẩm cuối

Từ Dàn ý đã duyệt, Bộ slide và Kế hoạch bài dạy của Bàn làm việc đi qua một bước làm giàu nằm bên trong cùng một lần bấm "Tạo bài giảng", không thêm cổng duyệt nào cho giáo viên:

1. **Lập Dàn ý** — Groq `openai/gpt-oss-120b` (không đổi). Giáo viên duyệt, đây vẫn là cổng duy nhất.
2. **Làm giàu nội dung** — Gemini `gemini-4-hydrogen` (`GEMINI_DEEPEN_MODEL`, `task_type="content_deepen"`, `services/generation/content_deepen.py`); tự thử lại tối đa 2 lần, chờ 4 giây, khi gặp lỗi tạm thời (429/503/504):
   - **2a, tìm nguồn theo từng Mục:** `LLMGateway.research_grounded()` (Google Search grounding) chạy riêng cho mỗi Mục có `kind` thuộc `ONLY_RESEARCH_KINDS` — chỉ "Kiến thức trọng tâm" (lý thuyết, khái niệm, công thức), không tra cứu Mục khởi động, luyện tập, trắc nghiệm hay tổng kết. Chạy **tuần tự từng Mục một** (`RESEARCH_WORKERS = 1`), không gọi song song, để không dồn nhiều request vào cùng một thời điểm và chạm trần quota theo phút của free-tier (ghi nhận thật ngày 2026-11-28: 2 lượt gọi cách nhau 13 mili-giây đã gây 429; gọi lại tuần tự cách nhau vài giây thì qua). Kết quả gồm các **tuyên bố có nguồn**: đoạn văn trong câu trả lời kèm các nguồn web mà Google nói đã đỡ đoạn đó (`grounding_supports`). Lỗi thật thì dừng hẳn.
   - **2b, chọn ý:** Gemini nhận, cho mỗi Mục, danh sách tuyên bố đánh số (không có URL) và chỉ trả `EnrichedOutline` là số thứ tự tuyên bố đúng chủ đề (`schemas/enriched_outline.py`). Ý mới là **nguyên văn tuyên bố đó** kèm đúng nguồn Google đã gắn cho nó; model không viết lại nội dung và không ghi URL. Số thứ tự sai Mục, trùng ý gốc hoặc vượt tối đa 3 ý mới mỗi Mục thì bị loại và ghi log. Mọi ý gốc của giáo viên được giữ nguyên.
3. **Dựng Bộ slide / Kế hoạch bài dạy** — Gemini `gemini-4-hydrogen` (`GEMINI_BUILD_MODEL`, **cùng model với bước 2**, xem ngoại lệ ADR 0010 bên dưới), nhận Dàn ý đã làm giàu. Lựa chọn model trong Cài đặt của giáo viên vẫn được ưu tiên nếu có.

Lý do: nội dung chuyên môn cần có nguồn truy vết được ở backend. Ý mới không do model viết mà là đoạn văn mà chính Google đã gắn với nguồn, nên không thể gắn nhầm URL hay bịa nội dung.

## Quan hệ với các ADR khác

- **ADR 0002:** giữ nguyên tinh thần. Không có văn bản trung gian nào hiện ra, không thêm cổng duyệt; dữ liệu vẫn chảy một chiều từ Dàn ý. Đổi ở chỗ mỗi sản phẩm tốn thêm hai lượt gọi nội bộ (2a, 2b), nên luồng chính chạy chậm hơn.
- **ADR 0010 — ngoại lệ được chấp nhận (quyết định chủ dự án 2026-11-28):** luật "khác Model giữa 2 Vai trò liên tiếp" ban đầu được áp bằng `GEMINI_DEEPEN_MODEL="gemini-3.8-flash"` khác `GEMINI_BUILD_MODEL="gemini-4-hydrogen"`. Đo thật cho thấy `gemini-3.8-flash` không ổn định trên free-tier (503 "high demand" / 429 quota, lặp lại cả ở phép đo 2026-11-24 và 2026-11-28). Vì chỉ có đúng 2 model Gemini đã pin, chủ dự án chọn: cả 2 bước dùng chung `gemini-4-hydrogen`, **bỏ qua** luật khác-Model của ADR 0010 cho riêng cặp này. Hệ quả chấp nhận: nếu bước dựng gặp đúng loại lỗi mà bước làm giàu vừa mắc (cùng model), nó sẽ không "nhìn khác" được lỗi đó.
- **ADR 0013:** `research_grounded()` và `research_sources()` giờ ném lỗi khi không gọi được; chỉ trả kết quả rỗng khi gọi thành công mà không có gì. Bước 2a gọi thẳng `research_grounded()` nên lỗi chặn luồng (ADR 0001). Bốn nơi còn lại (`outline.py`, `workbench_outline.py`, `lesson_plan.py`, `slides.py`) đổi sang `research_sources_best_effort()` và giữ đúng hành vi cũ. Ở `workbench_slides.py` và `workbench_lesson_plan.py`, bước 2a thay cho lượt tìm best-effort cũ (không tìm hai lần cho cùng một bài).
- **ADR 0001:** lỗi ở 2a, 2b hoặc 3 trả lỗi phân loại (`classify_generation_error`), Dàn ý đã duyệt không đổi. Exception thật (loại, thông điệp, traceback) được ghi ở server qua logger `lessonai.content_deepen` và `lessonai.llm`; giáo viên chỉ thấy thông báo tiếng Việt, hợp đồng lỗi `api_contract.json` không đổi.

## Considered Options

- **Giữ best-effort cho cả bước tìm nguồn mới.** Bị loại theo quyết định của chủ dự án: lỗi tìm nguồn phải dừng, không âm thầm bỏ qua.
- **Hiện bước làm giàu thành một cổng duyệt riêng.** Bị loại: thêm một lần chờ và một màn hình, ngược lý do của ADR 0002.
- **Bắt mọi ý ở cả sáu chỗ cũ phải kèm nguồn.** Bị loại: ở đó nghiên cứu chỉ là một khối văn bản nhúng vào prompt, muốn gắn nguồn theo từng ý phải thêm `source_url` vào `SlideSchema` và `LessonPlanSchema`, kéo theo `content_quality.py` và `projectStore.js`. Để làm riêng nếu chủ dự án muốn.

## Consequences

- Bộ slide và Kế hoạch bài dạy cần `GEMINI_API_KEY` còn hạn mức. Thiếu khóa, hết quota hay mất mạng ở bước 2 thì không tạo được bài (trước đây vẫn tạo được bằng Groq). Mỗi lần tạo tốn một lượt Gemini cho mỗi Mục cần tra cứu (2a), một lượt chọn ý (2b, bỏ qua khi không Mục nào có tuyên bố có nguồn) và một lượt dựng (3). Một Dàn ý bốn Mục thường tốn khoảng 4 đến 5 lượt Gemini. Sinh lại slide của một Mục tốn 3 lượt.
- Ngân sách lượt gọi của ADR 0010 phải tính lại; hạn mức Gemini miễn phí là điểm nghẽn.
- Bộ slide và Kế hoạch bài dạy trả `web_sources` chỉ gồm nguồn thật sự được ý mới trích.

## Giới hạn đã biết

- Ý mới được Google gắn với nguồn, nhưng Google chỉ nói "nguồn này đỡ đoạn này", chưa phải bằng chứng toán học. Việc chọn tuyên bố có đúng chủ đề của Mục hay không vẫn do model quyết định; code chỉ chặn số thứ tự sai và chặn mọi nội dung hay URL do model tự thêm. Giáo viên vẫn phải kiểm chứng.
- URL từ grounding thường là liên kết chuyển hướng của Google, không phải trang gốc.
- Nếu Gemini không trả `grounding_supports` cho một truy vấn (chưa kiểm chứng với truy vấn tiếng Việt), Mục đó không có tuyên bố có nguồn nào và chỉ giữ ý gốc. Đây là hành vi an toàn, không phải lỗi.
- Bước 2 và bước 3 nay cố ý dùng chung `gemini-4-hydrogen` (xem ngoại lệ ADR 0010 ở trên) — không còn tình huống "lỡ trùng model" nữa, mà là lựa chọn chủ ý đổi lấy độ ổn định free-tier.
- Đã gọi thử với khóa thật ngày 2026-11-28: cả `gemini-3.8-flash` và `gemini-4-hydrogen` đều tồn tại và trả lời được, kể cả kèm tool Google Search — không còn nghi ngờ gì về tên model. Nhưng `gemini-3.8-flash` lúc thì 503 "high demand", lúc thì OK, không có quy luật rõ ràng trong phiên đo. `gemini-4-hydrogen` ổn định hơn trong các lượt đo đó nhưng mẫu còn nhỏ (vài lượt), chưa đủ để khẳng định chắc chắn cho lâu dài.
- Chạy thử nguyên luồng (`/api/v1/workbench/slides`) ngày 2026-11-28 sau khi đổi model + thêm backoff: bước 2a tự thử lại đúng như thiết kế (log có dòng "đang chờ 4s để thử lại") nhưng vẫn `429 RESOURCE_EXHAUSTED` ở cả 2 lần — nhiều khả năng do đã dùng hết hạn mức *trong ngày* từ chính các lượt gọi debug trong phiên làm việc đó, không phải lỗi tạm thời backoff sửa được. **Chưa xác nhận được bằng chạy thật là toàn bộ chuỗi Groq→Gemini→Gemini hoàn tất trót lọt** — cần thử lại khi quota hồi.
