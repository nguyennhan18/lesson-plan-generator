import React from 'react';

/**
 * Hoạ tiết nền của banner: lưới ô li, ký hiệu và hình Toán học ở độ mờ thấp.
 * Thuần trang trí, nằm dưới nội dung và không nhận chuột.
 */
export function HeroPattern() {
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox="0 0 1200 300"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <pattern id="studio-hero-grid" width="38" height="38" patternUnits="userSpaceOnUse">
          <path d="M38 0H0V38" fill="none" stroke="white" strokeWidth="1" opacity="0.045" />
        </pattern>
      </defs>
      <rect width="1200" height="300" fill="url(#studio-hero-grid)" />

      {/* Hình khối nét mảnh */}
      <g fill="none" stroke="white" strokeWidth="1.6" opacity="0.1" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="548" cy="86" r="34" />
        <path d="M250 268l30-46 30 46z" />
        <path d="M60 232q34-70 68 0t68 0" />
        <path d="M646 268h86M688 232v72" />
        <path d="M402 44l24 14v28l-24 14-24-14V58z" />
        <path d="M1046 248l26-16 38 10-26 16z" />
        <path d="M1110 242v30l-26 16v-30" />
        <path d="M884 36q30 52 60 0" />
      </g>

      {/* Ký hiệu và con số */}
      <g fill="white" opacity="0.085" fontFamily="var(--font-content)">
        <text x="96" y="86" fontSize="58">∫</text>
        <text x="186" y="74" fontSize="40">Σ</text>
        <text x="330" y="112" fontSize="34">π</text>
        <text x="470" y="276" fontSize="38">√2</text>
        <text x="596" y="196" fontSize="34">∞</text>
        <text x="770" y="66" fontSize="36">Δ</text>
        <text x="836" y="276" fontSize="32">θ</text>
        <text x="938" y="92" fontSize="30">ƒ(x)</text>
        <text x="1118" y="152" fontSize="34">≈</text>
        <text x="156" y="166" fontSize="26">a² + b²</text>
        <text x="706" y="128" fontSize="26">lim</text>
        <text x="1026" y="196" fontSize="26">90°</text>
      </g>
    </svg>
  );
}
