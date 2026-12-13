# Bàn giao FF1.2: đồng bộ bằng chứng máy đã lưu, `y'=2x`, claim phương án nhiễu (2026-12-13)

Nhánh `feature/self-study-mvp`, chưa push. HEAD trước phiên là `7db82d5` (chủ dự án chấp nhận FF1.1 và duyệt phương án B tại đây). Mục tiêu: để máy chủ là nguồn quy tắc duy nhất cho việc một bằng chứng máy còn thuộc về câu của nó, kể cả bằng chứng đã lưu từ trước và bằng chứng trong gói sao lưu nhập vào.

## 1. Commit
| Commit | Nội dung |
| --- | --- |
| `b17bcfa` | `assessment.py`, `schemas/self_study_assessment.py`, `selfStudyApi.js`, `selfStudyHistory.js`, `SelfStudyLearn.jsx`; test `test_self_study_assessment.py`, `test_self_study_scenes.py`, fixture mới `self_study_binding_cases.json`, `api_contract.json`, `self-study-math-parts.test.js`, `e2e/self-study-learn.spec.js` |
| commit tài liệu kế tiếp | PROGRESS, hồ sơ T14 (US12, mục 2.1, 6.4), T03, `AGENTS.md` §10, tệp này |

16 tệp thay vì 15: tệp thứ 16 (`test_self_study_scenes.py`, một ca tham số) được chủ dự án cho phép trong phiên, vì ca đó ghi `$y'=2x$` là "đại lượng khác", đúng ca FF1.2 được duyệt đổi.

## 2. Quyết định của chủ dự án
1. Phương án B: máy chủ là nơi duy nhất giữ quy tắc; xóa bản sao ở frontend.
2. Sửa `api_contract.json` đúng phạm vi `VerifyRequest` (thêm `question` tùy chọn).
3. Sửa `y'=2x`, `f'(x)=2x` (chỉ loại đạo hàm) và claim phương án nhiễu (kiểm đề, claim, hàm số, điều kiện và hiển thị trước khi chặn).
4. Giữ cả E2E và bản bàn giao; tệp thứ 16 cho phép trong phiên.

## 3. Hợp đồng mới
- `POST /assessment/verify` nhận `question` (tùy chọn): đúng 5 trường đã tạo vân tay, giới hạn của bản nháp Cảnh (`prompt` 1–2000, `conditions` ≤ 8, `solution_steps` ≤ 12, `options` ≤ 4 với `option_id` ≤ 40 và `text` 1–500, `answer_option_id` ≤ 40), trường lạ bị `422`.
- Bằng chứng máy, theo thứ tự:
  1. không có `question`, hoặc vân tay của nó khác `question_fingerprint`: `unknown`. Vân tay khớp **không** thay việc kiểm nội dung, nó chỉ chứng minh nội dung là nội dung đã được tính vân tay;
  2. Cổng toán chứng minh lại claim: sai thì `revoked`, không kiểm được thì `unknown`;
  3. `binding_problem` trên nội dung đã gửi (đề danh sách trắng, điều kiện, đáp án hiển thị đúng biểu thức và đại lượng): không đạt thì `unknown`;
  4. phương án nhiễu (cùng `_distractor_verdict` với lúc dựng Cảnh): được chứng minh đúng thì `revoked`, không đọc được thì `unknown`; còn lại `valid`.
- Chữ ký giáo viên không dùng `question`; client kiểm nó ở lượt riêng nên một câu máy chủ không nhận được (quá giới hạn, không đọc được) không làm mất duyệt của giáo viên.
- Khi kiểm lại, nhãn đầu phương án là chữ A–D thay cho `option_id` nháp đã mất (UUID).
- `_value_of`: `y'=…` và `f'(x)=…` (đúng biến của hàm) được đọc là vế phải, chỉ cho loại đạo hàm. Mọi cách viết khác giữ nguyên.
- `_is_an_answer`: claim của phương án nhiễu chỉ chặn khi câu không có điều kiện, đề hỏi đúng đại lượng của claim cho đúng hàm số của claim, claim đọc đúng đại lượng, và phương án chỉ có nhãn cùng lời hoặc đúng claim trong một công thức.

## 4. Tái hiện trước khi sửa (Cổng toán thật, mã `7db82d5`)
| Ca | Kết quả cũ | Kết quả mới |
| --- | --- | --- |
| Đáp án `$y'=2x$`, claim `y'=2x` | Chặn: "Tên chưa được khai báo: y" | Bằng chứng máy, `check.expression` = `2x` |
| `$f'(x)=2x$`, claim `f'(x)=2x` | Chặn | Bằng chứng máy |
| Đề "Tổng các nghiệm…", nhiễu `$-1, 1$` có claim nghiệm đúng | Chặn nhầm | Luyện tập |
| Đề "Số nghiệm…", cùng nhiễu | Chặn nhầm | Luyện tập |
| Đề "Nghiệm…", hai tập nghiệm đúng (đối chứng) | Chặn | Chặn |
| Bằng chứng đã lưu với đáp án `$y=0$`, đề "tại $x=1$", "bậc hai", "tập xác định", nhiễu chữ thuần `2x`, có điều kiện, hàm khác | Learn đếm theo quy tắc cũ | `unknown` (Luyện tập) |
| Bằng chứng đã lưu với nhiễu `\(2x\)` hoặc `$y'=2x$` trùng đáp án | Learn đếm | `revoked` |

## 5. Bảo toàn dữ liệu
Không đường mã nào của FF1.2 ghi vào IndexedDB hay máy chủ: bằng chứng cũ vẫn nằm trong bản ghi, lịch sử học giữ nguyên các lượt (kể cả `assessment_at_submission: 'correct'`), xác nhận chuyên môn của Cảnh và duyệt đáp án giữ nguyên. Learn chỉ thôi tính bằng chứng không còn hiệu lực, nên điểm hiện hành tính lại (cùng cơ chế khi duyệt bị thu hồi). E2E nhập Backup so sánh nguyên văn kho `lessons` và các lượt của kho lịch sử trước và sau khi mở Learn.

## 6. Hiệu năng (đã đo, Cổng toán thật, tải máy ~9)
| Câu | 1 lượt Cổng toán (trước FF1.2) | Kiểm lại, cache lạnh | Kiểm lại, cache ấm |
| --- | --- | --- | --- |
| đạo hàm, 3 nhiễu là công thức | median 1723 ms | median 7090 ms (max 7259) | 6 ms |
| nghiệm, 3 nhiễu là công thức | median 1680 ms | median 6970 ms (max 7204) | 5 ms |

Mỗi phương án nhiễu là một công thức đứng riêng thêm một lượt `spawn`. Learn kiểm tuần tự từng câu nên Bài học nhiều câu có bằng chứng mở chậm hơn ở lần đầu sau khi máy chủ khởi động (cache `_PROVEN` nằm trong tiến trình). Chưa tối ưu.

## 7. Hạn chế
- **Client cũ.** Giao diện chưa tải lại sau nâng cấp không gửi `question`: mọi bằng chứng máy là `unknown` (Luyện tập) cho tới khi tải lại. Chữ ký giáo viên không ảnh hưởng. Không có đường tương thích ngược, cố ý.
- **Nhãn workspace.** `AnswerBasis` và nhãn câu trong `SelfStudyScenes.jsx` ("Cổng toán kiểm chứng", "đã kiểm bằng máy") đọc bằng chứng đã lưu, không hỏi lại máy chủ. Một Bài học cũ có thể còn nhãn máy ở workspace khi Learn tính câu đó là Luyện tập. Chưa sửa (cần thêm tệp; E2E `self-study-learn.spec.js:130` đang kiểm nhãn này).
- **Nhãn phương án.** Chỉ chữ A–D khi kiểm lại.
- **Tin cậy.** Máy chủ nhận nội dung câu từ trình duyệt và chỉ kiểm sự nhất quán của nó với bằng chứng; đúng niềm tin như trước (bằng chứng máy không phải chữ ký).
- **Đánh đổi của claim nhiễu.** Câu thật sự có hai đáp án đúng nhưng đề có lời dẫn lạ, hoặc phương án nhiễu hiển thị khác claim của nó, nay xuống Luyện tập thay vì bị chặn. Chỉ bớt đường chặn.
- **Backlog Toán chưa hỗ trợ** (không mở rộng parser): danh sách ở hồ sơ T14 mục 6.4 và Known Issues (k).

## 8. Bằng chứng
- Backend `-m 'not corpus_integration'`: 849 passed, 4 deselected (trước FF1.2: 767; thêm ca tham số và ca fixture). `make lint`: 1 kept, 0 broken. `npm test`: 359/359. Build đạt. E2E tự học 12 tệp: 73 passed. Chưa chạy lại `ban-lam-viec`, `recovery-helper`.
- TDD: 9 lát dọc, đỏ trước (fixture dùng chung 11/22 ca đỏ; `y'=2x` 15 ca đỏ; claim nhiễu 10 ca đỏ). Test `-k "limits"` (14 ca) viết sau schema nên được kiểm bằng đột biến thay vì đỏ trước.
- Đột biến thủ công: backend 33, frontend 10, E2E 1; tất cả bị bắt. Hai sống sót ở lượt đầu: M02 là đột biến no-op do tôi viết sai (viết lại bị bắt) và M21 (bỏ NFC ở `_is_an_answer`, bị bắt sau khi thêm ca NFD). M12 (`[^=]+` thành `.+` trong `_value_of`) là đột biến tương đương, không quan sát được, giữ nguyên.
- Không chạy `/code-review` (dùng subagent, phiên cấm); tự rà diff.
- Chưa gọi LLM thật; chưa push; chưa comment hay đóng vé.

## 9. Việc kế và quyết định cần chủ dự án
1. Đo tỉ lệ Đánh giá/Luyện tập/Bị chặn trên LLM thật **sau Final Regression** (kế hoạch ở hồ sơ T14 mục 2.1, đã bổ sung chỉ số FF1.2). Ngưỡng do chủ dự án đặt.
2. Hai vé nên mở: nhãn workspace theo bản máy chủ vừa kiểm; chi phí kiểm lại (chạy song song hoặc bộ nhớ đệm bền).
3. Có chấp nhận đánh đổi của claim nhiễu (mục 7) không.
