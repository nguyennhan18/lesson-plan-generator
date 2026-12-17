# Bàn giao Focused Fix sau FF2: đo hiệu năng kiểm lại bằng chứng (#99), thiết kế #98 (2026-12-18)

Nhánh `feature/self-study-mvp`, chưa push. HEAD trước phiên là `93267f1` (FF2 xong). Phiên này **chưa đổi mã sản phẩm hay test**; kết quả gồm nhãn trên GitHub, bản đo #99 và thiết kế #98 chờ duyệt.

## 1. Phạm vi và trạng thái
| Việc | Trạng thái |
| --- | --- |
| [#98](https://github.com/nguyennhan18/lesson-plan-generator/issues/98) phân loại | Xong: `bug` + `ready-for-agent` (bỏ `enhancement`, `needs-triage`) |
| [#98](https://github.com/nguyennhan18/lesson-plan-generator/issues/98) triển khai | **Chưa làm.** Thiết kế, AC, seam kiểm thử và danh sách tệp đã trình, chờ chủ dự án duyệt |
| [#99](https://github.com/nguyennhan18/lesson-plan-generator/issues/99) | **Chỉ đo (Performance Probe).** Không tối ưu, chờ kết quả đo và phương án được duyệt |

Không đụng Cổng toán, không gọi LLM thật, không dependency, không subagent/worktree, không push/merge. M1–M5, AC03 #77, AC05 #72/#75, ngưỡng #94 vẫn MISSING; #76 chưa ký.

## 2. #99: kết quả đo
Bằng chứng thô (git-ignored, `.gitignore` dòng `reports/*`): `reports/self-study-99-probe-2026-12-18/` (`probe99_build.py`, `probe99_run.py`, `probe99_cause.py`, `probe99_browser.jsonl`, `probe99_load.txt`, `zz-probe99.spec.js`).

**Cách đo.** Bộ N câu trắc nghiệm có bằng chứng máy, hàm `n*x^3+x`, đáp án `3n*x^2+1`. Hai dạng: `f3` = đáp án + 3 phương án nhiễu là công thức (4 lượt Cổng toán mỗi câu), `f0` = đáp án + 3 phương án nhiễu bằng lời (1 lượt mỗi câu). Đo trên trình duyệt thật (Playwright) với `uvicorn` thật, từ lúc bấm "Học" đến lúc "Nộp câu trả lời" bật. **Lạnh** = lần mở Học đầu tiên sau khi khởi động máy chủ; **ấm** = mở lại ngay sau đó. Hai lượt lặp mỗi ô. Tải máy khi đo: load average 10–15 (`probe99_load.txt`), nên số tuyệt đối thiên cao.

| Số câu | `f3` lạnh (s) | `f3` ấm (ms) | `f0` lạnh (s) | `f0` ấm (ms) | Lượt Cổng toán lạnh (`f3` / `f0`) |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.93 / 1.99 | 21–127 | 0.89 / 0.87 | 38–75 | 4 / 1 |
| 5 | 6.93 / 8.00 | 21–127 | 1.88 / 1.88 | 38–75 | 20 / 5 |
| 10 | 14.53 / 14.53 | 21–127 | 4.38 / 3.90 | 38–75 | 40 / 10 |

Lượt Cổng toán khi ấm: 0 (mọi kết luận chắc chắn nằm trong `_PROVEN`).

**Nguyên nhân (đo bằng `probe99_cause.py`).** Mỗi lượt `verify_claim` khởi động một tiến trình `spawn` Python mới: khởi động ≈ 0.025 s cộng `import sympy` ≈ 0.25–0.35 s, một lượt ≈ 0.28–0.35 s khi chạy riêng và ≈ 0.36 s dưới `uvicorn` tải 10–15. `JobRunner` có `concurrency=2`, nên bốn lượt song song mất 0.63–0.97 s (gần 2 lần nhanh hơn tuần tự). Nhưng Học kiểm từng câu **tuần tự** và mỗi câu kiểm từng phương án nhiễu công thức một lượt riêng, nên thời gian ≈ (số câu × số lượt mỗi câu × ~0.36 s). Bộ nhớ đệm `_PROVEN` nằm trong tiến trình, xóa ở 256 mục, nên lạnh sau mỗi lần khởi động máy chủ; ấm chỉ tốn 20–125 ms vì không còn tiến trình `spawn`.

**Hạn chế của số đo (phải nêu khi trích).**
- Đo qua `TestClient` trong script (HTTP-level) bị thổi phồng: tiến trình `spawn` nạp lại `__main__` của script (kéo theo import nặng), nên ≈ 0.6 s mỗi lượt và `f3` N=10 ≈ 24 s (40 lượt). Số `uvicorn`/trình duyệt ở bảng trên mới đại diện.
- Số liệu FF1.2 từng ghi (~7 s mỗi câu lạnh, 1.7 s mỗi lượt) **không tái hiện** được; giả thuyết (chưa chứng minh) là cũng bị thổi phồng bởi cùng cơ chế nạp lại `__main__`. Không dùng các số đó làm căn cứ.
- Chỉ 2 lượt lặp mỗi ô, máy đang tải cao; đây là bậc độ lớn, không phải số đo đã hiệu chuẩn.

**Chưa làm, theo đúng yêu cầu.** Không tối ưu. Các hướng có thể đề xuất sau khi chủ dự án duyệt (không phải quyết định): gộp nhiều claim vào một tiến trình `spawn`, kiểm song song trong giới hạn `capacity`, tải nóng `sympy` một lần, lưu đệm bền qua lần khởi động. Mỗi hướng đụng `jobs.py`/Cổng toán hoặc hợp đồng T03 nên cần phê duyệt riêng.

## 3. #98: thiết kế đã trình (chờ duyệt)
Nội dung đầy đủ (thiết kế, AC, seam, danh sách tệp) nằm trong phản hồi của phiên; tóm tắt: Bàn làm việc phải hỏi máy chủ (`verifyAssessment` + `acceptedEvidence`, cùng khuôn `confirmedKey`/`checks` của xác nhận Cảnh) trước khi hiện nhãn "đã kiểm bằng máy"/"Cổng toán kiểm chứng"; chỉ trạng thái `valid` mới hiện nhãn; không bản sao quy tắc ở frontend, không ghi IndexedDB, không đổi `api_contract.json`, route hay `schema_version`.

## 4. Việc kế tiếp
1. Chủ dự án duyệt hoặc chỉnh thiết kế #98 (đặc biệt: kiểm tự động toàn bộ hay chỉ khi mở/hiện câu, vì #99 cho thấy ≈ 2 s mỗi câu lạnh).
2. Triển khai #98 bằng TDD (đỏ → xanh, lát dọc, đột biến), cập nhật `e2e/self-study-learn.spec.js` và tài liệu.
3. Quyết định riêng về tối ưu #99 sau khi xem bảng đo.
