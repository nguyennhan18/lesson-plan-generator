import React, { useState } from 'react';
import OutlineRequest from './OutlineRequest.jsx';
import { HeroBanner } from '../../shared/components/studio/HeroBanner.jsx';
import { FormulaMarquee } from '../../shared/components/studio/FormulaMarquee.jsx';

// Prompt suggestions only: they fill the box, they never become lesson content.
const SUGGESTIONS = [
  {
    label: 'Khảo sát hàm số',
    chapter: 'Chương I',
    art: 'curve',
    text: 'Soạn bài 45 phút về khảo sát và vẽ đồ thị hàm số bậc ba cho lớp 12, có hoạt động khởi động và 2 ví dụ có lời giải.',
  },
  {
    label: 'Nguyên hàm – Tích phân',
    chapter: 'Chương IV',
    art: 'area',
    text: 'Soạn bài về tích phân và ứng dụng tính diện tích hình phẳng, có bảng công thức và bài luyện tập phân hóa.',
  },
  {
    label: 'Hình học Oxyz',
    chapter: 'Chương V',
    art: 'axes',
    text: 'Soạn bài về phương trình mặt phẳng trong không gian Oxyz, có hình minh họa và ví dụ tìm giao tuyến.',
  },
  {
    label: 'Xác suất có điều kiện',
    chapter: 'Chương VI',
    art: 'tree',
    text: 'Soạn bài về xác suất có điều kiện và công thức Bayes cho lớp 12, dùng ví dụ về xét nghiệm y tế.',
  },
];

function SuggestionArt({ kind }) {
  return (
    <svg viewBox="0 0 240 110" className="h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {kind === 'curve' && (
        <>
          <line x1="20" y1="90" x2="220" y2="90" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
          <path d="M30 86 C80 10, 110 100, 150 40 S200 18, 212 26" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="106" cy="66" r="4" fill="currentColor" />
          <circle cx="150" cy="40" r="4" fill="currentColor" />
        </>
      )}
      {kind === 'area' && (
        <>
          <line x1="20" y1="90" x2="220" y2="90" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
          <path d="M60 90 C90 20, 150 20, 180 90 Z" fill="currentColor" opacity="0.18" />
          <path d="M60 90 C90 20, 150 20, 180 90" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M60 90V78M90 90V46M120 90V33M150 90V46M180 90V78" stroke="currentColor" strokeWidth="1.2" opacity="0.5" />
        </>
      )}
      {kind === 'axes' && (
        <>
          <path d="M120 95V20M120 95L40 75M120 95L210 62" fill="none" stroke="currentColor" strokeWidth="1.8" opacity="0.6" />
          <path d="M96 56L150 44L186 62L132 76Z" fill="currentColor" opacity="0.18" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="132" cy="48" r="4" fill="currentColor" />
        </>
      )}
      {kind === 'tree' && (
        <>
          <circle cx="48" cy="55" r="7" fill="currentColor" />
          <path d="M55 52L104 32M55 58L104 80" stroke="currentColor" strokeWidth="2" />
          <circle cx="112" cy="30" r="7" fill="currentColor" opacity="0.75" />
          <circle cx="112" cy="82" r="7" fill="currentColor" opacity="0.75" />
          <path d="M119 26L170 16M119 36L170 48M119 78L170 66M119 88L170 98" stroke="currentColor" strokeWidth="1.6" opacity="0.6" />
          <circle cx="178" cy="14" r="5" fill="currentColor" opacity="0.45" />
          <circle cx="178" cy="50" r="5" fill="currentColor" opacity="0.45" />
          <circle cx="178" cy="64" r="5" fill="currentColor" opacity="0.45" />
          <circle cx="178" cy="100" r="5" fill="currentColor" opacity="0.45" />
        </>
      )}
    </svg>
  );
}

// `generating` locks the cards while a Dàn ý is being built, so a click cannot swap the
// request out from under the one already sent.
export default function WorkbenchHome({ actions, onCreated, onBusyChange, disabled, generating = false, defaultLevel }) {
  const [suggestion, setSuggestion] = useState(null);

  return (
    <div className="wb-home">
      <HeroBanner />

      <div className="wb-home-ask">
        <h2 className="wb-home-title">Hôm nay bạn muốn giảng bài gì?</h2>
        <p className="wb-home-sub">
          Mô tả chủ đề và yêu cầu của lớp. LessonAI nhận diện bài trong SGK Toán 12 rồi dựng Dàn ý.
        </p>
        <OutlineRequest
          actions={actions}
          onCreated={onCreated}
          onBusyChange={onBusyChange}
          disabled={disabled}
          defaultLevel={defaultLevel}
          suggestion={suggestion}
        />
      </div>

      <FormulaMarquee />

      <section aria-labelledby="wb-home-examples" className="wb-home-examples">
        <h2 id="wb-home-examples" className="wb-home-examples-title">Hoặc thử một gợi ý</h2>
        <ul className="wb-home-grid">
          {SUGGESTIONS.map(item => (
            <li key={item.label}>
              <button type="button" className="wb-home-card" disabled={disabled || generating} onClick={() => setSuggestion(previous => ({ text: item.text, nonce: (previous?.nonce ?? 0) + 1 }))}>
                <span className="wb-home-card-art"><SuggestionArt kind={item.art} /></span>
                <span className="wb-home-card-body">
                  <span className="wb-home-card-head">
                    <span className="wb-home-card-label">{item.label}</span>
                    <span className="wb-home-card-chip">{item.chapter}</span>
                  </span>
                  <span className="wb-home-card-text">{item.text}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
