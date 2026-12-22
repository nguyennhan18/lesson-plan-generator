# Bàn giao FF1 — Math Verification (2026-12-11)

Nhánh `feature/self-study-mvp`, HEAD trước phiên `4cf9bf8`, chưa push. Phạm vi: F1, F4, F6 của Final Code Review 2026-12-11 (chỉ có trong phiên chat, không có tệp báo cáo trong repo). **FF2 chưa làm. #76 chưa ký. M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING.**

## 1. Commit
| Commit | Nội dung |
| --- | --- |
| `9f145e8` | `assessment.py`, `scenes.py` (một câu prompt), test assessment và scenes |
| commit tài liệu kế tiếp | hồ sơ T14 (US12, 6.1), T03, `AGENTS.md` §10, PROGRESS, tệp này |

## 2. Hợp đồng mới (đã có trong mã)
- Mọi phương án nhiễu được xét theo text nó hiển thị, có hay không có claim. Bỏ nhãn của chính phương án ở đầu text.
- Công thức chỉ là phần giữa `$$…$$`, `$…$`, `\(…\)`, `\[…\]`. Không đọc công thức từ chữ thuần.
- Chỉ phương án gồm **đúng một** công thức đứng một mình, nói về chính biến của hàm, mới được Cổng toán phán: `verified` thì chặn (`DOUBLE_ANSWER`), `failed` thì giữ bằng chứng, khác thì Luyện tập.
- Toán ngoài dấu phân cách, lời quanh hoặc giữa công thức, `<`, `>`, `≤`, `≥`, `≠`, hay `=` có vế trái khác biến: không chặn, không cấp bằng chứng. Quy tắc vế trái cũng áp vào claim của phương án nhiễu.
- Không đổi route, `api_contract.json`, `schema_version`, dependency.

## 3. Bằng chứng
Lệnh, số liệu, probe và bảng 34 đột biến: Update Log của `project-management/PROGRESS.md`, mục "FF1". Tóm tắt tại `9f145e8`: backend 643 passed, lint 1 kept 0 broken, `npm test` 353/353, build đạt, E2E tự học 20/20 (toàn bộ 91 ca E2E không chạy lại).

## 4. Chủ dự án cần quyết
1. **Phía đáp án nhận vế trái khác biến** (ngoài phạm vi FF1): đáp án `$y=0$` cho câu "Điểm dừng của hàm số $y=x^2$ là" vẫn có bằng chứng máy. Sửa ở `binding_problem` (áp `_about_the_variable` cho claim của đáp án) hay ở Cổng toán (kiểm vế trái)? Có đưa vào FF2 không?
2. Quy tắc FF1 bảo thủ có thể làm nhiều câu của mô hình thật xuống Luyện tập; tỉ lệ chưa đo. Có cần đo trên nội dung mô hình thật trước nghiệm thu không?

## 5. Việc kế tiếp
FF2 (F2, F3, F5 của Final Code Review) theo quyết định của chủ dự án. Không bắt đầu FF2 khi chưa được duyệt.
