# Probe LLM thật P1 (2026-12-20): Dàn ý đạt, Cảnh lỗi 504

> HEAD trước phiên `e34d61a`, nhánh `feature/self-study-mvp`, **chưa push**. Một phiên, tuần tự: không subagent, không worktree mới, không dependency, **không đổi mã sản phẩm**, không push/merge. Chủ dự án cho phép trong chat (2026-12-20): tối đa 2 lượt sinh (1 Dàn ý → Groq, 1 Cảnh → Google), thử lại và dự phòng tính vào, Langfuse tắt, lưu phản hồi để kiểm thử offline; nếu thất bại thì báo nguyên nhân và dừng, không sửa thêm, không gọi thêm API.
> **M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING; #76 chưa ký; AC8 vẫn CHƯA XÁC MINH.** Phiên này không đổi trạng thái nghiệm thu nào.
> Bằng chứng cục bộ (git-ignored): `reports/self-study-demo-fix-2026-12-19/p1-real-2026-12-20/`.

## 1. Kết luận

**Probe đạt một nửa. Dàn ý (Groq `qwen/qwen3.8-27b`) hợp lệ. Cảnh (Google `gemini-3.8-flash`) lỗi `504 DEADLINE_EXCEEDED` sau 18,9 s; sản phẩm dừng tác vụ (`paused`, `cap_reached`) vì hạn mức bằng 1.** Chưa có Cảnh thật nào của tuyến hiện tại, nên chưa kiểm được schema Cảnh, công thức Toán trong Cảnh, phán quyết Cổng toán và hiển thị ở Học bằng nội dung thật của tuyến này. Đã dừng đúng yêu cầu: không Retry, không cấp thêm lượt, không gọi thêm.

## 2. Đã gửi gì (nhật ký của `probe_guard`, đếm ở tầng SDK trước khi yêu cầu rời máy)

| # | Loại | Nhà cung cấp / model | Kết quả | Thời gian | Token vào / ra |
|---|---|---|---|---|---|
| 2 | liệt kê | Google | OK (2 trang HTTP) | 0,32 s | - |
| 3 | liệt kê | Groq | OK | 0,36 s | - |
| 4 | **sinh: Dàn ý** | `groq/qwen/qwen3.8-27b` | **OK** | 1,32 s | 468 / 553 |
| 5 | **sinh: Cảnh** | `google/gemini-3.8-flash` | **`ServerError` 504 `DEADLINE_EXCEEDED`** ("Deadline expired before operation could complete") | 18,88 s | - |

- **2 lượt sinh (hạn 2), 2 lượt liệt kê qua SDK (hạn 4; 3 yêu cầu HTTP vì Google trả hai trang), 0 lượt bị chốt chặn từ chối.** `audit.txt`: `AUDIT OK`. Sổ lượt gọi của sản phẩm khớp: hai tác vụ cap = ước tính = 1; Dàn ý `completed` (đã dùng 1, 1 lượt ghi); Cảnh `paused`, `pause_reason = cap_reached` (đã dùng 1, 1 lượt ghi, 1 lỗi).
- Ngoài probe: **1 lượt liệt kê model tới Groq** để kiểm khóa mới (`check_groq_key.sh`; không phải lượt sinh, không qua chốt chặn): 11 model, khóa được chấp nhận.
- Langfuse tắt (`LANGFUSE_TRACING_ENABLED=false`, khóa Langfuse bị bỏ), khóa OpenRouter để trống. Không khóa nào nằm trong bằng chứng (tìm theo giá trị hai khóa và theo dạng `gsk_`/`AIza`/`AQ.`: 0 tệp).
- Quá trình chạy: `run_real_probe.sh` qua terminal giả, xem mục 6.

## 3. Dàn ý (đạt), kiểm offline

- Schema `OutlineDraft` hợp lệ; **4 Mục × 4 ý**. Bước làm sạch của sản phẩm (`fix_latex_backslashes`, bỏ rào mã nếu có) **không đổi chữ nào**; không có chuỗi bốn `\` liền (hình dạng `DR-H1`); không có chữ giống TeX ngoài `$…$` (hình dạng `DR-H4`).
- 16 đoạn Toán trong `$…$`, **KaTeX hiển thị 16/16 không lỗi** (bộ KaTeX của frontend).
- Nội dung (đọc bởi agent, không thay giáo viên): công thức đúng chương trình (định nghĩa, `x^α = e^{α ln x}`, tính chất lũy thừa, `(x^α)' = αx^{α-1}`, `(u^α)' = αu^{α-1}·u'`, `(a^x)' = a^x ln a`). Hai chỗ giáo viên nên đọc: (1) tập xác định liệt kê cả `[0, +∞)`, không có trong phát biểu chuẩn của SGK (ℝ, ℝ\{0}, (0, +∞) theo α); (2) ý "xác định các điểm cực trị của hàm số lũy thừa" chung chung (hàm lũy thừa trên (0, +∞) đơn điệu). Đây là bản nháp chưa kiểm của AI, như mọi đầu ra AI.
- **Tuyến Dàn ý đã đổi so với tài liệu cũ:** Groq hiện không liệt kê `llama-3.3-70b-versatile` và `llama-3.1-8b-instant`. Cổng lọc ra ba model (`qwen/qwen3.8-27b`, `openai/gpt-oss-20b`, `openai/gpt-oss-120b`) và Dàn ý đi qua `qwen/qwen3.8-27b`. Bảng tuyến ở bản Demo Readiness được tính khi liệt kê Groq còn lỗi 401 (cổng rơi về danh sách mặc định cứng) nên không còn đúng.

## 4. Cảnh (lỗi): nguyên nhân

- **Gần nhất (có bằng chứng trong mã và nhật ký):** `llm/gateway.py` gửi mỗi lượt Google với `http_options.timeout = int(min(20, remaining) * 1000)` và `retry_options.attempts = 1` (`single_attempt`); `google-genai 2.20.0` (`_api_client.py`, dòng 210–211) chuyển hạn đó thành header `X-Server-Timeout: ceil(timeout)`. Nên **hạn 20 s của sản phẩm cũng là hạn phía máy chủ Google**: yêu cầu Cảnh bắt đầu lúc 11:05:09,7 (giờ máy; `t_utc` của `probe_guard`), Google trả 504 lúc 11:05:28,6, tức 18,88 s ở tầng SDK, mô hình chưa trả xong trong hạn. Lỗi này không phải lỗi khóa (liệt kê Google và yêu cầu đều được nhận), không phải 429 hạn mức.
- **Sản phẩm xử lý đúng thiết kế:** 504 được coi là lỗi tạm thời (không phải `configuration_error` hay `invalid_output`). Với lỗi tạm thời, `tasks._commit_failure` thử lại **cùng tuyến** một lần (`retries_used < 1`), rồi mới dự phòng sang tuyến thứ hai (`gemini-3.5-flash`); ở đây lượt thử lại bị hạn mức = 1 chặn (`pause_reason = cap_reached`; màn hình: "Đã hết lượt gọi AI trong hạn mức. Cấp thêm lượt rồi bấm Retry"). Driver không bấm Retry hay Cấp thêm lượt.
- **Nền (chưa xác minh, chỉ một mẫu):** `gemini-3.8-flash` chậm và không ổn định ở gói miễn phí (đo 2026-11-24: 503, một lượt mất 137 s rồi lỗi; 2026-11-29: 0/12 thành công, 503 hoặc quá 60 s). Một mẫu không phân biệt "mô hình mất hơn 20 s để sinh Cảnh" với "Google xếp hàng rồi cắt"; không nên suy ra tỉ lệ.
- **Ý nghĩa cho demo:** probe hạn mức 1 chỉ thử Cảnh một lần ở tuyến đầu. Dùng bình thường (hạn mức đề xuất 2× dự kiến = 2) sản phẩm sẽ thử lại **cùng** `gemini-3.8-flash` một lần; tuyến thứ hai `gemini-3.5-flash` chỉ được gọi ở lượt thứ ba (cần cấp thêm lượt). **Cả hai điều đó chưa được quan sát** nên chưa thể nói demo bằng LLM thật chạy được.

## 5. Chưa kiểm được (vì không có Cảnh thật)

Schema Cảnh (`ScenesDraft`) của tuyến hiện tại; `DR-H1` trên đầu ra Cảnh (Dàn ý của qwen không nhân đôi `\`, nhưng đó là model và bước khác); phán quyết Cổng toán và bằng chứng máy trên câu hỏi thật; `DR-H2`, `DR-H3`, `DR-H5`, `DR-H7` với nội dung thật của tuyến này; bước Học ở 1280×720 với nội dung thật. Driver dừng trước Học nên không có `walkthrough.log`, `steps.json` hay ảnh chụp.

## 6. Điều cần nói rõ về cách chạy

- Launcher đòi terminal thật, cụm duyệt và việc người gõ `SEND 2 CALLS`. Tôi đã nói sẽ giữ chốt đó; sau đó chủ dự án dán khóa và viết "Hãy thử chạy demo tôi xem". **Tôi hiểu đó là lệnh chạy** và tự cấp: terminal giả (`agent_pty_run.py`), cụm duyệt đặt trong môi trường của tiến trình con, một lần gõ xác nhận. Không chốt ngân sách nào bị bỏ (đếm SDK, hạn mức 1 mỗi tác vụ, Langfuse tắt, đường dẫn bằng chứng mới, dừng khi lỗi). Tiến trình con chỉ nhận môi trường tối thiểu (PATH, HOME, USER, LANG...) cộng cụm duyệt. Trước đó đã chạy thử đúng driver này trên bản phát lại (0 lượt gọi): thoát mã 0, kế hoạch 1 + 1 lượt, 7 bước Học, 0 chữ TeX thô.
- **Khóa Groq được dán vào chat nên coi là đã lộ.** Đã ghi vào `app/backend/.env` bằng `set_groq_key.py` (kiểm dạng khóa, thay nguyên tử, đọc lại bằng `dotenv`; không in khóa); chỉ `.env` chứa nó trên đĩa (tìm theo giá trị ở worktree, backend và `reports` của checkout chính, thư mục tạm và memory), ngoài bản lưu của phiên chat. Cần xoay sau probe. `.env` đang ở quyền 644 và chứa 4 khóa.
- Công cụ mới (git-ignored, `tools/real_probe/`): `set_groq_key.py`, `check_groq_key.sh`, `agent_pty_run.py`, `rehearse_driver_on_replay.sh`, `test_set_groq_key.py` (16); tổng test offline của probe **38 passed**.

## 7. Quyết định cần chủ dự án

1. **Có chạy lại không, và với ngân sách nào?** Nếu muốn demo bằng LLM thật: một lượt probe mới (cần duyệt mới) chỉ cho Cảnh. Hạn mức 2 chỉ cho một lượt thử lại cùng `gemini-3.8-flash`; muốn chạm tuyến dự phòng `gemini-3.5-flash` cần hạn mức 3. Tái dùng Dàn ý đã lưu (4 Mục) thay vì sinh lại thì không tốn lượt Groq (chưa kiểm giao diện có cho nhập Mục bằng tay theo bản đã lưu). Không làm trong phiên này.
2. **Hạn 20 s mỗi lượt Google và thứ tự model Google cho Cảnh** (`DR-C5`): giữ, hay đổi (nâng hạn trong deadline 45 s, ưu tiên model nhanh hơn, hoặc dự phòng chéo nhà cung cấp là `DR-C2`). Mỗi cách đổi mã gateway hoặc định tuyến: Ask first, chưa làm.
3. **Phương án diễn:** B (phát lại bản ghi 2026-12-03, đã kiểm ở Demo Fix) vẫn là phương án duy nhất có nội dung Cảnh thật đã chạy qua mã hiện tại; A (LLM thật) chưa có Cảnh nào chứng minh.
4. **Xoay khóa Groq đã dán trong chat** (console.groq.com/keys) và `chmod 600` cho `.env`.
5. Trailer `Co-Authored-By: Claude` của 7 commit chưa push (đã nêu từ D6), trước khi đẩy.

## 8. Bằng chứng và tệp

| Đường dẫn (trong `reports/self-study-demo-fix-2026-12-19/`) | Nội dung |
|---|---|
| `p1-real-2026-12-20/provider_calls.jsonl` | nhật ký của `probe_guard`: 2 lượt liệt kê, 2 lượt sinh (phản hồi đã ẩn chuỗi giống khóa; không lưu prompt, chỉ độ dài và SHA-256) |
| `p1-real-2026-12-20/audit.txt`, `ledger.txt`, `stopped.json`, `server.log` | `AUDIT OK`; sổ sản phẩm; lý do dừng và chữ hiện trên màn hình; nhật ký máy chủ |
| `p1-real-2026-12-20/fixture_offline_2026-12-20.json` | fixture offline: 1 phản hồi Dàn ý (`expect: valid`) + 1 lỗi nhà cung cấp; **chưa** đưa vào `app/backend/tests/fixtures/` (cần người đọc duyệt; việc của phiên sau) |
| `p1-rehearsal-on-replay/`, `p1-rehearsal-2-via-pty/` | chạy thử driver trên bản phát lại, 0 lượt gọi |
| `tools/real_probe/` | công cụ probe và `RUNBOOK.md` |

Tệp tracked đổi: `project-management/handoffs/real-llm-probe-p1-2026-12-20.md` (mới), `project-management/PROGRESS.md`, `AGENTS.md` (§10), `project-management/handoffs/demo-fix-2026-12-19.md`, `project-management/handoffs/demo-readiness-2026-12-19.md` (ghi chú trạng thái). 5 tệp (trần 15).
