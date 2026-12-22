import React from 'react';
import { Sparkles } from 'lucide-react';
import { HeroPattern } from './HeroPattern.jsx';
import { TeacherBoard } from './TeacherBoard.jsx';

export function HeroBanner() {
  return (
    <section
      aria-labelledby="studio-hero-heading"
      className="relative overflow-hidden rounded-studio-3xl bg-studio-primary text-studio-primary-foreground"
    >
      <HeroPattern />
      <div className="studio-hero-glow pointer-events-none absolute -left-24 -top-24 size-72 rounded-full bg-studio-highlight/25 blur-3xl" aria-hidden="true" />
      <div className="studio-hero-glow pointer-events-none absolute -bottom-32 right-10 size-80 rounded-full bg-[oklch(0.62_0.15_250/0.4)] blur-3xl" style={{ animationDelay: '3s' }} aria-hidden="true" />

      <div className="relative grid min-w-0 items-center gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:p-6 lg:gap-8 lg:p-7">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium ring-1 ring-white/15">
            <Sparkles className="size-3.5 text-studio-highlight" aria-hidden="true" />
            Trợ lý soạn giảng Toán 12 bằng AI
          </div>
          <h1 id="studio-hero-heading" className="mt-3 font-studio-serif text-[clamp(1.6rem,4vw,2.25rem)] font-medium leading-[1.08] tracking-tight">
            Gõ một câu,{' '}
            <span className="relative text-studio-highlight sm:whitespace-nowrap">
              giảng cả bài.
              <svg viewBox="0 0 200 12" className="absolute -bottom-2 left-0 h-3 w-full" preserveAspectRatio="none" aria-hidden="true">
                <path d="M2 9 Q100 -2 198 8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" pathLength={1} className="studio-hero-underline" />
              </svg>
            </span>
          </h1>
        </div>

        <TeacherBoard className="w-[320px] max-w-full justify-self-center lg:w-[360px] xl:w-[430px]" />
      </div>
    </section>
  );
}
