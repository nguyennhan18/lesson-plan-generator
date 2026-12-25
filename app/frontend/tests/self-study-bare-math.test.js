// Demo of 2026-12-25: the AI left `$` out of some formulas, and the Learn screen showed their LaTeX source to the student.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import katex from 'katex';
import { wrapBareMath } from '../src/shared/math/bareMath.js';

test('công thức AI quên bao $ được bao lại, phần chữ và phần đã bao giữ nguyên', () => {
  const cases = [
    ['Áp dụng công thức \\frac{d}{dx}x^{n}=n x^{n-1} với $n=4$.', 'Áp dụng công thức $\\frac{d}{dx}x^{n}=n x^{n-1}$ với $n=4$.'],
    ["y' = 3x^{2}-3.", "$y' = 3x^{2}-3$."],
    ["Áp dụng (x^n)' = n x^(n-1) cho từng số hạng.", "Áp dụng $(x^n)' = n x^{n-1}$ cho từng số hạng."],
    ['đạo hàm của f(x) = x^3-3x là $3x^2-3$. Phạm vi: đa thức', 'đạo hàm của $f(x) = x^3-3x$ là $3x^2-3$. Phạm vi: đa thức'],
    ['Suy ra y = ax^2 + bx + c do đó a > 0', 'Suy ra $y = ax^2 + bx + c$ do đó a > 0'],
    ['(ví dụ x^2)', '(ví dụ $x^2$)'],
    ['Tính 3*x^10', 'Tính $3 \\cdot x^{10}$'],
    ['Ta có \\int_0^1 x dx = \\frac{1}{2}, vậy', 'Ta có $\\int_0^1 x dx = \\frac{1}{2}$, vậy'],
    ["$f'(x)=2x$.\\n$f'(3)=6$", "$f'(x)=2x$.\n$f'(3)=6$"], // xuống dòng bị AI thoát hai lần
  ];
  for (const [text, expected] of cases) assert.equal(wrapBareMath(text), expected);
});

test('câu không có công thức thô, hoặc không đọc chắc, không bị đổi', () => {
  for (const text of [
    '', 'Hàm số đồng biến trên khoảng (0; 2).', 'Có 3 bước: a) tìm tập xác định, b) xét dấu', 'x = 1 và y = 2',
    'Đã dùng $x^2$ và $\\frac{1}{2}$.', 'mã replay_not_recorded', 'tệp bai_1.pdf', 'Lỗi \\khongcolenh{x}', 'Ngoặc hở \\frac{1}{2',
  ]) assert.equal(wrapBareMath(text), text);
  assert.equal(wrapBareMath(null), '');
});

test('bao hai lần không đổi thêm', () => {
  const once = wrapBareMath("Áp dụng (x^n)' = n x^(n-1), ta có y' = 3x^{2}-3.");
  assert.equal(wrapBareMath(once), once);
});

// Every sentence of the recorded real answers: nothing raw is left outside `$`, and every wrapped formula typesets.
for (const day of ['03', '21', '24']) {
  test(`các câu trong bản ghi AI thật ngày ${day}/12 không còn mã LaTeX ngoài $`, () => {
    const file = JSON.parse(readFileSync(new URL(`../../backend/tests/fixtures/self_study_real_llm_2026-12-${day}.json`, import.meta.url), 'utf8'));
    const sentences = [];
    const visit = (value, key) => {
      if (typeof value === 'string') { if (['text', 'prompt', 'problem', 'steps', 'hints', 'solution_steps', 'narration', 'title', 'conditions'].includes(key)) sentences.push(value); return; }
      if (Array.isArray(value)) value.forEach(item => visit(item, key));
      else if (value && typeof value === 'object') Object.entries(value).forEach(([name, item]) => visit(item, name));
    };
    let parsed = 0;
    for (const response of file.responses) { try { visit(JSON.parse(response.raw), ''); parsed++; } catch { /* a recorded answer that is not JSON is refused before any screen */ } }
    assert.ok(parsed > 0 && sentences.length > 20, `${parsed} câu trả lời, ${sentences.length} câu`);
    for (const sentence of sentences) {
      const shown = wrapBareMath(sentence);
      const outside = shown.split(/\$[^$\n]+?\$/).join(' ');
      assert.doesNotMatch(outside, /\\[a-zA-Z]+|\^/, `${sentence}\n→ ${shown}`);
      for (const [, tex] of shown.matchAll(/\$([^$\n]+?)\$/g)) if (!sentence.includes(`$${tex}$`)) katex.renderToString(tex, { throwOnError: true, strict: false });
    }
  });
}
