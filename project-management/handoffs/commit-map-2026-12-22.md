# Đối chiếu mã commit cũ → mới (2026-12-22)

Ngày 2026-12-22, trước khi đẩy nhánh `feature/self-study-demo-mvp` lên origin lần đầu, chủ dự án yêu cầu bỏ dòng `Co-Authored-By` khỏi 7 commit cũ
của `feature/self-study-mvp` (chưa từng lên origin). Lời commit của 44 commit từ `c0b865c` tới đầu nhánh được viết lại bằng `git commit-tree`:
cây tệp, tác giả, người commit và thời điểm của từng commit giữ nguyên (đã kiểm 44/44), chỉ 7 dòng trailer bị bỏ. Vì mã commit tính cả lời commit,
mọi commit từ `c0b865c` trở về sau đổi mã.

PROGRESS, AGENTS, các bản bàn giao và lời commit cũ vẫn trích mã cũ. Tra mã mới ở bảng dưới. Lịch sử cũ còn ở nhánh cục bộ
`backup/self-study-demo-mvp-truoc-go-trailer` và ở `feature/self-study-mvp` trên máy của chủ dự án; hai nhánh này không được đẩy.
Commit trước `c0b865c` (gồm `origin/feature/self-study-mvp` = `b7f5d54`) giữ nguyên mã.

| Mã cũ | Mã mới | Ghi chú | Tiêu đề |
|---|---|---|---|
| `c0b865c` | `a8abe40` | bỏ trailer | fix(self-study): gói sao lưu có nguồn vượt trần nhập được một phần sau khi người dùng xác nhận, nguồn bị bỏ được báo rõ, trần 24/48 MiB giữ nguyên (FF2: F2) |
| `ccd868a` | `6c189c7` | bỏ trailer | fix(self-study): bước có dữ kiện nguồn không còn khớp chỉ dừng riêng nó, các bước khác vẫn chạy và tác vụ tạm dừng source_changed khi hết bước để chạy (FF2: F3) |
| `93267f1` | `d57cedc` | bỏ trailer | docs: ghi kết quả FF2 (nhập một phần gói cũ, bước lỗi dữ kiện không dừng cả tác vụ, sửa T03), bản bàn giao |
| `ce76a8d` | `3364c5f` | bỏ trailer | docs: ghi kết quả đo hiệu năng kiểm lại bằng chứng (#99) và trạng thái #98, bản bàn giao Focused Fix |
| `57738de` | `b956192` | bỏ trailer | fix(self-study): nhãn máy ở Bàn làm việc chỉ hiện khi máy chủ trả valid cho Cảnh đang mở, khóa theo nội dung câu và bằng chứng, bỏ kết quả đến muộn (#98) |
| `82a47b6` | `5a6adc9` | bỏ trailer | docs: ghi triển khai #98, đo lại chi phí kiểm lại (#99), đồng bộ T03, nghiệm thu, AGENTS và bản bàn giao |
| `ac4db30` | `a6e3ad4` | bỏ trailer | docs: khảo sát #99 (nguyên nhân chi phí kiểm lại, so sánh phương án, đề xuất forkserver cho math.*, AC, seam và kế hoạch benchmark) |
| `60baba2` | `91a5ce8` |  | feat(jobs): forkserver nạp sẵn SymPy cho tác vụ math.* (tùy chọn LESSONAI_JOB_START, mặc định spawn) (#99) |
| `843d71d` | `f4b046c` |  | docs: ghi triển khai #99 (forkserver tùy chọn cho math.*, mặc định spawn), số đo, đột biến, AC8 chờ CI Ubuntu; đồng bộ AGENTS, repository, env.example, nghiệm thu và bản bàn giao |
| `aa0c025` | `1412657` |  | docs: điều tra hai ca E2E đỏ (lỗi sản phẩm của #98) và forkserver không phản hồi (#99), đề xuất AC, seam TDD, tệp và quyết định chờ duyệt, chuẩn bị xác minh Linux |
| `4db8829` | `2a4f545` |  | fix(self-study): mở Cảnh không mất sự kiện mở và không làm trang dịch dưới con trỏ; E2E tái hiện xác định (#98) |
| `a9e85f2` | `eb8d807` |  | fix(jobs): không hỏi lại forkserver đang im lặng và dừng nó khi thoát (#99) |
| `ffb45cb` | `66adcdb` |  | chore(scripts): đưa hai công cụ xác minh Linux của #99 vào scripts/quality (D5) |
| `0831096` | `a18e030` |  | docs: ghi triển khai sửa hai ca E2E đỏ (#98) và chặn forkserver không phản hồi (#99); đồng bộ AGENTS, env.example, PROGRESS và bản bàn giao |
| `5cad57e` | `dbbd4ff` |  | test(jobs): lượt khởi động bỏ dở mà thất bại (server chết) cũng đóng cổng (#99) |
| `f7268b9` | `ad9dcd7` |  | test(jobs): ca an toàn pid của forkserver phải có một tiến trình con đang sống, nếu không pid 0 và -1 qua test vì lý do sai (#99) |
| `e590a88` | `90de0f0` |  | docs(jobs): ghi rõ lượt waitpid của _our_forkserver cũng dọn server đã thoát, nên không còn gì để dừng (#99) |
| `b950d86` | `df03a88` |  | docs: ghi số regression, đột biến và tự rà soát của Focused Fix (#98, #99) |
| `04c2b2b` | `3d3c686` |  | fix(scripts): ac8_report ưu tiên FAILED (mã 1) trước NOT VERIFIED (mã 3) khi có ca hỏng cùng ca bỏ qua hoặc thiếu (#99) |
| `c2fe72a` | `1ffa706` |  | fix(self-study): đoạn "Căn cứ đáp án" luôn đúng hai dòng, phần bị cắt đọc được bằng nút "Xem đầy đủ" (#98) |
| `add963f` | `ccc3f34` |  | docs: đính chính A2 và M10 của review aa0c025..b950d86 (#99) |
| `7235ce3` | `27468e7` |  | docs: báo cáo thử nghiệm C3 (forkserver chết sau khi fork) và bản bàn giao Focused Fix sau review (#99) |
| `7f9c567` | `859c58a` |  | docs: trỏ bản bàn giao review-fixes tới thư mục bằng chứng A1 và C1 (#98, #99) |
| `7db20d1` | `74b4824` |  | fix(jobs): forkserver chết sau khi fork worker trả job_crashed, không chạy lại cùng lượt bằng spawn (C3, #99) |
| `21ad7e0` | `a62c7c9` |  | docs: bản bàn giao sửa C3 (EOFError của forkserver), PROGRESS và AGENTS §10 theo hành vi mới, con mồ côi còn nguyên (#99) |
| `bddd733` | `2db2f9f` |  | test(scripts): ac8_report.py liệt kê ba ca server-chết-thật C3a–c ở nhóm tham khảo, kèm trạng thái từng ca (#99) |
| `6201595` | `3c3f76a` |  | ci: job e2e (Playwright, backend thật, provider giả) và hai bước kiểm chứng Linux của #99 ở job backend (D6) |
| `f3e1978` | `41037fa` |  | docs: bản bàn giao D6 (E2E vào CI, chuẩn bị xác minh Linux), PROGRESS, AGENTS, repository.md và infra/README.md theo workflow mới (#99) |
| `2e4af2a` | `9f9d635` |  | docs: bản bàn giao Demo Readiness (khởi động đã kiểm, kịch bản demo, kế hoạch LLM thật, lỗi ảnh hưởng demo), PROGRESS và AGENTS §10 |
| `b2de68a` | `812f222` |  | fix(llm): rút bốn dấu \ liền trước lệnh LaTeX đã biết về hai khi làm sạch đầu ra mô hình (DR-H1) |
| `f9dce2f` | `fb84f3c` |  | fix(self-study): thông báo câu bị chặn nêu mệnh đề máy đã kiểm và vì sao không khớp câu hỏi (DR-H5) |
| `2de0f2e` | `edb599e` |  | fix(self-study): Học dựng Toán ở tên Cảnh và điều kiện, bước mở ở đầu, thanh Trước/Tiếp dính đáy, danh sách Phần thành hộp cuộn (DR-H2, DR-H3, DR-H7) |
| `e34d61a` | `704e501` |  | docs: bản bàn giao Demo Fix (nguyên nhân gốc DR-H1/H2/H3/H5/H7, TDD đỏ-xanh, bản ghi thật phát lại trước/sau, probe P1 đã chuẩn bị chưa chạy), PROGRESS, AGENTS §10 |
| `c901581` | `b3b88ae` |  | docs: bản bàn giao probe LLM thật P1 (Dàn ý Groq qwen đạt; Cảnh Google gemini-3.8-flash 504 hết hạn 20 s), PROGRESS, AGENTS §10 |
| `f2e8c8d` | `56f9eff` |  | feat(self-study): demo phát lại phản hồi LLM thật đã ghi (replay) |
| `a005fc1` | `ea83fcb` |  | feat(self-study): giao diện Học mới |
| `9b577ad` | `9c2215c` |  | fix(self-study): dàn công thức toán ở Học, Cảnh và đầu đồ thị |
| `6cccbab` | `378b2ee` |  | fix(self-study): chỉ hiện nút Áp dụng Cảnh AI khi tác vụ không còn chạy |
| `efe6cab` | `5d1356b` |  | fix(demo): chọn cổng demo bằng DEMO_PORT, Vite chạy --strictPort |
| `cf7091d` | `e0bb141` |  | feat(self-study): bố cục màn soạn Dàn ý/Cảnh cùng phong cách màn Học và thanh bước soạn |
| `6ccd1e1` | `f2dc566` |  | feat(self-study): lời giảng AI cho từng khối của Cảnh |
| `42c661c` | `ab4aef5` |  | test(e2e): ca FF1.2 đọc «Lịch sử trả lời» đã dàn công thức, như các ca khác sau 9b577ad |
| `33dea97` | `6c6e78f` |  | test(demo): diễn tập demo mở Cảnh có câu x^4 trước khi đọc nhãn máy, theo #98 |
| `ebe305a` | `c30f132` |  | docs: ghi gộp demo Tự học và Lời giảng lên self-study-mvp, kết quả chạy Groq thật; AGENTS §10 theo bố cục Học mới |

## Phần 2: `feature/provider-expansion` và nhánh tích hợp (cùng ngày)

Sau khi nhánh tích hợp đã đẩy, chủ dự án yêu cầu bỏ dòng `Co-Authored-By` khỏi 11 commit của `feature/provider-expansion` và force-push. Lời của 18 commit
từ `b6d13ea` tới `364499e` được viết lại bằng `git commit-tree` (cây tệp, tác giả, người commit và thời điểm giữ nguyên); ba commit đầu của `feature/tich-hop-main`
được dựng lại trên đó với cùng cây tệp. Tài liệu thiết kế, `reports/t01-t02-probe-2026-12-03/` (bằng chứng, không sửa) và PROGRESS vẫn trích mã cũ
(`56eb91f`, `7bb1e90`, `e7a8905`): tra mã mới ở bảng dưới. Lịch sử cũ còn ở nhánh cục bộ `backup/provider-expansion-truoc-go-trailer`; không đẩy nhánh này.

| Mã cũ | Mã mới | Ghi chú | Tiêu đề |
|---|---|---|---|
| `b6d13ea` | `c5b7350` | bỏ trailer | feat(llm): nghiên cứu nguồn ngoài có kiểm chứng + loại OpenRouter, cố định model Gemini/Groq |
| `65425d8` | `062dd1b` |  | feat(frontend): chuyển Bàn làm việc sang hệ thiết kế studio và thêm thanh tiến trình 4 bước |
| `aeffbf0` | `20e5cb4` |  | feat(llm): thay Google Search grounding bằng bước làm giàu Gemini, thêm dự phòng và hạn mức ngày |
| `56eb91f` | `88a1818` |  | feat(frontend): màn mở đầu Bàn làm việc với banner, ô soạn kiểu trò chuyện và thẻ gợi ý |
| `69f0366` | `877facb` | bỏ trailer | fix(llm): ghi mã HTTP thật của lỗi LLM vào log gateway |
| `8b06093` | `b70cff5` | bỏ trailer | docs(adr): ADR 0015 + kế hoạch mở rộng provider và nghiên cứu web |
| `d65e045` | `cf1cc74` | bỏ trailer | feat(providers): catalog 44 preset metadata (P1 slice 1, ADR 0015) |
| `cfa88f7` | `0751520` | bỏ trailer | feat(llm): phân loại lỗi provider + chính sách retry dùng chung (P1 slice 2, ADR 0015) |
| `0776555` | `f0472ea` | bỏ trailer | refactor(llm): tách adapter Gemini khỏi gateway.py, không đổi hành vi (P1 slice 3, ADR 0015) |
| `00d9eb0` | `35d2d5d` | bỏ trailer | feat(llm): adapter OpenAI Chat, contract-tested (P1 slice 4, ADR 0015) |
| `8337971` | `b1726e9` | bỏ trailer | feat(providers): Connection/Assignment config, atomic + revision (P1 slice 5, ADR 0015) |
| `9152f71` | `1cef6c0` | bỏ trailer | docs: sửa trích dẫn sai issue #62 trong ADR 0015/AGENTS.md |
| `1ab378c` | `6218801` | bỏ trailer | feat(llm): nối Assignment vào get_active_routes cho google/groq (P1 slice 6, ADR 0015) |
| `7bb1e90` | `be42ac3` | bỏ trailer | feat(frontend): UI Cài đặt nhà cung cấp/model (P1 slice 7, ADR 0015) |
| `e7a8905` | `746b3e5` |  | docs(probe): bằng chứng kiểm chứng công nghệ T01/T02 (#63, #64) |
| `216e4d6` | `ba07a31` |  | docs(probe): bổ sung bằng chứng T01/T02 (#63, #64) |
| `8b0d729` | `6c2dc7e` |  | docs(glossary): thống nhất thuật ngữ cho định hướng tự học |
| `364499e` | `ea7075e` |  | docs(readme): giới thiệu định hướng tự học Toán 12 |
| `9cc0892` | `eeb3cdd` |  | Merge branch 'feature/provider-expansion' into feature/tich-hop-main |
| `8230795` | `7329cda` |  | Merge branch 'feature/self-study-demo-mvp' into feature/tich-hop-main |
| `aec6ee5` | `423499f` |  | feat(llm): task riêng cho Dàn ý tự học và Cảnh, Groq trước, Gemini không suy luận dự phòng (D1) |
