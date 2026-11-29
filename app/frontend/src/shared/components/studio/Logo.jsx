import React from 'react';
import { cn } from './cn.js';

/** Logomark SVG ported from the reference design (same paths/colors, no change). */
export function LogoMark({ className, animated = false }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8 shrink-0', className)} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="oklch(0.44 0.17 268)" />
      <path d="M8 22h16M16 6v20" stroke="oklch(1 0 0 / 0.18)" strokeWidth="1.2" strokeLinecap="round" />
      <path
        d="M7.5 9.5 Q16 33 24.5 9.5"
        fill="none"
        stroke="oklch(0.86 0.15 88)"
        strokeWidth="2.6"
        strokeLinecap="round"
        pathLength={1}
        className={animated ? 'studio-logo-curve' : undefined}
      />
      <circle cx="16" cy="21.2" r="2.4" fill="white" stroke="oklch(0.44 0.17 268)" strokeWidth="1" />
      <path
        d="M16 5.2 L16.9 7.6 L19.3 8.5 L16.9 9.4 L16 11.8 L15.1 9.4 L12.7 8.5 L15.1 7.6 Z"
        fill="white"
        className={animated ? 'studio-logo-spark' : undefined}
      />
    </svg>
  );
}

/**
 * Wordmark + logomark. `brand` keeps the product's real name (LessonAI) —
 * the reference design's own brand text ("ToánCanvas") is not reused.
 */
export function Logo({ className, brand = 'LessonAI', tagline = '' }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <LogoMark animated />
      <span className="flex flex-col leading-none">
        <span className="font-studio-serif text-xl font-medium tracking-tight text-studio-foreground">
          {brand}
        </span>
        {tagline && <span className="mt-1 text-[11px] text-studio-muted-foreground">{tagline}</span>}
      </span>
    </div>
  );
}
