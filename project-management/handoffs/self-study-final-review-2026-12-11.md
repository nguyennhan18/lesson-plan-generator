# Bàn giao cho Final Review — MVP tự học Toán (S8, 2026-12-11)

Nhánh `feature/self-study-mvp`, HEAD trước S8 `dfc8b9f`, chưa push. Spec cha #62. Mọi commit chỉ ở nhánh cục bộ; không vé GitHub nào được đóng hay comment (chỉ #97 được mở ở S7.1 theo yêu cầu). **Nghiệm thu #76 chưa được ký. M1–M5 chưa đóng.**

## 1. Đọc theo thứ tự này
1. `project-management/PROGRESS.md`: Current Status, Known Issues, Update Log (mục S1–S7.1 và S8).
2. `docs/architecture/self-study-mvp-acceptance.md`: mục 3 (24 US), 4 (còn MISSING), 5 (findings và cột "Đã sửa"), **6 (đã triển khai / kiểm thử tự động / chưa nghiệm thu thực tế / backlog)**.
3. `docs/architecture/self-study-mvp-t03.md`: hợp đồng; mục cuối "Khắc phục sau Final Code Review" là phần mới của S8.
4. `project-management/decisions/self-study-review-fixes-2026-12-06.md`: AC từng gói W1–W13 và ghi chú thực hiện.
5. `AGENTS.md` §10: bullet "Khắc phục sau Final Code Review của MVP tự học".

## 2. Điều đã được làm (commit)
| Phiên | Gói | Commit |
| --- | --- | --- |
| S1 | W1 B2, W2 R1, W3 B4 | `90c98ae`, `4a9dafd`, `a193dda` |
| S2, S2.1 | W4 B5, W5 B8, W6 R5, W7 B6; `get_store` | `e29d571`, `f902f6d`, `ff43f2a`, `8575fa8`; `d505e17` |
| S3, S4 | W8 B3 backend, W9 B3 UI | `b474b7d`, `a5e59ca` |
| S5, S5.1a, S5.1b | W10 B1 (số mũ/chỉ số dưới), chữ bản cũ, chữ quanh hình | `a5d53d3`, `acc2858`, `f7e7931` |
| S6 | W11 R2 trần sao lưu | `47ffd9e` |
| S7 | W12 #87 (đua trong test) | `f4bf8a1` |
| S7.1 | #97 `refresh()`; khung chờ Bảng biến thiên | `474947b`, `1cf0401` |
| S8 | W13 tài liệu | commit tài liệu của S8 (xem `git log`) |

## 3. Kiểm tra tự động gần nhất (S7.1, HEAD `dfc8b9f`; S8 không chạy lại)
Backend `-m 'not corpus_integration'` 566 passed, 4 deselected; `make lint` 1 kept, 0 broken; `npm test` 353/353; `npm run build` đạt; E2E Playwright provider giả cổng 18080 **91 passed, 0 failed** (tải máy 17,8 → 11,3). Lệnh: mục "Lệnh xác minh mỗi phiên" của [bản bàn giao S1–S8](self-study-review-fixes-2026-12-06.md). Worktree không có `app/backend/venv`: dùng Python của checkout chính qua `LESSONAI_TEST_PYTHON`. Final Review nên chạy lại và ghi `uptime`: hai ca E2E Bảng biến thiên và hai tab nhạy với tải.

## 4. Chưa nghiệm thu thực tế (không được ghi là đạt)
- Tài liệu giáo viên thật: DOCX Toán ảnh nổi/neo, PDF có lớp chữ kèm hình, PDF thật thứ hai (ngưỡng #94), Bài giảng v2/v3 ẩn danh. AC03 #77, AC05 #72/#75, #94: `MISSING`.
- Mô hình thật: không phiên nào gọi LLM thật; token, độ trễ, tỉ lệ lỗi, chi phí là "chưa xác định".
- Cổng người thật: M1–M5, chữ ký giáo viên Toán/sư phạm, thiết bị trình chiếu/Office, người duyệt nguồn RAG.
- Bốn ca `corpus_integration` chưa chạy (cần corpus cục bộ).

## 5. Chưa xác minh (giữ nguyên, đừng ghi là đã giải thích)
1. **Bất thường S1:** `self-study-render.spec.js:140` đỏ 3/3 ở cổng 18080 ngày 2026-12-06, không tái hiện được sau đó (20/20 xanh) và không có trace; cơ chế "Bảng biến thiên > 5 s khi máy tải nặng" đã chứng minh trên ca Bàn làm việc (trace `visuals/bbt` 5021 ms) nhưng **chưa chứng minh cho lượt đỏ S1**.
2. **Lượt đỏ của ca #97:** 1/50 ở lần chạy đầu `--repeat-each=5`, tải máy ~56, không có trace; các lượt sau đều xanh.

## 6. Hạn chế và backlog chủ dự án quyết (không chặn)
- `graph/sample` chưa có khung chờ riêng (chưa duyệt); giảm 5 tiến trình `spawn` của một Bảng biến thiên; thông báo dễ hiểu cho tab thua của #87; chưa có test giao diện cho việc `refresh()` bỏ lượt đọc cũ.
- US5: UI sửa tiên quyết chưa làm; hồ sơ giữ `MISSING` — chủ dự án quyết có xếp lại "Một phần" hay không.
- R3, R4, R6, R7, thu hồi bảng khoá nguồn, con trỏ dữ kiện, địa chỉ cấu trúc thật PPTX, route kiểm lại câu hỏi phía máy chủ; EMF/WMF "byte giống hệt thì cùng ảnh" (#95).
- Các hạn chế theo gói (S3–S7) nằm ở Known Issues của PROGRESS.

## 7. Việc Final Review cần quyết
- Ký hay không ký #76 (cần các mục 4–5 hoặc ghi rõ chấp nhận rủi ro); có xếp lại US5; có duyệt khung chờ riêng cho `graph/sample`.
- Có push nhánh và đóng/chuyển trạng thái các vé (#97 và các vé P2/T10–T14) — S8 không làm.
- Phát hiện nhỏ ngoài phạm vi S8, chưa sửa: Known Issues còn hai mục cũ ghi "đã sửa" (#91, #92) có thể rút gọn sau khi chủ dự án xác nhận.
