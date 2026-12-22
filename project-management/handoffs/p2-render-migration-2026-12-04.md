# Quyết định sau bảy ticket P2 — 2026-12-04

Snapshot đầu phiên: `fa08387`, nhánh `feature/self-study-mvp`, working tree sạch.
Chủ dự án chấp nhận báo cáo #88, #85, #87, #79, #81, #83, #74.
Đây không phải ký nhận M1–M5 hay nghiệm thu dữ liệu giáo viên thật.

## #80: chia backend và frontend

- [#89 — backend](https://github.com/nguyennhan18/lesson-plan-generator/issues/89):
  quyền `self_study_render`, API có owner, fingerprint và kiểm trạng thái chặn; tái dùng renderer.
- [#90 — frontend](https://github.com/nguyennhan18/lesson-plan-generator/issues/90):
  Learn hiển thị hình thật, thứ tự học, mở lại bước và xử lý lỗi/phản hồi cũ; phụ thuộc #89.
- #80 giữ mở đến khi cả hai lát và AC tích hợp đạt. API contract được phép đổi trong phạm vi này.
- Seam (1) đã được chủ dự án chốt: API self-study render và hồi quy API Bàn làm việc.
- Seam (2) ở lát frontend: ưu tiên Recorded Fixtures trong
  `app/backend/tests/fixtures/self_study_real_llm_2026-12-03.json`; backend, renderer và Learn chạy thật.
  Chỉ dùng dữ liệu giả xác định cho ca lỗi hoặc loại hình chưa có fixture thật.
  Offline không chứng minh chất lượng sinh nội dung của LLM. Real LLM Evaluation thuộc #76.
- Token render chỉ cho phép dựng đúng nội dung gắn owner, không phải xác nhận dữ kiện của Bàn làm việc,
  bằng chứng kiểm chứng máy hoặc chữ ký chuyên môn Ed25519. Giữ các cổng tương ứng.

## #75: schema cụ thể để chủ dự án duyệt — CHƯA TRIỂN KHAI

Đề xuất thêm duy nhất block `user_image` vào nội dung lưu cục bộ/JSON backup tự học.
Chỉ bộ chuyển đổi Bài giảng v2/v3 tạo block mới; không thêm vào `ScenesDraft`, prompt hoặc công cụ của AI.
Không có upload/URL ảnh mới, không biến ảnh thành `source_figure` đã đối chiếu.

```typescript
type UserImageBlock = {
  kind: "user_image";
  image: {
    mime_type: "image/png" | "image/jpeg" | "image/webp";
    data_base64: string; // base64 chuẩn, chỉ byte ảnh, không có tiền tố data:
    sha256: string;      // 64 ký tự hex thường, băm byte đã giải mã
    width: number;       // số nguyên, lấy từ ảnh giải mã thành công
    height: number;
    alt: string;         // giữ alt gốc; rỗng thì UI có nhãn trung tính
  };
  legacy_origin: {
    schema_version: 2 | 3;
    project_id: string;
    slide_id: string;
    element_id: string | null; // v2 không có ID phần tử thì null
    source_path: string;       // JSON Pointer đến ảnh gốc, không phải đường dẫn máy
  };
};
```

Giới hạn đề xuất: tối đa **2 MiB byte giải mã/ảnh**, **8 MiB byte ảnh/Bài học**
(tính mọi lần xuất hiện ở mọi phiên bản, không dựa vào dedup), mỗi chiều **1–4096 px**,
tổng **16 triệu pixel/ảnh**, alt tối đa **1000 ký tự**. Kiểm độ dài base64 trước giải mã,
đọc header để chặn kích thước quá lớn trước decode đầy đủ; MIME, magic bytes, kích thước
và khả năng decode phải khớp. Chỉ raster tĩnh; từ chối SVG, GIF, APNG/WEBP động, URL mạng,
`file:`, `blob:`, dữ liệu hỏng hoặc sai hash. Không tải tài nguyên ngoài để “cứu” ảnh.
Không thay các giới hạn upload/ingress/worker hiện có.

### Di trú và tương thích

1. v3 đọc `element.type=image`, `src` là data URL hợp lệ, giữ byte và alt, vị trí block theo phần tử gốc.
   Không đổi thứ tự slide hoặc nội dung sửa tay.
2. v2 cần adapter trong đường chuyển sang tự học để giữ ảnh và thứ tự gốc trước khi qua v3:
   converter v2→v3 hiện tại sắp xếp theo Hoạt động và không bảo toàn raster.
   Không thay hành vi converter của Bàn làm việc. Chốt mapping trường ảnh v2 bằng fixture v2 thực tế;
   trường không nhận diện được phải có dòng báo cáo, không đoán.
3. Ảnh không hợp lệ/vượt giới hạn: giữ bản gốc nguyên byte, không có pixel thay thế;
   ghi slide/phần tử/lý do trong báo cáo và đánh dấu Cảnh Cần xem lại. Người dùng có thể lấy ảnh từ bản gốc.
4. Bài học chuyển đổi vẫn `origin=legacy`, `status=needs_review`, không mang token cũ sang.
   `sceneFingerprint` bao phủ toàn block ảnh (byte/base64, hash, alt, provenance);
   thay bất kỳ trường nào làm mất hiệu lực xác nhận Cảnh cũ.
   Nhãn hiển thị: “Ảnh từ Bài giảng cũ — chưa đối chiếu nguồn”.
5. Giữ IndexedDB `lessonai-self-study` version 2 và envelope backup `schema_version: 1`;
   đây là mở rộng union block, không phải thêm store/migration DB. Không đổi `lessonai-projects`.
   Reader mới vẫn nhận backup cũ; backup có user_image chỉ được đảm bảo hiển thị trên reader mới.
   Không hứa tương thích hiển thị với bản ứng dụng cũ; bản cũ chưa hiểu loại block này.
6. Import backup phải kiểm lại mọi ảnh/hash/giới hạn trước bất kỳ ghi nào; Learn chỉ hiển thị ảnh đã qua validator.
   Quota hoặc xung đột nhiều tab không được ghi dở bản chuyển đổi hay sửa bản gốc.
   Không nới schema đầu ra AI để nhập được ảnh.

### Seam/AC để chốt trước triển khai #75

- Converter + save/load/export/import: v2/v3 có raster, nội dung sửa tay, token cũ,
  dữ liệu hỏng/quá lớn; giữ byte ảnh/thứ tự, source nguyên vẹn, bỏ bằng chứng không đúng phạm vi.
- Learn trong trình duyệt: ảnh thật hiện đúng, nhãn chưa đối chiếu, dữ liệu hỏng không render;
  quota và nhiều tab không làm mất bản gốc.
- AC05 vẫn **MISSING** cho đến khi có bản sao Bài giảng giáo viên thật đã ẩn danh và evidence nghiệm thu.
- Cần chủ dự án duyệt khuôn block, giới hạn và tương thích trên trước khi viết mã #75.

## Triage riêng, không sửa trong #89/#90

- Playwright chập chờn: chủ dự án yêu cầu ghi nhận sau đợt bảy P2; phiên này chưa có trace/log/tên ca
  đủ để kết luận nguyên nhân. Lát triage phải lưu lệnh, commit, trình duyệt, số lượt lỗi và trace,
  phân biệt lỗi sản phẩm với timing; không thêm retry/skip để làm xanh.
- Tab thua khi áp dụng kết quả AI còn giữ UI cũ, còn nút Áp dụng và thông báo “Kết quả AI vẫn còn
  trên máy chủ” đến khi tải lại. Bằng chứng lịch sử: #87, `57af464`,
  `e2e/self-study-scenes.spec.js`; test tranh ghi không có nghĩa UI đã đồng bộ.
  Triage đồng bộ thông báo riêng, không thay CAS/biên nhận trong lát renderer.
- #77 giữ **MISSING**: chưa được cung cấp đủ DOCX Toán có ảnh nổi/phức tạp và vị trí mơ hồ,
  PDF có lớp chữ chứa hình cùng quyền dùng, trang/vùng và kỳ vọng đối chiếu.
  Không tạo mẫu giả thay tài liệu thật, không đóng #77 hoặc chuỗi phụ thuộc.
