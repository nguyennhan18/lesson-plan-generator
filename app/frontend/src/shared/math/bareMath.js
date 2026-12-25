/**
 * Display only: puts `$...$` around formulas an AI wrote into a sentence without them (`y' = 3x^{2}-3.`, `công thức \frac{d}{dx}x^{n} với …`),
 * so a student sees a formula instead of its source. Text already inside `$...$` is never touched. A run is wrapped only when it holds a LaTeX
 * command, an exponent or an index, and KaTeX can typeset it; anything else stays exactly as written: no guessing.
 */
import katex from 'katex';

const LETTER = /\p{L}/u;
const OPERATOR = /[=+\-−*/<>≤≥≠·]/;
const FUNCTIONS = /^(?:sin|cos|tan|cot|ln|log|lim|exp)$/;

/** The next piece of a formula at `at`, or null where the sentence goes on. */
function piece(text, at, before) {
  const rest = text.slice(at);
  const command = /^\\(?:[A-Za-z]+|[,;:!{}|])/.exec(rest);
  if (command) return command[0];
  if (rest[0] === '{') {
    let depth = 0;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '{' && rest[i - 1] !== '\\') depth++;
      if (rest[i] === '}' && rest[i - 1] !== '\\' && --depth === 0) return rest.slice(0, i + 1);
    }
    return null;
  }
  const number = /^\d+(?:[.,]\d+)?/.exec(rest);
  if (number) return number[0];
  if (LETTER.test(rest[0])) {
    const word = /^\p{L}+/u.exec(rest)[0];
    if (!/^[A-Za-z]+$/.test(word)) return null;
    if (word.length === 1 || FUNCTIONS.test(word)) return word;
    // `ax^2`, `= bx + c`: two letters are a product only next to an operator or a script; `ta`, `do`, `ra` are words
    if (word.length === 2 && (/^[\^_]/.test(rest.slice(2)) || OPERATOR.test(before))) return word;
    return /^d[a-z]$/.test(word) && /\\int/.test(text.slice(0, at)) ? word : null;
  }
  return /^[\^_'()[\]|=+\-−*/<>≤≥≠·∞π]/.test(rest) ? rest[0] : null;
}

const CLOSES = { ')': '(', ']': '[' };

/** Drops the brackets at either end whose partner is outside the run: `(ví dụ x^2)` leaves `x^2`. */
function balanced(run) {
  const open = [];
  const lonely = new Set();
  [...run].forEach((char, at) => {
    if (char === '(' || char === '[') open.push(at);
    else if (CLOSES[char]) { if (open.length && run[open.at(-1)] === CLOSES[char]) open.pop(); else lonely.add(at); }
  });
  open.forEach(at => lonely.add(at));
  if (!lonely.size) return run;
  const first = Math.min(...lonely);
  const parts = [run.slice(0, first), run.slice(first + 1)];
  return parts.map(balanced).sort((a, b) => b.length - a.length)[0];
}

/** `x^(n-1)` and `x^10` mean the whole exponent, `3*x` a product: written the way KaTeX reads them. */
const toTex = run => run
  .replace(/\^\(([^()]*)\)/g, '^{$1}')
  .replace(/\^(-?\d{2,}|-\d)/g, '^{$1}')
  .replace(/(?<![\\A-Za-z])(sin|cos|tan|cot|ln|log|lim|exp)(?![A-Za-z])/g, '\\$1')
  .replace(/\s*\*\s*/g, ' \\cdot ')
  .replace(/−/g, '-').replace(/≤/g, '\\le ').replace(/≥/g, '\\ge ').replace(/≠/g, '\\ne ').replace(/·/g, '\\cdot ').replace(/∞/g, '\\infty ').replace(/π/g, '\\pi ');

function typesets(tex) {
  try { katex.renderToString(tex, { throwOnError: true, strict: false }); return true; } catch { return false; }
}

function wrapSentence(text) {
  let out = '';
  let at = 0;
  while (at < text.length) {
    // a formula starts at the beginning of a word, never inside one
    const inWord = at > 0 && LETTER.test(text[at - 1]) && LETTER.test(text[at]);
    let end = at;
    let before = '';
    while (!inWord && end < text.length) {
      if (/[ \t]/.test(text[end]) && end > at) { end++; continue; }
      const next = piece(text, end, before);
      if (!next) break;
      end += next.length;
      before = next;
    }
    const raw = text.slice(at, end);
    const run = balanced(raw).trim();
    const isMath = /\\[A-Za-z]|[\p{L}\d)\]}'][\^_]/u.test(run);
    const tex = isMath ? toTex(run) : '';
    if (isMath && typesets(tex)) {
      const start = at + raw.indexOf(run);
      out += `${text.slice(at, start)}$${tex}$`;
      at = start + run.length;
    } else {
      // step over this word or sign and look again
      const skip = /^(?:\p{L}+|\\[A-Za-z]+|.)/su.exec(text.slice(at))[0];
      out += skip;
      at += skip.length;
    }
  }
  return out;
}

export function wrapBareMath(text) {
  const source = String(text ?? '');
  if (!/[\\^_]/.test(source)) return source;
  // a line break the AI escaped twice arrives as the two signs `\n`; no LaTeX command is `\n` before anything but a lowercase letter
  return source.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/).map((part, at) => (at % 2 ? part : wrapSentence(part.replace(/\\n(?![a-z])/g, '\n')))).join('');
}
