import React from 'react';
import { cn } from './cn.js';

/**
 * "Studio" button primitive — ported from the reference design, hand-rolled
 * (no class-variance-authority / @base-ui dependency) and built on the
 * `studio-*` Tailwind tokens so it never collides with the existing `.wb-btn`
 * styling used elsewhere in the Bàn làm việc.
 */
// font-tool is the packaged Be Vietnam Pro the rest of the Bàn làm việc uses.
const BASE =
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-studio-lg text-sm font-medium ' +
  'font-[family-name:var(--font-tool)] ' +
  'whitespace-nowrap transition-colors outline-none select-none ' +
  'focus-visible:ring-2 focus-visible:ring-studio-ring disabled:pointer-events-none disabled:opacity-50';

const VARIANTS = {
  default: 'bg-studio-primary text-studio-primary-foreground hover:opacity-90',
  outline: 'border border-studio-border bg-studio-background text-studio-foreground hover:bg-studio-muted',
  secondary: 'bg-studio-secondary text-studio-secondary-foreground hover:opacity-90',
  ghost: 'text-studio-foreground hover:bg-studio-muted',
  destructive: 'bg-studio-destructive text-studio-primary-foreground hover:opacity-90',
};

const SIZES = {
  default: 'h-9 px-3',
  sm: 'h-8 px-2.5 text-[0.8rem]',
  lg: 'h-10 px-4',
  icon: 'size-9',
};

export function Button({ className, variant = 'default', size = 'default', type = 'button', ...props }) {
  return (
    <button
      type={type}
      className={cn(BASE, VARIANTS[variant] || VARIANTS.default, SIZES[size] || SIZES.default, className)}
      {...props}
    />
  );
}
