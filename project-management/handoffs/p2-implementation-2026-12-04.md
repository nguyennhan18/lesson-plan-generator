# Bàn giao — Phiên implementation P2 (MVP tự học)

Làm việc trên `feature/self-study-mvp`, từ HEAD `3ba697f` (cộng commit tài liệu của phiên này). Chưa push, chưa merge. Spec: [#62](https://github.com/nguyennhan18/lesson-plan-generator/issues/62). Đọc trước: `AGENTS.md`, mục Current Status, Known Issues và Update Log của `PROGRESS.md`, `docs/architecture/self-study-mvp-t03.md`, báo cáo smoke test trong `PROGRESS.md` (2026-12-03) và [handoff Offline Replay](offline-replay-focused-fix-2026-12-04.md).

## Quyết định chủ dự án ngày 2026-12-04 (đã duyệt)

1. **Claim gán sai loại:** giữ nguyên hành vi #68; không đổi Cổng toán, validator hay spec. Cải thiện prompt thuộc đợt Real LLM Evaluation cuối MVP (ghi ở #76).
2. **Backoff 429:** bổ sung vào P2 theo thiết kế tối thiểu (`Retry-After` và backoff có giới hạn), giữ nguyên số Retry, fallback, lease và ngân sách, không circuit breaker → [#88](https://github.com/nguyennhan18/lesson-plan-generator/issues/88).
3. **Đóng tab:** cảnh báo rời trang khi còn thao tác chưa lưu; chỉ xác nhận đã lưu sau khi IndexedDB commit; ghi rõ giới hạn khi tab đóng đột ngột; không thêm `localStorage` → [#85](https://github.com/nguyennhan18/lesson-plan-generator/issues/85).
4. **`source_facts`:** chỉ truyền dữ kiện đã đối chiếu, giữ provenance và kiểm tra tính hợp lệ; phối hợp #77, #79, #82; không đổi API contract nếu không cần → [#86](https://github.com/nguyennhan18/lesson-plan-generator/issues/86).
5. **Hai tab thật:** Playwright trong P2 → [#87](https://github.com/nguyennhan18/lesson-plan-generator/issues/87).
6. **Renderer:** giữ nguyên phạm vi của [#80](https://github.com/nguyennhan18/lesson-plan-generator/issues/80).

## Thứ tự gợi ý (theo phụ thuộc GitHub, chỉ tính blocker còn mở)

Sẵn sàng ngay, không blocker mở: **#88**, **#85**, **#87**, **#79**, **#80**, **#81**, **#75**.
Chờ sau: #74 và #83 sau #81; #72 sau #77; #82 sau #72; #84 sau #72 và #83; **#86 sau #72, #77, #79**; #76 sau toàn bộ P2.
**Chặn thật:** #77 mang nhãn `needs-info` (cần mẫu tài liệu thật). Chuỗi #77 → #72 → #82 → #86 và #84 không bắt đầu được nếu chưa có mẫu; việc cần chủ dự án.

Mỗi ticket: một phiên, tối đa 15 tệp, test đỏ trước sửa và xanh sau sửa, commit riêng, cập nhật PROGRESS, không đóng khi AC bắt buộc chưa đạt. Seam kiểm thử phải được chủ dự án chốt trước khi viết test (skill TDD).

## Tóm tắt thiết kế từng ticket mới

- **#88.** Thuộc tính nội bộ `retry_after` trên `ExecutorError` (không vào envelope hay `api_contract.json`); đọc từ header, thông báo Groq ("try again in 24.36s") và `retryDelay` của Gemini; chờ `min(retry_after, CAP)` chỉ trước lượt retry cùng route, CAP nhỏ hơn `LEASE_TTL` (60 s, có heartbeat); dừng khi hủy, tạm dừng hoặc mất lease; sleep và đồng hồ được tiêm vào test. Các test hiện có của engine giữ nguyên. **Câu hỏi mở:** giá trị CAP và mặc định khi không có `Retry-After`; 503 và timeout không đổi hành vi.
- **#85.** `historyWriter` đã chỉ đánh dấu đã lưu sau `tx.oncomplete` (khóa bằng test, không đổi). Thêm `beforeunload` cho Learn theo mẫu của `SelfStudyOutline`, chỉ khi `pending > 0`, đang lưu hoặc lỗi còn `pending`; ghi giới hạn vào tài liệu.
- **#86.** Trường vẫn `list[dict]`; máy chủ kiểm lại từng dữ kiện với nguồn đã lưu của đúng owner; dữ kiện là dữ liệu, không phải chỉ dẫn (test chống chèn câu lệnh); dữ kiện không làm câu thành `verified`. #86 và #82 dùng chung hình dạng dữ kiện: ai vào trước ghi vào T03.
- **#87.** Hai trang Playwright cùng áp dụng một kết quả; đúng một lần chèn; không `sleep` cố định.

## Giữ nguyên

Cổng toán, validator, schema Pydantic, spec và ADR không đổi. Mọi approval gate khác giữ nguyên: thêm dependency, đổi `api_contract.json`, đổi `schema_version`, đổi workflow, giới hạn upload hoặc worker, khóa giáo viên. Không sửa Provider Expansion. Không gọi LLM thật (trừ đợt Real LLM Evaluation cuối MVP, tối đa 10 lượt mỗi model, free tier) và không xây Record & Replay Framework. Không mở lại P1 nếu không có bằng chứng AC chưa đạt.

## Chưa kiểm chứng và còn mở

Đường Gemini và task engine với LLM thật; mức dùng Groq của `gpt-oss-120b`; hình `oxyz`/`solid` thật. M1–M5 và cổng nghiệm thu giáo viên vẫn MISSING; không đánh PASS.
