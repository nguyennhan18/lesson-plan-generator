/**
 * Text for the browser's speech voice (Lời giảng «Đọc to»). Display only: never evaluates anything.
 * The parts inside $...$ are read the way a Vietnamese teacher says them; what is not recognised is read as written.
 */
const WORDS = [
  [/\\left|\\right/g, ''],
  [/\\(?:d|t)?frac\{([^{}]*)\}\{([^{}]*)\}/g, ' $1 trên $2 '],
  [/\\sqrt\{([^{}]*)\}/g, ' căn $1 '],
  [/\\(?:cdot|times)/g, ' nhân '],
  [/\\infty/g, ' vô cực '],
  [/\\to|\\rightarrow|->/g, ' tiến tới '],
  [/\\lim/g, ' giới hạn '],
  [/\\(sin|cos|tan|cot|ln|log)\b/g, ' $1 '],
  [/\\pi/g, ' pi '],
  [/\\le(?:q)?\b|≤/g, ' nhỏ hơn hoặc bằng '],
  [/\\ge(?:q)?\b|≥/g, ' lớn hơn hoặc bằng '],
  [/\\ne(?:q)?\b|≠/g, ' khác '],
  [/\\in\b/g, ' thuộc '],
  [/\\mathbb\{R\}|ℝ/g, ' tập số thực '],
  [/\^\{?\s*2\s*\}?(?![\d{])/g, ' bình phương '],
  [/\^\{([^{}]*)\}/g, ' mũ $1 '],
  [/\^(-?[\w.]+)/g, ' mũ $1 '],
  [/_\{([^{}]*)\}/g, ' $1 '],
  [/''/g, ' hai phẩy '],
  [/'/g, ' phẩy '],
  [/\*\*/g, ' mũ '],
  [/\*/g, ' nhân '],
  [/(?<=[\w)}])\s*-\s*(?=[\w({\\])/g, ' trừ '],
  [/-/g, ' âm '],
  [/=/g, ' bằng '],
  [/\+/g, ' cộng '],
  [/</g, ' nhỏ hơn '],
  [/>/g, ' lớn hơn '],
  [/\\[a-zA-Z]+/g, ' '],
  [/[{}\\]/g, ' '],
];

export function speakMath(tex) {
  let text = String(tex ?? '');
  for (const [pattern, words] of WORDS) text = text.replace(pattern, words);
  return text.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
}

/** The whole narration for the voice: each $...$ part spoken, the rest kept. */
export function speakableText(text) {
  return String(text ?? '').replace(/\$([^$]+)\$/g, (_, tex) => ` ${speakMath(tex)} `).replace(/\s+/g, ' ').trim();
}
