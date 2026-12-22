# Demo Readiness: MVP tự học chạy trực tiếp trên macOS (2026-12-19)

> HEAD trước phiên `f3e1978` (cây làm việc sạch lúc bắt đầu), nhánh `feature/self-study-mvp`, **chưa push** (`git rev-list --left-right --count origin/feature/self-study-mvp...HEAD` ra `0 66`: đi trước 66 commit, không tụt lại). Một phiên, tuần tự: không subagent, không worktree mới, không dependency, **không gọi LLM sinh nào** (chỉ hai lượt metadata `models.list` tới Google và Groq, mục 4.1), không đổi mã sản phẩm, test, workflow CI hay `api_contract.json`. Giữ `spawn` mặc định; hoãn xác minh Ubuntu, AC8 và tối ưu forkserver; không chạy lại toàn bộ regression (không có lý do: không đổi mã).
> **M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING; #76 chưa ký; AC8 vẫn CHƯA XÁC MINH.** Phiên này không đổi trạng thái nghiệm thu nào.
> Mã lỗi của phiên: `DR-C*` (cấu hình, chặn LLM thật), `DR-K*` (bẫy khởi động), `DR-H*` (hiển thị và hành vi trong luồng).
> **Cập nhật sau Demo Fix (2026-12-19; [bản bàn giao](demo-fix-2026-12-19.md)).** `DR-H1`, `DR-H2`, `DR-H3`, `DR-H5` và `DR-H7` **đã sửa**; `DR-H4` cố ý **không** sửa (dựng nó là đoán công thức). Các mục 1, 3, 6.3 và 9 bên dưới giữ nguyên làm bản ghi tình trạng **trước** Demo Fix; mục 6.3 có ghi chú trạng thái cuối mỗi dòng. Số "3 trong 16 bước" của `DR-H7` đo ở trạng thái cuộn dư; đo lại ở đầu mỗi bước trên mã chưa sửa là **14/17** (nút "Tiếp") và 4/4 (nút "Nộp câu trả lời"). Lời khuyên "thu nhỏ trình duyệt khi chiếu 720p" (mục 3) nay chỉ còn cần khi vùng nội dung của trình duyệt thấp hơn 720 px (đo ở Demo Fix mục 2.5). Cảnh đã lưu trước bản sửa `DR-H1` không được vá.
> **Cập nhật sau probe P1 (2026-12-20; [bản bàn giao](real-llm-probe-p1-2026-12-20.md)).** `DR-C1` **xong**: khóa Groq mới được chấp nhận. Bảng tuyến ở mục 4.1 được tính khi liệt kê Groq còn lỗi 401 (cổng rơi về danh sách cứng có llama): Groq nay không liệt kê llama-3.x, nên Dàn ý đi qua `qwen/qwen3.8-27b` (hợp lệ, 1,32 s). Lượt Cảnh đầu qua `gemini-3.8-flash` lỗi `504 DEADLINE_EXCEEDED` ở hạn 20 s (`DR-C5`, mới), nên phương án A vẫn chưa có Cảnh thật nào chứng minh; phương án B không đổi.

## 1. Kết luận

**MVP chạy trọn luồng trên macOS và demo được ngay bằng provider giả hoặc bằng cách phát lại bản ghi LLM thật; demo bằng LLM thật CHƯA sẵn sàng.** Hai điều chặn: khóa Groq bị Groq từ chối (`DR-C1`) và mỗi bước chỉ đi qua một nhà cung cấp, không dự phòng khi lỗi cấu hình (`DR-C2`). Với bản ghi thật, bốn lỗi hiển thị Toán tái hiện được (`DR-H1`–`DR-H4`). Trong các lượt đã chạy chưa thấy lỗi nào làm mất dữ liệu hay làm luồng dừng.

| Việc được giao | Kết quả | Mục |
|---|---|---|
| 1. Xác minh trạng thái | HEAD `f3e1978`, cây sạch, chưa push; không đổi trạng thái nghiệm thu | đầu bản này |
| 2. Cấu hình và hướng dẫn khởi động | Lệnh khởi động đã kiểm ở ba chế độ (thật: **chưa chạy với khóa thật**; phát lại; giả); 6 bẫy khởi động đã đo | 2 |
| 3. Kịch bản demo | Kịch bản 7 màn (≈ 12 phút), ba phương án A/B/C, danh sách "không làm" | 3 |
| 4. Chuẩn bị LLM thật, ngân sách hạn chế | Kế hoạch 2 lượt (probe) rồi ≤ 5 lượt (chuẩn bị bài), sổ lượt gọi, điều kiện dừng; **chưa gửi lượt sinh nào** | 4 |
| 5. Các luồng chính | Đạt ở provider giả và bản ghi thật phát lại; E2E nghiệm thu 4 passed | 5 |
| 6. Lỗi ảnh hưởng demo | 4 chặn cấu hình, 6 bẫy khởi động, 10 lỗi hiển thị/hành vi | 6 |

## 2. Khởi động (đã kiểm trên macOS)

Chạy từ gốc worktree này. Máy chủ phục vụ luôn `app/frontend/dist`, nên chỉ cần một tiến trình và một địa chỉ. **Worktree này không có `app/backend/venv` và không có `app/backend/.env`** (cả hai nằm ở checkout chính, `DR-C3`); lệnh dưới dùng venv và `.env` của checkout chính.

```bash
REPO=~/Documents/Lesson-Plan-Generator-self-study-mvp          # worktree có mã tự học
MAIN=~/Documents/Lesson-Plan-Generator                          # checkout chính: venv và .env
PY="$MAIN/app/backend/venv/bin/python"
TOOLS="$REPO/reports/self-study-demo-readiness-2026-12-19/tools"
cd "$REPO" && git rev-parse --short HEAD && git status --short   # cây phải sạch
npm --prefix app/frontend run build                              # 4,4 s; dist/ nằm ngoài Git
```

**(a) LLM thật. CHƯA CHẠY với khóa thật** (chỉ kiểm cơ chế `--env-file` bằng một tệp thử không có khóa: máy chủ đọc đúng, kể cả dòng có khoảng trắng đầu dòng). Làm sau khi `DR-C1` xong:

```bash
LANGFUSE_TRACING_ENABLED=false nohup "$PY" -m uvicorn lessonai.main:app --app-dir app/backend/src \
  --host 127.0.0.1 --port 8000 --env-file "$MAIN/app/backend/.env" > /tmp/lessonai-demo.log 2>&1 &
```

**(b) Phát lại bản ghi thật 2026-12-03** (không mạng, không khóa; đã chạy nhiều lượt). `replay_app.py` thay executor bằng bản ghi nhưng giữ nguyên đường làm sạch, schema, `build_scenes` và Cổng toán của sản phẩm:

```bash
env -i PATH="$PATH" HOME="$HOME" GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LANGFUSE_TRACING_ENABLED=false \
  LESSONAI_CONFIG_DIR="$HOME/lessonai-demo-config" PYTHONPATH="$TOOLS" \
  nohup "$PY" -m uvicorn replay_app:app --app-dir app/backend/src --host 127.0.0.1 --port 8000 > /tmp/lessonai-replay.log 2>&1 &
```

**(c) Provider giả** (đúng như E2E; nội dung tổng hợp, chỉ để cho thấy cơ chế):

```bash
env -i PATH="$PATH" HOME="$HOME" GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LANGFUSE_TRACING_ENABLED=false \
  LESSONAI_CONFIG_DIR="$HOME/lessonai-demo-config" LESSONAI_SELF_STUDY_PROVIDER=fake \
  LESSONAI_SELF_STUDY_FAKE_DELAY=2 LESSONAI_SELF_STUDY_FAKE_SCENE_DELAY=3 \
  nohup "$PY" -m uvicorn lessonai.main:app --app-dir app/backend/src --host 127.0.0.1 --port 8000 > /tmp/lessonai-fake.log 2>&1 &
```

Chờ `curl -s http://127.0.0.1:8000/api/v1/health` ra `{"status":"online",…}` (≈ 12 s ở lần đầu, `DR-K4`), rồi mở **`http://127.0.0.1:8000/`** trong Chrome. Lần đầu dùng AI bấm "Cho phép khôi phục tác vụ". Dừng máy chủ: `pkill -f "uvicorn lessonai.main:app"` (a, c) hoặc `pkill -f "uvicorn replay_app:app"` (b); hoặc `lsof -nP -iTCP:8000 -sTCP:LISTEN` rồi `kill <PID>`. Đừng dùng `pkill uvicorn` trần: nó dừng cả máy chủ của phiên khác.

### Bẫy khởi động (đã đo)

| Mã | Bẫy | Đo được | Cách tránh |
|---|---|---|---|
| `DR-K1` | Cổng khác 8000 và 5173 | Máy chủ ở cổng 8001, không đặt biến: `/assets/*` trả 403, trang trắng | Giữ cổng 8000, hoặc đặt `LESSONAI_LOCAL_ORIGINS=http://127.0.0.1:<cổng>` (`main.py`: chỉ `localhost`/`127.0.0.1` ở 8000 và 5173 được cho phép sẵn) |
| `DR-K2` | `localhost` và `127.0.0.1` là hai kho IndexedDB | Bài học tạo ở `http://127.0.0.1:8000`; mở `http://localhost:8000` cùng hồ sơ Chrome: danh sách **trống**; mở lại bằng `127.0.0.1`: thấy lại | Chỉ dùng `127.0.0.1` từ lúc chuẩn bị tới lúc diễn |
| `DR-K3` | `make backend` không dùng được ở worktree này | Makefile dùng `app/backend/venv` (không có ở đây) và `--reload` | Dùng lệnh ở trên |
| `DR-K4` | Lần khởi động đầu chậm | ≈ 12 s tới khi `/api/v1/health` trả 200 trong môi trường sạch (log: "Matplotlib is building the font cache"); lần sau nhanh hơn (≈ 3–4 s, đo khi khởi động lại) | Khởi động và chờ `health` trước khi mở trình duyệt |
| `DR-K5` | Cache Cổng toán nằm trong tiến trình, mất khi khởi động lại | Mở lại Học sau khi khởi động lại máy chủ: tóm tắt hiện "Đánh giá: Chưa đủ dữ liệu đánh giá" ≈ 1 s (1020 ms, bài 1 câu có bằng chứng máy) rồi thành "1/1 câu đúng…"; bài nhiều câu lâu hơn (số đo cũ ở Known Issues FF1.2) | Không khởi động lại giữa buổi; mở Học một lần trước giờ diễn |
| `DR-K6` | Thư mục cấu hình mặc định chưa tồn tại trên máy này | `~/Library/Application Support/LessonAI` không có; nếu không đặt `LESSONAI_CONFIG_DIR`, máy chủ tạo `signing.key` và `self_study.sqlite3` ở đó | Đặt `LESSONAI_CONFIG_DIR` riêng cho demo (dễ xóa, không lẫn khóa giáo viên); muốn dùng Xác nhận chuyên môn thì phải có danh sách khóa giáo viên ở đây (mục 3, màn 6) |

README gốc đã lỗi thời so với phần này: liệt kê target `make` không tồn tại (`test-portable`, `test-critical`, `test-e2e`, `audit-acceptance`, `prepare-source-review`; Makefile chỉ có `backend`, `frontend`, `test-backend`, `test-frontend`, `test`, `lint`, `build`), ghi Node 22 (máy này và CI dùng Node 26) và không nhắc "Soạn Dàn ý tự học" (ngoài phạm vi, mục 8).

## 3. Kịch bản demo

**Thông điệp:** AI chỉ soạn **bản nháp**; Cổng toán chỉ gắn nhãn "Đánh giá" khi **chứng minh** được đáp án, câu còn lại là "Luyện tập" không chấm điểm; câu sai bị **chặn** chứ không được che giấu; "Duyệt" chỉ có khi giáo viên ký. Mỗi lượt gọi AI được đếm và có hạn mức do người dùng đặt.

### Chọn phương án (quyết trước giờ diễn)

| | Điều kiện | Nội dung khán giả thấy | Ghi chú trung thực |
|---|---|---|---|
| **A. LLM thật** | `DR-C1` xong **và** probe P1 (mục 4.2) đạt | Bài đã sinh thật từ trước, nhập từ sao lưu, cộng tối đa **một** lượt Dàn ý sống | Chưa có bản ghi nào của tuyến hiện tại (`DR-C2`); phải đọc từng Cảnh trước khi diễn |
| **B. Phát lại** (khuyến nghị nếu `DR-C1` chưa xong) | Không cần mạng, khóa | Luồng thật từ bản ghi gpt-oss-120b ngày 2026-12-03 qua mã sản phẩm; đặt tên bài có "(bản phát lại)" | **Nói rõ với khán giả đây là phát lại**, không nói "AI vừa tạo". Dàn ý luôn ra 5 Mục cố định; chỉ "Kiểm tra nền tảng" và "Đạo hàm của hàm số lũy thừa" có bản ghi Cảnh. Chọn Mục khác: bước dừng `replay_not_recorded` ("Không có bản ghi cho Mục «…»"), không bịa nội dung |
| **C. Provider giả** | Không | Nội dung tổng hợp, rõ là mẫu | Chỉ để cho thấy cơ chế (lượt gọi, hạn mức, lưu); không dùng để nói về chất lượng AI |

### Các màn (≈ 12 phút; nhãn nút theo giao diện, đã dùng trong các lượt chạy)

| # | Làm gì | Nói gì | Thấy gì (đã kiểm ở B/C) | Nếu lỗi |
|---|---|---|---|---|
| 1 (1′) | Mở `127.0.0.1:8000` → **Soạn Dàn ý tự học** | Dữ liệu Bài học nằm trong trình duyệt (IndexedDB), có sao lưu JSON; không có tài khoản | Danh sách Bài học (bài mẫu nếu đã nhập) | Danh sách trống → sai địa chỉ (`DR-K2`) |
| 2 (2′) | **Bài học mới** → Tên, Mục tiêu → **Lưu** → "Tạo Dàn ý bằng AI": điền "Giả định về người học", tick "Thêm Mục kiểm tra nền tảng ngắn" → **Xem số lượt dự kiến** → đặt **Hạn mức lượt gọi** = dự kiến → **Xác nhận và tạo Dàn ý** → **Áp dụng Dàn ý AI** → sửa một Mục → **Xác nhận Dàn ý** | Người dùng thấy trước số lượt và tự đặt trần; lượt thử lại và dự phòng cũng tính vào | "Dự kiến 1 lượt gọi AI. Hạn mức đề xuất: 2 lượt (gấp đôi, tối đa 100)…", sau khi tạo "Đã dùng 1 / 1 lượt gọi (dự kiến 1). Chi phí: chưa xác định." | Tác vụ `paused` → mục 4 (đọc mã lỗi, **không** bấm Retry liên tục) |
| 3 (2′) | Khung **Cảnh học**: bỏ tick các Mục không dùng (B: chỉ giữ "Đạo hàm của hàm số lũy thừa") → **Xem số lượt dự kiến cho Cảnh** → **Xác nhận và tạo Cảnh** → **Áp dụng Cảnh AI** → cuộn xem các Cảnh | Mọi Cảnh có nhãn nguồn "AI tạo · chưa có giáo viên duyệt"; Cảnh lỗi Toán hiện "Bị chặn" | "Đã áp dụng N kết quả Cảnh do AI tạo. Đây là bản nháp: hãy đọc, sửa rồi dùng." Cảnh "Bị chặn" nếu dữ liệu hình hỏng (`DR-H6`) | Không bấm **Tạo lại** khi diễn (tốn lượt, ra bản khác) |
| 4 (4′) | **Học** → đọc khối "Đánh giá / Duyệt / Luyện tập" → **Tiếp** qua công thức, ví dụ, đồ thị → câu có "Đánh giá: đáp án đã được Cổng toán kiểm chứng." → chọn một phương án → **Nộp câu trả lời** → **Mở gợi ý 1** → **Xem lời giải** → câu "Luyện tập · Đáp án chưa xác minh" → (nếu có) câu bị chặn | Điểm chỉ tính câu có bằng chứng máy; Luyện tập không chấm; câu bị chặn nói rõ vì sao | "Đánh giá: 1/1 câu đúng ở lần tự giải đầu (trên 1 câu đã kiểm chứng)"; "Luyện tập: 0 lượt làm, không chấm điểm và không tính vào Đánh giá."; "Câu hỏi bị chặn vì lỗi Toán đã phát hiện. Câu này không làm và không tính điểm; các phần khác của Cảnh vẫn học được." | Nhãn "Đánh giá" chưa hiện: chờ ≈ 1–2 s (`DR-K5`). Chiếu 720p: thu nhỏ trình duyệt (`DR-H7`) |
| 5 (1′) | **Về workspace** → F5 → mở lại → **Học** | Vị trí học được lưu; lịch sử học nằm kho riêng | Mở lại đúng "Bước 2/2" của Cảnh cuối (đo cả sau khi đóng Chrome và khởi động lại máy chủ) | |
| 6 (1′) | **Danh sách** → **Tải sao lưu đầy đủ** | Sao lưu mang đi máy khác được | `tu-hoc-day-du.json` (14061 byte cho bài thử); nhập ở hồ sơ trình duyệt mới bằng "Nhập tệp sao lưu JSON": bài và tóm tắt Học đúng | |
| 7 (1′) | **Chỉ nói**, không bấm: "Xác nhận chuyên môn Cảnh" | Máy không tự duyệt thay giáo viên; cần khóa Ed25519 của giáo viên do chủ dự án cho phép | Nếu bấm khi máy chưa có khóa: bị từ chối với "Máy này không có khóa giáo viên được chủ dự án cho phép ký loại nội dung này…" (đã đo, HTTP 403) | **Không ký thay giáo viên** (AGENTS §2); chỉ chủ dự án chuẩn bị khóa nếu muốn diễn màn này |

### Không làm trong buổi demo

- Không đổi cổng, không mở `localhost` (`DR-K1`, `DR-K2`); không khởi động lại máy chủ giữa buổi (`DR-K5`).
- Không bấm **Tạo lại**, **Retry** hay **Cấp thêm lượt** liên tục khi dùng LLM thật: mỗi lần tốn lượt và quota free tier.
- Không để Langfuse bật (`DR-C4`).
- Không nói "AI vừa tạo" ở phương án B; không dùng bài phát lại để kết luận về chất lượng mô hình.
- Không nhập nguồn DOCX/PPTX/PDF thật và không dùng Khóa học trực tiếp: **chưa chạy tay** trong phiên này (E2E giả `self-study-acceptance` Kịch bản 2 và 2b đạt, mục 5).
- Không chiếu ở 720p mà không thu nhỏ trình duyệt (`DR-H7`).
- Không ký hay điền trường người duyệt thay chủ dự án hoặc giáo viên.

### Kiểm 5 phút trước giờ diễn

1. `curl -s http://127.0.0.1:8000/api/v1/health` ra `online`; `GET /` trả 200.
2. Mở bằng `127.0.0.1`, vào bài mẫu, mở **Học** một lần và chờ dòng "Đánh giá" hết "Chưa đủ dữ liệu" (làm ấm cache Cổng toán).
3. Chrome thu nhỏ 80–90% nếu chiếu 720p; tắt thông báo; cắm điện; `caffeinate -d` giữ màn hình thức (chưa thử).
4. Phương án A: `python3 -I "$TOOLS/ledger.py" "$LESSONAI_CONFIG_DIR" 3` để biết đã dùng bao nhiêu lượt; có sẵn bản sao lưu bài đã chuẩn bị.

## 4. Kế hoạch kiểm thử bằng LLM thật (ngân sách hạn chế)

### 4.1 Đã làm: 0 lượt sinh, 2 lượt metadata

`tools/route_preflight.py` (liệt kê model của Google và Groq rồi in hai tuyến mà mỗi bước sẽ dùng) và `tools/groq_list_probe.py` (chỉ `GET /models` của Groq, in mã trạng thái, không in khóa). Kết quả ngày 2026-12-19 (khóa lấy từ `.env` của checkout chính; chỉ biết có hay không và độ dài):

| Khóa | Có | Kết quả |
|---|---|---|
| `GEMINI_API_KEY` (53 ký tự) | có | `models.list()` thành công: 26 model văn bản Google khả dụng |
| `GROQ_API_KEY` (56 ký tự) | có | **`AuthenticationError`, HTTP 401** (`DR-C1`) |
| `OPENROUTER_API_KEY` | không | không dùng |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | có | tracing bật mặc định vì `LANGFUSE_TRACING_ENABLED` không đặt (`DR-C4`) |

Tuyến mỗi bước khi không có khóa OpenRouter (`text_routes` chỉ giữ **hai** tuyến đầu của `get_active_routes`), với Groq không liệt kê được nên dùng tên dự phòng cứng:

| Bước | Thứ tự đầy đủ | Hai tuyến thực dùng |
|---|---|---|
| Dàn ý (`outline`) | Groq `llama-3.3-70b-versatile`, Groq `llama-3.1-8b-instant`, Google `gemini-3.8-flash`, `gemini-3.5-flash`, `gemini-3.5-flash-lite` | **cả hai Groq** |
| Cảnh (`content_build`) | Google `gemini-3.8-flash`, `gemini-3.5-flash`, `gemini-3.5-flash-lite`, Groq `llama-3.3-70b-versatile` | **cả hai Google** |

Với khóa Groq hợp lệ, hai tuyến Groq là hai model đầu sau khi sắp theo `_groq_priority` (nhóm `llama-3.3`/`llama-4` trước; `gpt-oss` rơi vào nhóm cuối). Danh sách thật chưa xem được vì khóa bị 401.

### 4.2 Việc cần chủ dự án trước khi tốn lượt sinh đầu tiên

1. **Đổi khóa Groq** hoặc chấp nhận Dàn ý không chạy bằng LLM thật (`DR-C1`). Kiểm lại không tốn lượt sinh: `GROQ_API_KEY="$("$TOOLS/getenv.sh" "$MAIN/app/backend/.env" GROQ_API_KEY)" "$PY" "$TOOLS/groq_list_probe.py"` phải in `OK: models listed: N`; rồi chạy lại `route_preflight.py` (cùng cách nạp khóa, `PYTHONPATH=app/backend/src`) để thấy hai tuyến Dàn ý thật.
2. **Duyệt probe P1** dưới đây (2 lượt sinh).
3. Quyết định về `DR-C2` (định tuyến một nhà cung cấp mỗi bước): giữ và chấp nhận rủi ro, hoặc mở ticket thiết kế dự phòng chéo nhà cung cấp.

### 4.3 Probe P1: 2 lượt sinh, hạn mức = dự kiến

Mục đích: biết tuyến hiện tại có trả đầu ra hợp lệ không và có tái diễn `DR-H1`–`DR-H4` không, **trước** khi chuẩn bị bài.

- Máy chủ chế độ (a), `LANGFUSE_TRACING_ENABLED=false`, `LESSONAI_CONFIG_DIR` mới (sổ lượt sạch).
- Bài học 1 Mục. Dàn ý: **Hạn mức = dự kiến (1)**, không cấp thêm. Áp dụng, xác nhận. Cảnh cho đúng 1 Mục: **Hạn mức = dự kiến (1)**. Tổng 2 lượt.
- Điều kiện dừng: lỗi bất kỳ (`paused`) thì ghi mã lỗi, **không** Retry, **không** Cấp thêm lượt; kết thúc probe. Hạn mức bằng dự kiến nghĩa là tác vụ không tự thử lại quá mức (mọi lượt thử lại và dự phòng đều tính vào trần).
- Đọc kết quả bằng danh sách ở 4.5 và sổ lượt gọi ở 4.4.

### 4.4 Sổ lượt gọi (nguồn đếm duy nhất)

Ngân sách tính bằng **số lượt gọi**, không bằng token hay tiền: cổng LLM không báo token, nên `attempts.input_tokens`, `output_tokens`, `cost` để trống (đã kiểm trong cơ sở dữ liệu của các lượt phát lại; mã: "token usage and cost are not reported by the gateway"). Giao diện ghi "Chi phí: chưa xác định". Đọc sổ (chỉ đọc, không in nội dung prompt):

```bash
python3 -I "$TOOLS/ledger.py" "$LESSONAI_CONFIG_DIR" 5      # mỗi tác vụ: dự kiến, hạn mức, đã dùng, số lượt gửi thật, số lượt lỗi, tuyến
```

`used` (số của máy chủ) và `attempts` (đếm bảng) phải khớp; lệch là phát hiện cần ghi lại.

### 4.5 Đọc kết quả P1 (đánh dấu từng mục)

- Đầu ra hợp lệ theo schema (không `invalid_output`, không `llm_configuration_error`, không `generation_unavailable`); thời gian mỗi lượt; có Cảnh "Bị chặn" không và lý do.
- Có tái diễn `DR-H1` (công thức `\\frac…` hiện `fracddxx…`), `DR-H2` (`$` thô ở tên Cảnh), `DR-H3` (`conditions` thô), `DR-H4` (đề Toán không bọc `$…$`) không.
- Số câu Đánh giá, Luyện tập, Bị chặn trên Cảnh (kế hoạch đo ở mục 2.1 của hồ sơ T14; chưa có số trên LLM thật).
- Ghi tên model thật mà sổ lượt gọi trả (`routes`); đó là điều chưa từng được ghi cho tự học.

### 4.6 Chuẩn bị bài cho phương án A (chỉ sau khi P1 đạt)

1 Dàn ý và 3–4 Cảnh: **4–5 lượt**; hạn mức đề xuất của giao diện là 2× dự kiến (tối đa 10 lượt). Bản ghi 2026-12-03 có 4 lỗi nhà cung cấp trên 14 lượt (Groq 429, Groq 400, Gemini 503 ×2): một ngày, không phải tỉ lệ ổn định, nhưng đủ lý do để giữ nguyên mức 2× ở bước chuẩn bị thay vì hạn mức = dự kiến. Sau đó đọc từng Cảnh, sửa tay nếu có `DR-H*`, **Tải sao lưu đầy đủ** và chép sao lưu ra ngoài thư mục cấu hình.

Ngân sách tổng cho cả đợt: P1 (2) + chuẩn bị (≤ 10) + dự phòng một lần sinh lại một Dàn ý và hai Cảnh (3) ≤ **15 lượt**. Theo số đo ngày 2026-12-03 của gpt-oss-120b (Dàn ý ≈ 1,4–2,6 nghìn token, Cảnh ≈ 3,6–5,0 nghìn token mỗi lượt) đó là cỡ ≤ 75 nghìn token; model khác sẽ khác. Hạn mức theo ngày của free tier **chưa đo lại trong phiên này**.

## 5. Các luồng chính đã kiểm

"Giả" là provider giả (`DR` mục 2c); "phát lại" là mục 2b. Không lượt nào dùng khóa thật.

| Luồng | Cách chạy | Kết quả | Bằng chứng |
|---|---|---|---|
| Mở ứng dụng → Soạn Dàn ý tự học → Bài học mới → Lưu | Chrome thật, giả | Đạt | `walkthrough-fake-run1/01–03` |
| Dàn ý AI: giả định, ước lượng, đặt hạn mức = dự kiến, tạo, áp dụng, xác nhận | giả; phát lại | Đạt; "Đã dùng 1 / 1 lượt gọi (dự kiến 1)"; Dàn ý sẵn sàng sau ≈ 5 s (bản phát lại, không đại diện cho LLM thật) | `walkthrough-replay-run1/01–04` |
| Cảnh: chọn Mục, ước lượng, tạo, áp dụng, đọc từng Cảnh | giả; phát lại | Đạt; "Cảnh: đã dùng 2 / 4 lượt gọi (dự kiến 2)" (hạn mức mặc định 2×) | `walkthrough-replay-run1/05–08` |
| Hiển thị Toán ở Workspace và Học: công thức, ví dụ, đồ thị, câu hỏi | phát lại | Dựng được; **4 lỗi hiển thị** (`DR-H1`–`DR-H4`) | `walkthrough-replay-run2-math/`, `walkthrough-replay-run1/12-learn-3.png` |
| Học: qua các bước (bài giả 3 bước; bài 11 Cảnh có ≥ 17 bước, đã đi qua 16), nhãn "Đánh giá" do Cổng toán, nộp, gợi ý, lời giải, Luyện tập không chấm điểm, câu bị chặn | giả; phát lại | Đạt; nhãn "Đánh giá" hiện sau 59 ms ở lượt ấm (bài giả) | `walkthrough-fake-run1/09–12`, `walkthrough-replay-run1/09–23`, `projector/` |
| Lưu và mở lại: F5; đóng Chrome + khởi động lại máy chủ; sao lưu → nhập ở hồ sơ mới | phát lại | Đạt: đúng bài, đúng bước ("Bước 2/2"), tóm tắt Đánh giá tính lại ≈ 1 s sau khi khởi động lại | `persistence/s1`–`s3`, `cold2` |
| Không cấu hình AI | máy chủ không khóa, cổng 8001 | Không treo; "Đã tạm dừng — Thiếu hoặc sai cấu hình AI (khóa API, model). Kiểm tra rồi bấm Retry. Đã dùng 0 / 2 lượt gọi (dự kiến 1)… Dàn ý: Lỗi (llm_configuration_error)", có Hủy tác vụ và Retry | `persistence/noconfig*` |
| Xác nhận chuyên môn khi chưa có khóa giáo viên | phát lại | Bị từ chối (403) kèm hai thông báo tiếng Việt, gồm "Cảnh còn câu bị chặn vì lỗi Toán; sửa tay không gỡ chặn…" | `persistence/teacher*` |
| E2E nghiệm thu tự học | Từ `app/frontend`: `LESSONAI_TEST_PORT=18080 LESSONAI_TEST_PYTHON="$PY" LESSONAI_CONFIG_DIR="$(mktemp -d)" LESSONAI_DATA_DIR="$(mktemp -d)" LESSONAI_OUTPUT_DIR="$(mktemp -d)" npx playwright test e2e/self-study-acceptance.spec.js --reporter=list` (provider giả do `playwright.config.js` đặt; `soffice` 26.8.0.3 có) | **4 passed (41,5 s)**, mã thoát 0: Kịch bản 1, 2 (từ tài liệu), 2b (hình vector, LibreOffice), 3 (kill backend giữa lúc tạo) | `e2e-acceptance/acceptance.log` |

## 6. Lỗi ảnh hưởng trực tiếp tới demo

Mức: **Chặn** (demo thật không chạy), **Cao** (khán giả thấy ngay), **TB**, **Thấp**. Không lỗi nào được sửa trong phiên này (đề xuất ở cột cuối; mọi sửa đổi hành vi sản phẩm cần chủ dự án duyệt).

### 6.1 Cấu hình (chặn LLM thật)

| Mã | Mức | Mô tả | Bằng chứng | Đề xuất |
|---|---|---|---|---|
| `DR-C1` | Chặn | Khóa Groq trong `.env` bị Groq từ chối: `models.list()` ra **401 `AuthenticationError`** | `tools/groq_list_probe.out` | Chủ dự án đổi khóa; kiểm lại bằng `groq_list_probe.py` (không tốn lượt sinh) |
| `DR-C2` | Chặn (rủi ro) | Mỗi bước đi qua **một** nhà cung cấp khi không có khóa OpenRouter (Dàn ý: Groq; Cảnh: Google) vì `text_routes` giữ hai tuyến đầu. `_commit_failure` chỉ thử lại và dự phòng lỗi `transient`; 401/403 (`llm_configuration_error`) và đầu ra sai định dạng (`invalid_ai_output`) làm tác vụ `paused` ngay (`configuration_error`, `invalid_output`). Khóa Groq hỏng thì Dàn ý AI dừng ở lượt đầu (kết luận từ đọc mã `classify_generation_error`/`_commit_failure`; **chưa gửi lượt sinh nào để xác nhận**). Không model nào của hai tuyến này từng có bản ghi tự học (bản ghi 03/12 là gpt-oss-120b/20b) nên tỉ lệ `invalid_output` chưa biết | `tools/route_preflight.out`; `outline_executor.text_routes`; `tasks._commit_failure`; mục 4.1 | Probe P1 trước khi hứa demo thật; quyết định thiết kế dự phòng chéo nhà cung cấp là việc riêng (Ask first) |
| `DR-C3` | TB | Worktree này không có `app/backend/.env` và không có venv; khởi động không khóa thì Dàn ý AI dừng với `llm_configuration_error` | `persistence/noconfig.log` | `--env-file` và `PY=` như mục 2a; **không sao chép `.env` vào worktree** |
| `DR-C4` | Cao nếu dùng LLM thật | `.env` có khóa Langfuse và `LANGFUSE_TRACING_ENABLED` không đặt, nên tracing bật (`llm/tracing.py`: bật khi có đủ hai khóa và biến không phải `false`): prompt và đầu ra của lượt sinh thật đi tới Langfuse (dịch vụ ngoài) | `llm/tracing.py` `_enabled`; kiểm tên biến trong `.env` (không in giá trị) | Đặt `LANGFUSE_TRACING_ENABLED=false` (mọi lệnh ở mục 2 đã có) |

### 6.2 Bẫy khởi động

`DR-K1`–`DR-K6`: bảng ở mục 2.

### 6.3 Hiển thị và hành vi trong luồng

Tái hiện bằng bản ghi thật 2026-12-03 phát lại qua đường làm sạch của sản phẩm (`strip_markdown_json_fence(fix_latex_backslashes(raw))`, cùng thứ tự mà `llm/gateway.py` dùng ở các đường gọi Google và tương thích OpenAI), nên không phải lỗi của harness.

| Mã | Mức | Mô tả | Bằng chứng | Né khi diễn | Đề xuất (chưa làm) |
|---|---|---|---|---|---|
| `DR-H1` | Cao | Công thức bị **nhân đôi dấu `\`**: mô hình phát `\\\\frac` trong JSON nên giá trị là `\\frac{d}{dx}x^{n}=…`; `fix_latex_backslashes` chỉ sửa dấu `\` đơn (không khớp khi đã có `\` đứng trước) nên giữ nguyên. Học hiện **"fracddxx^n = nx^{n−1}"** (chữ nghiêng hỏng); Workspace hiện `\\frac{d}{dx}…` thô | `walkthrough-replay-run1/12-learn-3.png`; `walkthrough-replay-run2-math/07-workspace-scenes-2.png`; bản ghi `responses[0]` (gpt-oss-120b, call 2) | Phương án B: chỉ chọn Mục "Đạo hàm của hàm số lũy thừa" | Chuẩn hóa `\\`+lệnh LaTeX đã biết thành `\` ở bước làm sạch hoặc ở `gate_scene`; cần duyệt (đổi hành vi). **→ Đã sửa ở Demo Fix:** ở `fix_latex_backslashes` (danh sách lệnh kín); Cảnh đã lưu không được vá |
| `DR-H2` | Cao | **Tên Cảnh có `$…$` hiện thô**: "Ví dụ: Đạo hàm của $x^2$ và $x^3$" thành "$xˆ2$ và $xˆ3$", nằm trong danh sách tên Cảnh **trên đầu mọi bước Học** và ở tiêu đề bước đó. Đo: 1 lá DOM còn `$…$` | `walkthrough-replay-run2-math/learn-00-worked-example.png`; `walkthrough.log` | Sửa tên Cảnh ở Workspace trước khi diễn (**chưa thử**, có thể làm mất xác nhận nếu đã có) | Dựng KaTeX cho tiêu đề ở Học, hoặc cấm `$` trong `title` ở prompt (đổi phiên bản prompt). **→ Đã sửa ở Demo Fix:** tiêu đề và danh sách Phần đi qua `MathText` có sẵn |
| `DR-H3` | TB | `conditions` hiện thô: "Điều kiện: n \neq 0" | `walkthrough-replay-run1/12-learn-3.png` | như `DR-H1` | Dựng KaTeX cho điều kiện. **→ Đã sửa ở Demo Fix** (`MathText` có sẵn) |
| `DR-H4` | TB | Đề không bọc `$…$` hiện thô: "Giới hạn lim_{x->2} (3x-6)=?" (đúng quy tắc "Luyện tập · Đáp án chưa xác minh", nhưng chữ Toán thô trước lớp) | `projector-11-scenes-fold/viewport-step-06.png` | như `DR-H1` | Nhắc prompt bọc mọi biểu thức; hoặc dựng thử. **→ Không sửa ở Demo Fix:** chữ không có dấu phân cách và không có lệnh TeX không được xác định là Toán; dựng nó là đoán (chữa ở prompt hoặc tay giáo viên, quyết định ở Demo Fix mục 9) |
| `DR-H5` | Thấp–TB | Câu bị chặn hiện "**Cổng toán chứng minh là sai: Đạo hàm đúng là 5\*x\*\*4**" cạnh đề "Đạo hàm **bậc hai** của y = x⁵ là". Mô hình khai claim loại `derivative` với biểu thức `20*x^3` cho `x^5`; Cổng toán tính đạo hàm của `x^5` là `5x^4` nên chặn đúng claim đã khai, nhưng đáp án hiển thị (20x³) là **đúng** cho đề bậc hai, nên khán giả dễ hiểu là máy sai. Là hành vi bản ghi đã mô tả (`expect_questions: blocked 1`) | `projector/last-step-1280x720.png`; fixture `responses[8]` | Trình bày như "lưới an toàn": claim máy khai sai thì câu bị chặn, phần khác vẫn học được | Thông điệp nêu rõ mệnh đề máy đã kiểm (đạo hàm bậc nhất); mở rộng Cổng toán là việc riêng. **→ Đã sửa ở Demo Fix** (chỉ câu chữ; phán quyết Cổng toán không đổi) |
| `DR-H6` | TB | Cảnh "Trực quan" bị chặn: "Dữ liệu hình không hợp lệ: Biểu thức phải là chuỗi không rỗng" (mô hình trả `data:{}` cho đồ thị). Zero-fallback đúng; Mục đầu của "Kiểm tra nền tảng" ra "Bị chặn" | `walkthrough-replay-run2-math/06-workspace-scenes-1.png` | Dùng làm minh họa chặn lỗi, hoặc chọn Mục khác | Không (đúng thiết kế) |
| `DR-H7` | TB | Bố cục Học ở **1280×720** với 11 Cảnh: **3 trong 16 bước đã đo** có nút ngoài khung nhìn (đo `boundingBox`, `scrollY` 0, cao tài liệu 720): Phần 1 Bước 2/2 ("Tiếp" đáy y=757); Phần 5 câu luyện tập 4 phương án ("Nộp câu trả lời" đáy 796, "Tiếp" 850); Phần 6 Bước 1/2 đồ thị ("Tiếp" đáy **1574**). 13/16 bước vừa khung (đáy "Tiếp" ≤ 719). Bước thứ 17 (Phần 11 Bước 2/2) chưa đo vì vòng lặp của probe dừng ở 16. Nguyên nhân quan sát: danh sách tên Cảnh (11 dòng, không dấu đầu dòng) nằm trên mỗi bước, và đồ thị cao | `projector-11-scenes-fold/walkthrough.log`, `viewport-step-06.png`, `viewport-step-11.png` | Thu nhỏ trình duyệt (⌘−; chưa đo), hoặc cuộn trong khung Học; 1080p **chưa đo** | Thu gọn danh sách Cảnh thành khung cuộn hoặc chỉ hiện Cảnh hiện tại. **→ Đã sửa ở Demo Fix:** hộp cuộn 76 px, thanh Trước/Tiếp dính đáy, bước mở ở đầu (14/17 → 0/17 nút "Tiếp" ngoài khung ở bản ghi 11 Cảnh) |
| `DR-H8` | Thấp | Đồ thị `y = x^2`: nhãn trục y lẻ (15,9; 13; 10,1; 7,2) và biểu thức ở góc hiện dạng mã `y = x^2` | `walkthrough-replay-run2-math/learn-07-graph.png` | | |
| `DR-H9` | Thấp | Workspace hiện công thức dạng mã nguồn (`f'(x)=a`, `\\frac…`); chỉ Học dựng Toán. Chưa rõ có phải chủ ý | `walkthrough-replay-run2-math/06`–`08` | Đừng chiếu Workspace lâu | Chủ dự án xác nhận chủ ý |
| `DR-H10` | Thấp | Console: `POST …/recovery` 401 trước khi bấm "Cho phép khôi phục tác vụ" (theo thiết kế #79), `GET /favicon.ico` 404, và 1–2 `GET …/tasks/<id>/results/<id>` **410** sau khi áp dụng kết quả ở mỗi lượt. Trong các ảnh đã xem không thấy chữ lỗi tương ứng; không kiểm riêng | `*/problems.log` | | Liên quan mục "Tab thua" của Known Issues |

Khoảng trống 120 s giữa 21,1 s và 141,2 s trong `projector-11-scenes/walkthrough.log` là **lỗi của probe** (chờ nút không tồn tại, 4 × 30 s), không phải độ trễ của ứng dụng; số đo hợp lệ ở `projector-11-scenes-fold/`.

## 7. Chưa chạy, không kết luận

- **Mọi lượt sinh LLM thật** (0 lượt), kể cả `--env-file` với khóa thật; "Tạo lại" Cảnh (bản ghi `v2-2` chưa phát).
- Safari, Firefox, thiết bị cảm ứng, máy chiếu thật, 1920×1080; chiếu ở zoom trình duyệt khác 100%.
- Nhập nguồn DOCX/PPTX/PDF bằng tay và Khóa học (E2E giả đạt, mục 5); sửa Tên Cảnh để né `DR-H2`.
- Xác nhận chuyên môn với khóa giáo viên thật (cổng của người; không ký thay).
- `vite dev` (HMR); Windows, Linux, CI Ubuntu, AC8 (hoãn theo yêu cầu).
- Backend `pytest`, `npm test`, `make lint`, toàn bộ E2E: **không chạy** (không đổi mã).

## 8. Phát hiện ngoài phạm vi (không làm)

- README gốc lỗi thời (target `make` không tồn tại, Node 22, không nhắc tự học); `infra/README.md` đã sửa ở D6.
- Worktree `Lesson-Plan-Generator-self-study-demo` (nhánh `feature/self-study-demo`, `ab071af`, **chậm 39 commit** so với nhánh này) có thay đổi chưa commit của phiên 2026-12-11: `LESSONAI_SELF_STUDY_PROVIDER=replay` (`replay.py`), `DemoBanner.jsx`, `shared/demo.js`, `e2e-demo/`, `playwright.demo.config.js`, `docs/demo/`, sửa `AGENTS.md`, `Makefile`, `runtime.py`, `App.jsx` và ba tệp giao diện tự học. Chỉ đọc, không đụng.
- 7 trong 66 commit chưa push mang trailer `Co-Authored-By: Claude` (`ac4db30`, `82a47b6`, `57738de`, `ce76a8d`, `93267f1`, `ccd868a`, `c0b865c`): quyết định đã nêu ở bản bàn giao D6 mục 6, chưa có trả lời.
- Cảnh báo build chunk lớn (`mathlive` 822 kB, `index` 592 kB): có từ trước.

## 9. Quyết định cần chủ dự án

1. **Khóa Groq** (`DR-C1`): đổi khóa, hay chấp nhận demo không dùng LLM thật. Đây là điều kiện đầu tiên cho phương án A.
2. **Duyệt probe P1** (mục 4.3: 2 lượt sinh, hạn mức = dự kiến, Langfuse tắt), sau khi có (1). Khuyến nghị: duyệt.
3. **Phương án diễn**: A nếu (1) và (2) đạt, nếu không thì **B (phát lại)**. Với B, chọn: (i) giữ `replay_app.py` ngoài mã sản phẩm như bây giờ (không đổi mã, chạy được hôm nay; nằm trong `reports/` không vào Git), hay (ii) đưa chế độ phát lại vào sản phẩm theo WIP chưa commit ở worktree demo (đụng `AGENTS.md`, `Makefile`, `runtime.py`, giao diện; cần ticket, rebase 39 commit và test). Khuyến nghị: (i) cho buổi demo này, (ii) là ticket riêng.
4. **Định tuyến** (`DR-C2`): giữ, hay mở ticket thiết kế dự phòng chéo nhà cung cấp cho Dàn ý và Cảnh (Ask first).
5. **Sửa lỗi hiển thị** `DR-H1` và `DR-H2` (khán giả thấy ngay) trước buổi diễn? Cả hai là sửa nhỏ nhưng đổi hành vi sản phẩm: cần duyệt và test. `DR-H3`/`DR-H4` đi kèm nếu duyệt. **→ Đã làm ở Demo Fix** (`DR-H1`–`DR-H3`, cùng `DR-H5` và `DR-H7`; `DR-H4` không).
6. **Màn 7** (Xác nhận chuyên môn): chủ dự án có chuẩn bị khóa giáo viên (`scripts/self_study/teacher_key.py`, danh sách trong `config_dir()/self_study_teacher_keys.json`) để diễn thật không; mặc định chỉ nói, không bấm.
7. **Trailer** của 7 commit (mục 8) trước khi đẩy nhánh.

## 10. Bằng chứng

Git-ignored (ADR 0012), chỉ có ở máy này: `reports/self-study-demo-readiness-2026-12-19/` (thư mục mới, không ghi đè bằng chứng nào có trước); `README.md` trong thư mục đó liệt kê từng thư mục và cách chạy lại.

| Thư mục | Nội dung |
|---|---|
| `build.log` | `make build` (4,4 s) |
| `walkthrough-fake-run1/` | luồng đủ bằng provider giả: 14 ảnh, `walkthrough.log`, `problems.log` |
| `walkthrough-replay-run1/`, `walkthrough-replay-run2-math/` | luồng đủ bằng bản ghi thật phát lại: 24 ảnh và 4 ảnh toàn trang |
| `persistence/` | đóng Chrome và khởi động lại máy chủ (`s1`–`s3`, `cold`, `cold2`), origin `localhost`, không cấu hình AI, Xác nhận chuyên môn, `backup-session1.json` |
| `projector/`, `projector-11-scenes-fold/`, `projector-11-scenes/` | Học ở 1280×720 (bài 6 Cảnh; bài 11 Cảnh; lượt đầu có khoảng trống 120 s do probe, mục 6.3) |
| `e2e-acceptance/` | `acceptance.log` (4 passed) và `test-results/` |
| `tools/` | `replay_app.py`, các walkthrough `.mjs`, `route_preflight.py`, `groq_list_probe.py` (+ `.out`), `ledger.py`, `getenv.sh`, log máy chủ |

## 11. Tệp thay đổi, commit, dòng đã cập nhật

- **Tệp tracked đổi (3, trần 15):** `project-management/handoffs/demo-readiness-2026-12-19.md` (mới), `project-management/PROGRESS.md` (Current Status, Known Issues, Update Log), `AGENTS.md` (một mục ở §10). Không đụng mã sản phẩm, test, CI, `api_contract.json`, `playwright.config.js`, worktree khác.
- **Commit:** một commit tài liệu, **không trailer `Co-Authored-By`** (theo ghi nhớ của chủ dự án). Không push, không merge.
- **Trạng thái nghiệm thu:** không đổi. M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 MISSING; #76 chưa ký; AC8 CHƯA XÁC MINH.
