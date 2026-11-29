import React from 'react';
import { cn } from './cn.js';

/**
 * Thầy mèo dạy Toán: đứng sát mép bảng, tay cầm phấn viết, tay kia cầm thước.
 * Nội dung trên bảng hiện dần như đang được viết: trục toạ độ, parabol, công
 * thức, hình lập phương.
 */
export function TeacherBoard({ className }) {
  return (
    <svg
      viewBox="0 0 520 300"
      className={cn('h-auto w-full', className)}
      role="img"
      aria-label="Thầy giáo mèo đang viết công thức và hình học lên bảng"
    >
      {/* Bảng */}
      <rect x="148" y="14" width="366" height="216" rx="12" fill="oklch(1 0 0 / 0.07)" stroke="oklch(1 0 0 / 0.25)" strokeWidth="3" />
      <rect x="160" y="26" width="342" height="192" rx="6" fill="oklch(0.24 0.06 268)" />
      <rect x="152" y="232" width="358" height="9" rx="4.5" fill="oklch(1 0 0 / 0.22)" />
      <rect x="438" y="226" width="32" height="7" rx="3.5" fill="#fff6df" />

      {/* Nội dung trên bảng, nét phấn */}
      <g stroke="#fff6df" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {/* Trục toạ độ + parabol */}
        <g opacity="0.9">
          <path d="M190 172h110M232 60v118" strokeWidth="2" opacity="0.55" />
          <path
            d="M196 76 Q232 212 288 80"
            strokeWidth="3.5"
            stroke="oklch(0.86 0.15 88)"
            pathLength={1}
            className="studio-chalk-draw"
          />
          <circle cx="232" cy="156" r="4.5" fill="oklch(0.86 0.15 88)" stroke="none" className="studio-chalk-fade" style={{ animationDelay: '2.1s' }} />
        </g>

        {/* Công thức */}
        <g className="studio-chalk-fade" style={{ animationDelay: '2.6s' }} stroke="none" fill="#fff6df">
          <text x="322" y="70" fontFamily="var(--font-content)" fontSize="21">y = ax² + bx + c</text>
        </g>
        <path d="M322 80h154" strokeWidth="2" opacity="0.45" pathLength={1} className="studio-chalk-draw" style={{ animationDelay: '3s' }} />
        <g className="studio-chalk-fade" style={{ animationDelay: '3.4s' }} stroke="none" fill="oklch(0.86 0.15 88)">
          <text x="322" y="108" fontFamily="var(--font-content)" fontSize="19">y′ = 2ax + b</text>
        </g>

        {/* Hình lập phương */}
        <g strokeWidth="2.6" className="studio-chalk-fade" style={{ animationDelay: '4s' }}>
          <path d="M348 152l28-17 44 12-28 17z" />
          <path d="M392 164l28-17v38l-28 17z" />
          <path d="M348 152l44 12v38l-44-12z" />
          <path d="M376 135v38l44 12M376 173l-28 17" strokeWidth="1.6" opacity="0.5" strokeDasharray="4 5" />
        </g>
      </g>

      {/* Thầy mèo, đứng chồng lên mép trái của bảng */}
      <g transform="translate(-4 118) scale(0.62)">
        <ellipse cx="160" cy="232" rx="104" ry="9" fill="oklch(0.18 0.08 268 / 0.28)" />

        {/* Đuôi */}
        <path d="M214 196c30 26 58 8 55-15-1-9-9-14-17-10" fill="none" stroke="#dfe8ff" strokeWidth="22" strokeLinecap="round" className="studio-teacher-tail" />
        <path d="M214 196c30 26 58 8 55-15-1-9-9-14-17-10" fill="none" stroke="#fff6df" strokeWidth="15" strokeLinecap="round" className="studio-teacher-tail" />

        <path d="M129 194l-9 27M187 194l9 27" stroke="#fff6df" strokeWidth="17" strokeLinecap="round" />
        <ellipse cx="116" cy="224" rx="24" ry="10" fill="#203775" />
        <ellipse cx="201" cy="224" rx="24" ry="10" fill="#203775" />

        {/* Áo */}
        <path d="M105 156q55-27 110 0l5 42q-58 30-120 0z" fill="#dfe8ff" stroke="white" strokeWidth="4" />
        <path d="M130 160l29 31 29-31" fill="none" stroke="#4260b0" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M150 158l9 9 9-9-9-7z" fill="#ffd76a" />
        <circle cx="159" cy="183" r="4" fill="#4260b0" />

        {/* Tay trái cầm thước, thu sát người */}
        <path d="M109 172q-16 14-18 34" fill="none" stroke="#fff6df" strokeWidth="17" strokeLinecap="round" />
        <circle cx="90" cy="210" r="11" fill="#fff6df" stroke="#dfe8ff" strokeWidth="3" />
        <g transform="rotate(74 90 210)">
          <rect x="54" y="201" width="74" height="17" rx="4" fill="#ffd76a" stroke="white" strokeWidth="3" />
          <path d="M66 203v7M80 203v10M94 203v7M108 203v10" stroke="#3654ad" strokeWidth="2" strokeLinecap="round" />
        </g>

        {/* Tay phải giơ lên viết bảng */}
        <g className="studio-teacher-arm">
          <path d="M213 162q38-22 52-62" fill="none" stroke="#fff6df" strokeWidth="17" strokeLinecap="round" />
          <circle cx="268" cy="94" r="11" fill="#fff6df" stroke="#dfe8ff" strokeWidth="3" />
          <g transform="rotate(38 268 94)">
            <rect x="262" y="62" width="12" height="34" rx="4" fill="white" stroke="#bdc9eb" strokeWidth="2" />
            <path d="M263 67h10" stroke="#ffd76a" strokeWidth="3" />
          </g>
        </g>

        {/* Đầu */}
        <path d="M91 80L94 27q1-10 11-4l38 27z" fill="#fff6df" stroke="#dfe8ff" strokeWidth="6" strokeLinejoin="round" />
        <path d="M228 80l-3-53q-1-10-11-4l-38 27z" fill="#fff6df" stroke="#dfe8ff" strokeWidth="6" strokeLinejoin="round" />
        <path d="M106 37l27 20-33 13zM213 37l-27 20 33 13z" fill="#e8a9aa" opacity="0.85" />
        <ellipse cx="160" cy="105" rx="82" ry="67" fill="#fff6df" stroke="#dfe8ff" strokeWidth="6" />
        <path d="M141 50q19 21 38 0" fill="none" stroke="#e8d7b0" strokeWidth="5" strokeLinecap="round" />

        {/* Kính và mặt, nhìn về phía bảng */}
        <circle cx="127" cy="103" r="18" fill="none" stroke="#3654ad" strokeWidth="4" />
        <circle cx="193" cy="103" r="18" fill="none" stroke="#3654ad" strokeWidth="4" />
        <path d="M145 99q15-8 30 0" fill="none" stroke="#3654ad" strokeWidth="4" strokeLinecap="round" />
        <path d="M109 94l-11-5M211 94l11-5" stroke="#3654ad" strokeWidth="4" strokeLinecap="round" />
        <circle cx="133" cy="104" r="6" fill="#243a7e" />
        <circle cx="199" cy="104" r="6" fill="#243a7e" />
        <circle cx="135" cy="101" r="2" fill="white" />
        <circle cx="201" cy="101" r="2" fill="white" />
        <ellipse cx="135" cy="131" rx="25" ry="16" fill="#fffdfa" />
        <ellipse cx="185" cy="131" rx="25" ry="16" fill="#fffdfa" />
        <path d="M153 121h14l-7 8z" fill="#cf8f91" />
        <path d="M160 129v8m0 0q-8 10-17 1m17-1q8 10 17 1" fill="none" stroke="#3654ad" strokeWidth="3" strokeLinecap="round" />
        <path d="M111 130l-23-5m23 10l-24 3m122-8l23-5m-23 10l24 3" stroke="#e6d0ab" strokeWidth="2.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}
