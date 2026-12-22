# Bàn giao Focused Fix sau FF2: đo hiệu năng kiểm lại bằng chứng (#99), thiết kế #98 (2026-12-18)

Nhánh `feature/self-study-mvp`, chưa push. HEAD trước phiên là `93267f1` (FF2 xong). Phiên này gồm: nhãn #98 trên GitHub, bản đo #99 (commit `ce76a8d`), và triển khai #98 sau khi chủ dự án duyệt thiết kế (commit mã và commit tài liệu kế tiếp).

## 1. Phạm vi và trạng thái
| Việc | Trạng thái |
| --- | --- |
| [#98](https://github.com/nguyennhan18/lesson-plan-generator/issues/98) phân loại | Xong: `bug` + `ready-for-agent` (bỏ `enhancement`, `needs-triage`) |
| [#98](https://github.com/nguyennhan18/lesson-plan-generator/issues/98) triển khai | **Xong, chưa push, chưa đóng vé.** Phương án A đã duyệt |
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

## 3. #98: đã triển khai
**Hợp đồng** (chi tiết ở T03, mục "Nhãn máy ở Bàn làm việc (#98)"): nhãn máy ở Bàn làm việc chỉ hiện khi máy chủ trả `valid` cho bằng chứng máy của câu, hỏi cho Cảnh giáo viên đã mở (bấm hoặc focus), từng câu một, chỉ gửi bằng chứng máy. Máy chủ vẫn là nơi duy nhất quyết; frontend không có bản sao quy tắc; không ghi IndexedDB; xác nhận giáo viên giữ nguyên.

| AC | Phủ bởi |
| --- | --- |
| AC1 `valid` thì hiện nhãn, đồng nhất với Learn | test `machineVerdict` vs `acceptedEvidence` mọi tổ hợp; E2E `sửa câu thu hồi…` và ca #98 thứ nhất |
| AC2 `unknown`/`revoked` không nhãn, nêu lý do máy chủ | test `basisOf`/`legendOf`; E2E ca #98 thứ hai (Backup quy tắc cũ), kèm Learn cùng kết luận |
| AC3 đang kiểm / không gọi được máy chủ không nhãn | test checker; E2E ca #98 thứ nhất (chặn rồi hủy yêu cầu) |
| AC4 sửa nội dung hoặc thay bằng chứng thì kiểm lại, kết quả muộn không áp nhầm | 4 test kết quả đến muộn (sửa câu, thay bằng chứng, đổi Cảnh, xóa Cảnh) và test bỏ màn hình; khóa theo toàn bộ nội dung |
| AC5 không quy tắc ở frontend, không đổi lưu trữ hay hợp đồng | E2E so sánh kho `lessons` trước/sau; không đổi `api_contract.json` |
| AC6 câu không có bằng chứng máy không gọi máy chủ | test checker (câu chỉ có xác nhận giáo viên) |

**Điều chỉnh cần chủ dự án xác nhận.** Workspace hiện mọi Cảnh cùng lúc, không có trạng thái "đang mở". Tôi định nghĩa Cảnh mở = vừa bấm hoặc focus vào. Hệ quả: khi mới mở Bài học, câu có bằng chứng máy ghi "có bằng chứng máy đã lưu, chưa kiểm lại với máy chủ" và nhãn câu là "đáp án chưa xác minh" cho tới khi giáo viên chạm vào Cảnh (trạng thái thứ năm ngoài bốn trạng thái đã duyệt). Nếu muốn nhãn tự hiện, cần quyết định riêng (kiểm khi cuộn tới, hoặc kiểm hết: chi phí theo bảng #99).

**Tệp (9).** `machineEvidence.js` (mới), `SelfStudyScenes.jsx`, `tests/self-study-machine-evidence.test.js` (mới), `e2e/self-study-learn.spec.js`, T03, hồ sơ nghiệm thu, `AGENTS.md` §10, `PROGRESS.md`, tệp này. `SelfStudyLearn.jsx` không đổi (đã dùng `acceptedEvidence`).

**Kiểm thử.** Xem Update Log ở `PROGRESS.md`: unit 388/388, build đạt, backend 853 passed (không đổi mã), E2E 95/95 khi chạy riêng. Đột biến thủ công 15, hai sống sót ở lượt đầu đã bổ sung test. Lượt E2E chạy chung với pytest có 3 ca đỏ ở tệp khác, đạt khi chạy riêng; nguyên nhân chưa xác minh.

## 4. Việc kế tiếp
1. Chủ dự án xác nhận định nghĩa "Cảnh đang mở" và trạng thái "chưa kiểm lại"; đóng #98 nếu chấp nhận (tôi chưa đóng vé).
2. Quyết định riêng về tối ưu #99 (gộp nhiều claim vào một tiến trình, kiểm song song, tải nóng `sympy`, đệm bền), mỗi hướng đụng `jobs.py`/Cổng toán hoặc hợp đồng T03 nên cần duyệt.
