# Demo Tự học: phát lại phản hồi LLM thật

Demo chạy giao diện Tự học thật trên backend thật. Riêng lượt gọi LLM được thay bằng câu trả lời thật đã ghi trong smoke test ngày 2026-12-03 (Groq `gpt-oss-120b` và `gpt-oss-20b`, tệp `app/backend/tests/fixtures/self_study_real_llm_2026-12-03.json`). Câu trả lời đã ghi vẫn đi qua đúng executor, bước làm sạch JSON, schema, cổng Cảnh và Cổng toán của sản phẩm. Vì vậy màn hình hiện đúng những gì hệ thống làm với các câu trả lời đó, kể cả phần bị từ chối hay bị chặn.

Demo không gọi model nào, không cần khóa API và không tốn lượt free tier.

## Chạy

Từ thư mục gốc repo, mở hai terminal:

```bash
make demo-backend    # backend ở 127.0.0.1:8000, LESSONAI_SELF_STUDY_PROVIDER=replay, khóa API để trống
make demo-frontend   # Vite ở http://localhost:5173 với VITE_LESSONAI_DEMO=replay
```

Mở `http://localhost:5173`. Bản demo vào thẳng màn hình Bài học tự học và hiện dải "Chế độ demo" ở mọi màn hình tự học.

- Kho tác vụ và khóa ký của demo nằm ở `DEMO_CONFIG_DIR` (mặc định `/tmp/lessonai-demo`), tách khỏi cấu hình thật. Đổi bằng `make demo-backend DEMO_CONFIG_DIR=...`.
- Worktree không có venv riêng: `make demo-backend PYTHON=<đường dẫn tới venv>/bin/python`.
- Cổng 5173 bận: chọn cổng khác cho cả hai lệnh, ví dụ `make demo-backend DEMO_PORT=5175` và `make demo-frontend DEMO_PORT=5175`, rồi mở `http://localhost:5175`. Vite chạy `--strictPort` nên báo lỗi khi cổng bận, thay vì tự sang cổng mà máy chủ không cho phép (lỗi "Origin không được phép").
- Mỗi lượt phát lại chờ đúng độ trễ đã đo của lượt thật (tối đa 6 giây), để bảng tác vụ hiện trạng thái "Đang chạy" như khi gọi thật. Tắt bằng `LESSONAI_SELF_STUDY_REPLAY_LATENCY=0`.

## Bộ có Lời giảng (2026-12-21)

`make demo-backend DEMO_REPLAY_SET=loi-giang-2026-12-21` phát lại bộ ghi thứ hai (`app/backend/tests/fixtures/self_study_real_llm_2026-12-21.json`). Dàn ý vẫn là bản ghi ngày 2026-12-03. Phần Cảnh được hỏi lại Groq `gpt-oss-120b` thật ngày 2026-12-21 bằng prompt Cảnh v3: mỗi khối có thêm **Lời giảng** (`narration`), tức lời thầy cô nói khi học sinh xem khối đó.

- Ở **Học**, Lời giảng hiện dưới nội dung đang xem, ghi rõ "AI tạo". Nút **Đọc to** dùng giọng tiếng Việt có sẵn trong trình duyệt (không gửi đi đâu). Máy không có giọng tiếng Việt thì nút bị tắt.
- Lời giảng của một **câu hỏi** chỉ hiện sau lượt nộp đầu hoặc khi đã mở lời giải. Bản ghi thật cho thấy model có thể nói luôn đáp án: câu tự kiểm «Giới hạn … bằng» có lời giảng kết thúc bằng đáp án $0$.
- Lời giảng sửa tay được ở khung Cảnh học. Sửa thì thu hồi xác nhận chuyên môn như mọi lần sửa Cảnh.
- Kết quả bộ này: "Kiểm tra nền tảng" có 5 Cảnh đều sẵn sàng. "Đạo hàm của hàm số lũy thừa" có 6 Cảnh; Cảnh nâng cao cần duyệt vì câu hàm hợp bị Cổng toán chặn (mệnh đề có ký tự `[`). "Cực trị của hàm số bậc ba" có 5 Cảnh, trong đó Cảnh đồ thị bị chặn vì biểu thức dùng tham số `a` chưa khai báo. **Tạo lại** một Cảnh của Mục 2 cho ra một Cảnh bị chặn.

## Kịch bản trình diễn

1. Bấm **Bài học mẫu (demo)**. Tên và hai mục tiêu được điền sẵn. Bấm **Lưu**, rồi **Cho phép khôi phục tác vụ** nếu được hỏi.
2. Ở khung **Tạo Dàn ý bằng AI**, giả định người học và ô "Thêm Mục kiểm tra nền tảng ngắn" đã được điền đúng yêu cầu đã gửi cho LLM. Bấm **Xem số lượt dự kiến**, rồi **Xác nhận và tạo Dàn ý**. Sau khoảng 3 giây, bấm **Áp dụng Dàn ý AI**. Dàn ý 5 Mục là câu trả lời thật của `gpt-oss-120b`.
3. Bấm **Xác nhận Dàn ý**. Ở khung **Cảnh học**, hai Mục có bản ghi qua được cổng đã được chọn sẵn. Tạo Cảnh, chờ tác vụ **Hoàn tất** rồi bấm **Áp dụng Cảnh AI**. Kết quả hiện ra:
   - Mục "Đạo hàm của hàm số lũy thừa" có 6 Cảnh từ trực quan tới nâng cao. Câu về $x^4$ có đáp án được Cổng toán kiểm chứng; nhãn "đã kiểm bằng máy" chỉ hiện sau khi bấm vào Cảnh "Luyện tập cơ bản" để máy chủ kiểm lại (#98). Câu "tốc độ tại $t=2$" chỉ dùng để luyện tập vì đề không nêu hàm $s(t)$. Câu "đạo hàm bậc hai của $x^5$" bị chặn riêng vì model gắn nhầm loại `derivative` nên Cổng toán chứng minh mệnh đề đó sai.
   - Mục "Kiểm tra nền tảng" (prompt v1) có Cảnh đồ thị rỗng bị chặn. Các Cảnh còn lại vẫn học được.
4. Bấm **Học** để vào Learn: gợi ý từng mức, lời giải, chấm điểm chỉ với câu đủ căn cứ.
5. Tùy chọn, để cho thấy hệ thống từ chối đầu ra sai. Chọn riêng Mục "Cực trị của hàm số bậc ba" rồi tạo Cảnh. Câu trả lời đã ghi của `gpt-oss-20b` sai cấu trúc, nên tác vụ tạm dừng với lý do "AI trả kết quả sai cấu trúc" (`invalid_ai_output`) và không có nội dung nào bị đổi.

## Phạm vi của bản ghi

| Yêu cầu | Câu trả lời phát lại |
|---|---|
| Dàn ý: mục tiêu "Đạo hàm của hàm số lũy thừa" và "Cực trị của hàm số bậc ba", người học "Học sinh lớp 12 ôn tập chương Ứng dụng đạo hàm", có Mục kiểm tra nền tảng, không có nguồn | `gpt-oss-120b` lượt 1 (hợp lệ, 5 Mục) |
| Cảnh "Kiểm tra nền tảng" | `gpt-oss-120b` lượt 2 (prompt v1; 1 Cảnh bị chặn) |
| Cảnh "Đạo hàm của hàm số lũy thừa" | `gpt-oss-120b` lượt v2-1 (prompt v2; 6 Cảnh) |
| Tạo lại một Cảnh của "Đạo hàm của hàm số lũy thừa" | `gpt-oss-120b` lượt v2-2 (1 Cảnh, giữ `scene_id`) |
| Cảnh "Cực trị của hàm số bậc ba" | `gpt-oss-20b` lượt 7 (sai cấu trúc, bị từ chối) |

Một yêu cầu không có trong bảng sẽ tạm dừng ở bước đó với mã `replay_not_recorded`. Các trường hợp này gồm mục tiêu khác, giả định người học khác, Mục đã sửa tiêu đề hay ý, yêu cầu kèm dữ kiện nguồn, và Mục "Bài tập tổng hợp" hay "Tự đánh giá và tổng kết" (lượt ghi không dựng Cảnh cho hai Mục này). Demo không mượn câu trả lời của yêu cầu khác và không tự bịa nội dung. Màn hình nói rõ là không có câu trả lời ghi sẵn và không hiện nút Retry, vì thử lại cũng dừng ở đúng chỗ đó.

Yêu cầu Dàn ý được lấy lại đúng từ lệnh gọi của harness smoke test. Tệp fixture không lưu prompt, nên ánh xạ Cảnh theo Mục được suy từ nội dung câu trả lời: các Cảnh của lượt 2 bám đúng ba ý của Mục "Kiểm tra nền tảng".

## Diễn tập tự động

```bash
cd app/frontend
LESSONAI_CONFIG_DIR="$(mktemp -d)" npx playwright test -c playwright.demo.config.js
```

Cấu hình này khởi động backend ở chế độ phát lại (không độ trễ) cùng Vite ở chế độ demo, rồi chạy hai kịch bản trong `e2e-demo/`. Cổng 8000 và 5173 phải trống. Bộ E2E thường (`npm run test:e2e`) không chạy thư mục này.

## Không phải bằng chứng nghiệm thu

Demo chỉ cho thấy cách sản phẩm xử lý một nhóm nhỏ câu trả lời LLM đã ghi. Nó không thay cho đợt Real LLM Evaluation, không chứng minh chất lượng nội dung, và không đóng cổng nghiệm thu nào do con người phụ trách (M1–M5, chữ ký giáo viên).
