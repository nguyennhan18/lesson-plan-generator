/**
 * Display only: turns an expression written in machine notation (the Cổng toán / SymPy syntax: `4*x^3`, `5*x**4`,
 * `sqrt(x)/(x + 1)`) into LaTeX for KaTeX. Nothing is evaluated. Anything outside this small grammar returns null,
 * and callers then show the original text unchanged: the display never guesses what an expression meant.
 */
const FUNCTIONS = { sin: '\\sin', cos: '\\cos', tan: '\\tan', log: '\\ln', ln: '\\ln' };
const SYMBOLS = { pi: '\\pi', oo: '\\infty' };

function tokenize(text) {
  const tokens = [];
  const re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z][A-Za-z0-9_]*)|(\*\*|[-+*/^(),]))/y;
  let at = 0;
  const source = String(text);
  while (at < source.length) {
    if (/^\s*$/.test(source.slice(at))) break;
    re.lastIndex = at;
    const match = re.exec(source);
    if (!match) return null;
    tokens.push(match[1] !== undefined ? { t: 'num', v: match[1] } : match[2] !== undefined ? { t: 'id', v: match[2] } : { t: 'op', v: match[3] === '**' ? '^' : match[3] });
    at = re.lastIndex;
  }
  return tokens.length ? tokens : null;
}

function parse(tokens) {
  let i = 0;
  const peek = () => tokens[i];
  const isOp = v => peek()?.t === 'op' && peek().v === v;
  const expect = v => { if (!isOp(v)) throw new Error(`expected ${v}`); i++; };
  function list() {
    const items = [sum()];
    while (isOp(',')) { i++; items.push(sum()); }
    return items;
  }
  function sum() {
    let left = product();
    while (isOp('+') || isOp('-')) { const op = tokens[i++].v; left = { t: 'bin', op, l: left, r: product() }; }
    return left;
  }
  function product() {
    let left = unary();
    while (isOp('*') || isOp('/')) { const op = tokens[i++].v; left = { t: 'bin', op, l: left, r: unary() }; }
    return left;
  }
  function unary() {
    if (isOp('-')) { i++; return { t: 'neg', e: unary() }; }
    if (isOp('+')) { i++; return unary(); }
    return power();
  }
  function power() {
    const base = atom();
    if (isOp('^')) { i++; return { t: 'pow', b: base, e: unary() }; }
    return base;
  }
  function atom() {
    const token = tokens[i++];
    if (!token) throw new Error('end');
    if (token.t === 'num') return { t: 'num', v: token.v };
    if (token.t === 'id') {
      if (isOp('(')) { i++; const args = list(); expect(')'); return { t: 'call', f: token.v, args }; }
      return { t: 'sym', v: token.v };
    }
    if (token.v === '(') { const inner = sum(); expect(')'); return { t: 'group', e: inner }; }
    throw new Error('unexpected');
  }
  const result = list();
  if (i !== tokens.length) throw new Error('trailing');
  return result;
}

const PREC = { bin_add: 1, bin_mul: 2, neg: 2, pow: 3 };
const precOf = node => node.t === 'bin' ? (node.op === '+' || node.op === '-' ? PREC.bin_add : PREC.bin_mul)
  : node.t === 'neg' ? PREC.neg : node.t === 'pow' ? PREC.pow : 4;
const paren = tex => `\\left(${tex}\\right)`;
const startsWithLetter = node => node.t === 'sym' || node.t === 'call' || node.t === 'group'
  || (node.t === 'pow' && startsWithLetter(node.b)) || (node.t === 'bin' && node.op === '*' && startsWithLetter(node.l));

function emit(node) {
  switch (node.t) {
    case 'num': return node.v;
    case 'sym': return SYMBOLS[node.v] ?? (node.v.length === 1 ? node.v : `\\mathrm{${node.v}}`);
    case 'group': return paren(emit(node.e));
    case 'neg': return `-${precOf(node.e) <= PREC.bin_add ? paren(emit(node.e)) : emit(node.e)}`;
    case 'pow': {
      const base = node.b.t === 'num' || node.b.t === 'sym' || node.b.t === 'group' ? emit(node.b) : paren(emit(node.b));
      return `${base}^{${emit(node.e.t === 'group' ? node.e.e : node.e)}}`; // braces already group the exponent
    }
    case 'call': {
      const args = node.args.map(emit);
      if (node.f === 'sqrt' && args.length === 1) return `\\sqrt{${args[0]}}`;
      if (node.f === 'exp' && args.length === 1) return `e^{${args[0]}}`;
      if (node.f === 'Abs' && args.length === 1) return `\\left|${args[0]}\\right|`;
      return `${FUNCTIONS[node.f] ?? `\\operatorname{${node.f}}`}${paren(args.join(', '))}`;
    }
    case 'bin': {
      if (node.op === '/') { const bare = part => emit(part.t === 'group' ? part.e : part); return `\\frac{${bare(node.l)}}{${bare(node.r)}}`; }
      if (node.op === '*') {
        const side = part => (precOf(part) <= PREC.bin_add ? paren(emit(part)) : emit(part));
        const plain = part => part.t === 'num' || part.t === 'sym' || part.t === 'pow' || (part.t === 'neg' && plain(part.e));
        const implicit = plain(node.l) && startsWithLetter(node.r);
        return `${side(node.l)}${implicit ? ' ' : ' \\cdot '}${side(node.r)}`;
      }
      const right = node.op === '-' && precOf(node.r) <= PREC.bin_add ? paren(emit(node.r)) : emit(node.r);
      return `${emit(node.l)} ${node.op} ${right}`;
    }
    default: throw new Error('node');
  }
}

/** LaTeX for a machine-notation expression (or a comma list of them), or null when it is not one. */
export function machineExprToTex(text) {
  const tokens = tokenize(text);
  if (!tokens) return null;
  try { return parse(tokens).map(emit).join(', '); } catch { return null; }
}

/** `$tex$` for MathText, or the original text when it cannot be read. */
export function machineExprToMath(text) {
  const tex = machineExprToTex(text);
  return tex === null ? String(text ?? '') : `$${tex}$`;
}

// Cổng toán reasons quote the correct expression after this phrase, in SymPy notation (services/math/math_worker.py).
const QUOTED = /(Đạo hàm đúng là )([^$;]+?)(\.?)(?=$|;)/g;

/** A Cổng toán message with its quoted machine expression turned into `$tex$`; the rest of the text is unchanged. */
export function mathifyGateText(text) {
  return String(text ?? '').replace(QUOTED, (whole, lead, expr, dot) => {
    const tex = machineExprToTex(expr.trim());
    return tex === null ? whole : `${lead}$${tex}$${dot}`;
  });
}
