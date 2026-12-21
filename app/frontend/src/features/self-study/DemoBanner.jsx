import React from 'react';
import { DEMO_REPLAY } from '../../shared/demo.js';

/** Says, on every self-study screen of a demo build, where the AI content comes from. Renders nothing otherwise. */
export default function DemoBanner() {
  if (!DEMO_REPLAY) return null;
  return (
    <aside className="ss-demo" aria-label="Chế độ demo">
      <p><strong>Chế độ demo: phát lại phản hồi LLM thật, không gọi model.</strong> Dàn ý và Cảnh là câu trả lời thật của Groq <code>gpt-oss-120b</code> và <code>gpt-oss-20b</code> ghi ngày 03/12/2026, chạy lại qua đúng bộ kiểm cấu trúc và Cổng toán của hệ thống. Lượt gọi được ghi là <code>replay</code>.</p>
      <p>Bản ghi chỉ trả lời yêu cầu mẫu và các Mục đã được ghi. Mục 3 là câu trả lời sai cấu trúc và bị từ chối. Mục 4, 5 không có bản ghi. Yêu cầu khác dừng với mã <code>replay_not_recorded</code>; demo không tự bịa nội dung.</p>
    </aside>
  );
}
