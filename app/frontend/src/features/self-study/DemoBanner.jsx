import React from 'react';
import { DEMO_REPLAY } from '../../shared/demo.js';

/** Says, on every self-study screen of a demo build, where the AI content comes from. Renders nothing otherwise. */
export default function DemoBanner() {
  if (!DEMO_REPLAY) return null;
  return (
    <aside className="ss-demo" aria-label="Chế độ demo">
      <p><strong>Chế độ demo: không gọi AI thật.</strong> Khi bạn nhờ AI soạn «Bài học mẫu (demo)», hệ thống phát lại câu trả lời thật của AI đã ghi từ trước và vẫn kiểm tra như thường, nên không cần khóa API và không tốn hạn mức.</p>
      <p>Với nội dung khác, và hai Mục cuối của bài mẫu, phần AI sẽ dừng vì không có câu trả lời ghi sẵn; demo không tự bịa. Tự soạn, xếp Khóa học và học vẫn dùng bình thường.</p>
    </aside>
  );
}
