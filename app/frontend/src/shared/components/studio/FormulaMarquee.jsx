import React from 'react';
import MathText from '../../math/MathText.jsx';

// Grade 12 formulas, matching what the app is actually for.
const FORMULAS = [
  "y' = 3x^2 - 3",
  '\\int_a^b f(x)\\,dx = F(b) - F(a)',
  'V = \\frac{1}{3}S_{\\text{đáy}} \\cdot h',
  '\\vec{u} \\cdot \\vec{v} = x_1x_2 + y_1y_2 + z_1z_2',
  'P(A \\mid B) = \\frac{P(A \\cap B)}{P(B)}',
  '\\lim_{x \\to +\\infty} \\frac{ax + b}{cx + d} = \\frac{a}{c}',
  '(x - a)^2 + (y - b)^2 + (z - c)^2 = R^2',
  "y'' = 0 \\Rightarrow \\text{điểm uốn}",
];

export function FormulaMarquee() {
  return (
    <div
      className="relative overflow-hidden py-2 [mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]"
      aria-hidden="true"
    >
      <div className="studio-marquee-track flex w-max gap-3">
        {[...FORMULAS, ...FORMULAS].map((formula, index) => (
          <span
            key={index}
            className="shrink-0 rounded-full border border-studio-border bg-studio-card/80 px-4 py-1.5 text-sm text-studio-foreground/80"
          >
            {/* Delimited explicitly: MathText's guess misses formulas such as y' = 3x^2 - 3. */}
            <MathText text={`$${formula}$`} />
          </span>
        ))}
      </div>
    </div>
  );
}
