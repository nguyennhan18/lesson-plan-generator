import katex from 'katex';

/**
 * Helper: Bóc tách dấu bao $$...$$ hoặc $...$ ở hai đầu chuỗi công thức khối
 * để KaTeX render chuẩn xác dù công thức được lưu ở chế độ $$ hay $.
 */
export function stripOuterMathDelimiters(rawStr = '') {
  const trimmed = String(rawStr).trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim();
  }
  if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/** HTML KaTeX của một công thức đứng riêng một dòng. */
export function blockFormulaHtml(rawStr) {
  return katex.renderToString(stripOuterMathDelimiters(rawStr), {
    displayMode: true,
    throwOnError: false,
    strict: false
  });
}

// Khoảng một dòng chữ thường chiếm ở trên và ở dưới đường chân chữ (em của `.katex`), đo trong Chrome.
const LINE_ABOVE = 0.92;
const LINE_BELOW = 0.38;

/**
 * Chiều cao của công thức đứng riêng, tính bằng em của `.katex`, đọc từ các thanh đỡ KaTeX ghi sẵn trong HTML nên không cần trình duyệt.
 */
export function blockFormulaHeight(rawStr) {
  return blockFormulaHtml(rawStr).split('katex-newline').reduce((total, line) => {
    let above = LINE_ABOVE;
    let below = LINE_BELOW;
    for (const [, height, depth = 0] of line.matchAll(/class="katex-strut" style="height:([\d.]+)em;(?:vertical-align:-([\d.]+)em;)?"/g)) {
      above = Math.max(above, height - depth);
      below = Math.max(below, depth);
    }
    return total + above + below;
  }, 0);
}
