# Bàn giao — Offline Replay và sửa tập trung trước P2

Làm việc trên `feature/self-study-mvp`, từ HEAD `d159ad4`. Không gọi API thật trong phiên này. Không push, không merge. P2 chưa bắt đầu.

## Đã làm

- **Sửa phân loại lỗi trong Gateway (`e25b24e`).** Groq 400 `json_validate_failed` là đầu ra sai của model, nay là `invalid_ai_output` (trước là `generation_unavailable`). Một 429 có số token chứa 401 hoặc 403 (ví dụ `Used 7401`) bị gán nhầm `llm_configuration_error` nên task tạm dừng vĩnh viễn thay vì retry hoặc fallback. 401/403 nay chỉ tính theo mã trạng thái, 429/503/timeout vẫn là `generation_unavailable`. Kiểm bằng ngoại lệ thật của `openai` và `google-genai`. Đỏ trên Gateway cũ: 4 failed / 4 passed (chuỗi executor → engine) và 5 failed / 5 passed (bộ phân loại). Xanh sau sửa.
- **Chuỗi lỗi SDK → executor → task engine (offline).** 429, 503, deadline và timeout: thử một lần, retry một lần, fallback một lần rồi tạm dừng `provider_error` sau 3 lượt. 400 `json_validate_failed`: tạm dừng `invalid_output` sau 1 lượt. Không thêm backoff (xem Quyết định).
- **Ca claim gán sai loại (`bfe4c77`).** Khóa bằng test trên phản hồi thật.
- **Harness smoke không tự gọi API qua spawn.** Chạy lại bằng phản hồi trong fixture, chặn mọi kết nối mạng, đếm tiến trình nạp tệp. Có guard `__main__`: 4 tiến trình nạp tệp (cha và 3 worker spawn), đúng 1 lượt gọi, từ tiến trình cha. Đối chứng bỏ guard: 4 tiến trình cùng gọi, tức 3 lượt thừa, đúng nguyên nhân lỗi đã gặp. Harness nằm ở scratchpad ngoài repo nên không có test trong repo cho phần này.
- **Renderer (kiểm sơ bộ), đã ghi vào [#80](https://github.com/nguyennhan18/lesson-plan-generator/issues/80).** Learn chưa vẽ hình Toán nào.
- **Triage #78**, tạo issue: [#85](https://github.com/nguyennhan18/lesson-plan-generator/issues/85) đóng tab giữa lúc lưu (`bug`, `needs-triage`, cần chọn thiết kế); [#86](https://github.com/nguyennhan18/lesson-plan-generator/issues/86) UI không gửi `source_facts` (`bug`, `needs-triage`, nối với #77/#79); [#87](https://github.com/nguyennhan18/lesson-plan-generator/issues/87) test hai tab thật cho #78 (`enhancement`, `ready-for-agent`).

## Phân tích: claim gán sai loại

Câu thật: «Đạo hàm bậc hai của y = x^5 là», đáp án đúng 20x³, nhưng `claim.kind = "derivative"` (đạo hàm cấp một). Cổng toán chứng minh claim sai, nên câu bị chặn riêng (T08.AC04). Kiểm tra liên kết đề-claim (`binding_problem`) không phân biệt được: đề ghi đúng hàm, có chữ "đạo hàm", phương án đúng hiện đúng biểu thức. Vì vậy chặn thừa này chỉ giải quyết được bằng cách đổi thứ tự (kiểm liên kết trước phán quyết của Cổng) hoặc thêm quy tắc "đạo hàm bậc cao không gắn loại derivative", cả hai đổi hành vi của #68 nên cần chủ dự án duyệt. Không đổi Cổng toán, validator hay spec.

## Quyết định cần chủ dự án

1. **Claim gán sai loại:** giữ nguyên, hay chỉ thêm hướng dẫn vào prompt (không cần API thật để test hợp đồng prompt, cần một lượt thật để kiểm), hay đổi thứ tự liên kết rồi phán quyết (đổi #68).
2. **Backoff khi 429:** engine retry ngay cả khi provider báo "thử lại sau 24 s", nên lượt retry gần như chắc chắn thất bại và tốn một lượt. Thêm backoff theo `Retry-After` là thiết kế mới (liên quan circuit breaker, mục "Ask first" của AGENTS.md), chưa làm.
3. **#85 và #86:** chọn thiết kế trước khi giao agent.

## Blocker và chưa kiểm chứng

- Gemini: 503 liên tục trong smoke test, đường Gemini chưa kiểm bằng phản hồi thật.
- `gpt-oss-120b` có thể đã vượt mức 10 lượt (khoảng 5 lượt không đếm được, lỗi harness spawn); đối chiếu bảng dùng Groq. Không gọi lại model này.
- Task engine chưa chạy với LLM thật.
- Cổng nghiệm thu giáo viên và M1–M5 vẫn MISSING; không đánh PASS.
