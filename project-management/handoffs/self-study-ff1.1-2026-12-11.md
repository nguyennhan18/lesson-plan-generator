# Bàn giao FF1.1: bổ sung FF1, Math Verification (2026-12-11)

Nhánh `feature/self-study-mvp`, chưa push. HEAD trước phiên là `d14cd72` (chủ dự án chấp nhận FF1 và duyệt FF1.1 tại đây). Mục tiêu: khép kín lỗi cấp bằng chứng máy cho đáp án không đúng đại lượng Toán học. **FF2 chưa làm. #76 chưa ký. M1–M5, AC03 #77, AC05 #72/#75 và ngưỡng #94 vẫn MISSING.**

## 1. Commit
| Commit | Nội dung |
| --- | --- |
| `39ee437` | `assessment.py`, `runtime.py` (đề câu có bằng chứng của provider giả), `scenes.py` (hai câu prompt), test assessment, scenes, real_llm_fixtures, fixture `self_study_math_parts.json`, hằng `PROVEN` của test frontend |
| `e747c92` | Thêm một test: đáp án nêu đại lượng khác mà giá trị bị chứng minh sai vẫn bị chặn |
| commit tài liệu kế tiếp | PROGRESS, hồ sơ T14 (US12, mục 2.1, 6.1, 6.2), T03, `AGENTS.md` §10, tệp này |

## 2. Quyết định của chủ dự án trong phiên
1. **Kiểm đề bằng danh sách trắng toàn đề.** Hai phương án không chọn: chỉ kiểm câu hỏi, hoặc chỉ sửa phía đáp án.
2. **Bản sao frontend `proofBindsQuestion`:** ghi thành hạn chế, làm sau.

## 3. Hợp đồng mới (đã có trong mã, `binding_problem`)
- **Chỉ bớt bằng chứng, không thêm đường chặn.** Cổng toán vẫn phán claim của đáp án trước (thứ tự đã duyệt). Đáp án bị chứng minh sai vẫn bị chặn, kể cả khi có vế trái khác (ví dụ `$y=-1$`).
- **Đề.**
  - Mọi công thức là chính hàm số (câu đạo hàm còn nhận `y'`, `f'(x)`). Không có Toán ngoài dấu phân cách.
  - Mọi từ thuộc cụm hỏi đúng loại hoặc từ trung tính, và phải có cụm hỏi.
  - Bỏ `tập xác định`, `đồng biến`, `nghịch biến` khỏi từ hỏi. `cực đại`/`cực tiểu` chỉ được dùng khi danh sách cực trị chỉ có loại đó.
- **Đáp án.**
  - Đúng một công thức giữa dấu phân cách, chỉ kèm nhãn của chính nó, và trùng claim.
  - Đọc đúng đại lượng theo loại: nghiệm, điểm dừng, điểm loại trừ nhận giá trị hoặc `x=…`; tiệm cận nhận `x=…`, `y=…`; đạo hàm, dấu, cực trị không có quan hệ. Mọi loại đều không nhận `<`, `>`, `≤`, `≥`, `≠`.
- **Phương án nhiễu** dùng cùng quy tắc theo loại. Hành vi FF1 của 5 loại giữ nguyên; tiệm cận `y=…` nay được đọc.
- Không đổi route, `api_contract.json`, `schema_version`, dependency hay Cổng toán.

## 4. Bằng chứng
Lệnh, số liệu, các lỗ hổng tìm thấy và bảng 36 đột biến: Update Log của `project-management/PROGRESS.md`, mục "FF1.1". Tóm tắt:
- Backend `-m 'not corpus_integration'`: 767 passed tại `e747c92`.
- `make lint`: 1 kept, 0 broken. `npm test`: 353/353. Build đạt.
- E2E tự học (12 tệp): 72/72. Toàn bộ E2E (91 ca) không chạy lại.
- 53 ca đỏ trên mã `d14cd72`. 36/36 đột biến bị bắt.

## 5. Chủ dự án cần quyết
1. **Bản sao frontend `proofBindsQuestion` / `KIND_WORDS`:** cập nhật theo FF1 và FF1.1 lúc nào, ở FF2 hay vé riêng? Cho tới lúc đó, bằng chứng đã lưu hoặc nhập vẫn được Learn đếm theo quy tắc cũ.
2. **Đo tỉ lệ Đánh giá/Luyện tập/Bị chặn trên LLM thật** (kế hoạch ở mục 2.1 hồ sơ T14): chạy khi nào, và ngưỡng chấp nhận là bao nhiêu.
3. **Ngoài phạm vi, có từ trước:**
   - Claim của phương án nhiễu được chứng minh đúng vẫn chặn câu khi đề hỏi đại lượng khác.
   - Đáp án có claim `y'=2x` (`derivative`) bị chặn là `invalid_input` dù là cách viết hợp lệ.
   - `x_1=…, x_2=…` chưa được bằng chứng máy.

## 6. Việc kế tiếp
FF2 (F2, F3, F5 của Final Code Review) theo quyết định của chủ dự án. Không bắt đầu FF2 khi chưa được duyệt.
