import React from 'react';
import { Check } from 'lucide-react';
import { cn } from './cn.js';

/**
 * Generic "studio" stepper — ported from the reference design but made
 * data-driven (`steps` prop) instead of hardcoding the 4-stage demo flow, so
 * it can be reused for whatever stage list the Bàn làm việc actually needs.
 *
 * `steps`: [{ id, label, enabled }] — only a step marked `enabled` can be
 * jumped to, because a step is clickable here only when the app really has
 * somewhere to go. `stageId`: the step the lesson is actually at.
 */
export function Stepper({ steps, stageId, onGo }) {
  const current = steps.findIndex(s => s.id === stageId);

  return (
    <>
      <ol className="hidden items-center gap-1 md:flex" aria-label="Tiến trình">
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          const clickable = !active && Boolean(s.enabled);
          return (
            <li key={s.id} className="flex items-center gap-1">
              <button
                type="button"
                disabled={!clickable}
                onClick={() => onGo?.(s.id)}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-sm transition-colors',
                  active && 'bg-studio-accent text-studio-accent-foreground',
                  clickable && 'hover:bg-studio-muted',
                  !active && !clickable && 'text-studio-muted-foreground',
                )}
              >
                <span
                  className={cn(
                    'flex size-6 items-center justify-center rounded-full text-xs font-semibold',
                    active && 'bg-studio-primary text-studio-primary-foreground',
                    done && 'bg-studio-success text-white',
                    !active && !done && 'border border-studio-border bg-studio-card text-studio-muted-foreground',
                  )}
                >
                  {done ? <Check className="size-3.5" aria-hidden="true" /> : i + 1}
                </span>
                <span className={cn('font-medium', active && 'font-semibold')}>{s.label}</span>
              </button>
              {i < steps.length - 1 && (
                <span
                  className={cn('h-px w-6 lg:w-10', i < current ? 'bg-studio-success/60' : 'bg-studio-border')}
                  aria-hidden="true"
                />
              )}
            </li>
          );
        })}
      </ol>

      <div className="flex items-center gap-2 text-sm md:hidden">
        <span className="flex size-6 items-center justify-center rounded-full bg-studio-primary text-xs font-semibold text-studio-primary-foreground">
          {current + 1}
        </span>
        <span className="font-medium">{steps[current]?.label}</span>
        <span className="text-studio-muted-foreground">/ {steps.length}</span>
      </div>
    </>
  );
}
