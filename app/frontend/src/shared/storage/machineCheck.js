/**
 * Learn's machine check of one math visual (T11 #73). Two independent facts, kept apart on purpose:
 *   1. "Đã xác nhận đề bài": the learner confirmed function, domain and conditions (a learner act, never a teacher approval);
 *   2. "Kết quả đã được máy kiểm chứng": the math gate (POST /math-spec/verify) proved ONE claim for that confirmed problem.
 * A result is bound to the problem fingerprint it was checked against; if the problem changes, the old result is
 * shown as belonging to the old problem. Nothing here marks a figure or a solution as verified as a whole.
 * Both facts are appended to the learning history (own events), so they survive reload and are never taught as teacher review.
 */

const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const clone = value => structuredClone(value);

const canonical = value => JSON.stringify(value, (key, nested) =>
  (nested && typeof nested === 'object' && !Array.isArray(nested) ? Object.fromEntries(Object.keys(nested).sort().map(name => [name, nested[name]])) : nested));

export async function problemFingerprint(problem) {
  const text = canonical({ expression: problem.expression.trim(), domain: problem.domain.trim(), conditions: problem.conditions.trim() });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export const CLAIM_KINDS = [
  { kind: 'derivative', label: 'Đạo hàm', example: '3*x^2 - 3' },
  { kind: 'real_roots', label: 'Nghiệm thực', example: '0, 1' },
  { kind: 'stationary_points', label: 'Điểm dừng', example: '-1, 1' },
  { kind: 'derivative_sign', label: 'Dấu của đạo hàm', example: '' },
  { kind: 'extrema', label: 'Cực trị', example: '' },
];

// Every published check of the math gate proves its claim for all real values of the variable, with no extra conditions.
const GATE_DOMAIN = { domain: 'ℝ', conditions: '' };
const REAL_LINE = new Set(['ℝ', 'r', '(-∞;+∞)', '(-∞,+∞)', '(-inf;+inf)', 'x∈ℝ', 'd=ℝ', 'tậpsốthực', 'mọixthực']);

/**
 * Whether a proof by the gate covers the problem the learner confirmed (#73): only a problem stated on all of ℝ with no
 * conditions. A narrower domain ([0; 2]) or a condition can change the answer (extrema, roots, sign), so a proof for ℝ
 * is never shown as a proof for it.
 */
export function coverage(problem) {
  const domain = String(problem?.domain ?? '').toLowerCase().replace(/\\mathbb\{r\}/g, 'ℝ').replace(/\s+/g, '');
  const onReals = REAL_LINE.has(domain) || REAL_LINE.has(domain.replace(/^r$/, 'ℝ'));
  const conditions = String(problem?.conditions ?? '').trim();
  if (onReals && !conditions) return { covered: true, reason: null };
  return { covered: false, reason: `Cổng toán chỉ chứng minh trên toàn ℝ, không điều kiện; đề bạn đã xác nhận xét ${onReals ? 'trên ℝ' : `trên ${problem?.domain || '(chưa ghi miền)'}`}${conditions ? ` với điều kiện ${conditions}` : ''}, nên kết quả này chưa được máy kiểm chứng.` };
}

/** The learner confirms exactly this problem. Function, domain and conditions must all be stated: nothing is inferred. */
export function confirmProblem(history, sceneId, blockIndex, problem, fingerprint) {
  if (!problem.expression.trim()) throw new Error('Hãy nhập hàm số của đề bài.');
  if (!problem.domain.trim()) throw new Error('Hãy ghi miền xét (ví dụ ℝ hoặc [0; 2]) trước khi xác nhận đề bài.');
  const next = clone(history);
  next.events.push({
    event_id: newId(), kind: 'problem_confirmed', scene_id: sceneId, block_index: blockIndex, occurred_at: now(),
    problem: { expression: problem.expression.trim(), domain: problem.domain.trim(), conditions: problem.conditions.trim() }, problem_fingerprint: fingerprint,
  });
  return next;
}

/** Stores what the gate said about one claim of the confirmed problem. `result` is one claim from math-spec/verify. */
export function recordCheck(history, sceneId, blockIndex, fingerprint, claim, result) {
  const next = clone(history);
  next.events.push({
    event_id: newId(), kind: 'machine_checked', scene_id: sceneId, block_index: blockIndex, occurred_at: now(), problem_fingerprint: fingerprint,
    claim: { kind: claim.kind, expression: claim.expression }, status: result.status, reason: result.reason ?? null,
    scope: result.record?.scope ?? null, claim_hash: result.claim_hash ?? null, checked_on: { ...GATE_DOMAIN },
  });
  return next;
}

/**
 * What to show for one figure now. `confirmed` means the learner confirmed the problem currently on screen;
 * `check` is the latest gate result, with `current` telling whether it was made for that same problem.
 */
export function checkState(history, sceneId, blockIndex, currentFingerprint) {
  const mine = history.events.filter(event => event.scene_id === sceneId && event.block_index === blockIndex);
  const confirmed = mine.some(event => event.kind === 'problem_confirmed' && event.problem_fingerprint === currentFingerprint);
  const check = [...mine].reverse().find(event => event.kind === 'machine_checked') ?? null;
  // the problem the check was made for (its own confirmation), so its coverage is judged on that problem, old records included
  const checkedProblem = check ? [...mine].reverse().find(event => event.kind === 'problem_confirmed' && event.problem_fingerprint === check.problem_fingerprint)?.problem ?? null : null;
  return { confirmed, check, checkedProblem, current: Boolean(check && check.problem_fingerprint === currentFingerprint), problem: [...mine].reverse().find(event => event.kind === 'problem_confirmed')?.problem ?? null };
}

/** Honest wording for the gate's answer. `verified` only for a proof inside the published scope, for the current problem. */
export function checkLabel(state) {
  if (!state.check) return { verified: false, text: 'Chưa kiểm tra bằng máy.' };
  if (!state.current) return { verified: false, text: 'Kết quả này thuộc đề bài cũ; đề bài đã đổi nên cần kiểm tra lại.' };
  const { status, reason, scope, claim } = state.check;
  const covers = coverage(state.checkedProblem);
  // a verdict about ℝ, true or false, says nothing settled about a narrower problem
  if (!covers.covered) return { verified: false, text: `Ngoài phạm vi đã kiểm: ${covers.reason} Đề bài vẫn được giữ.` };
  if (status === 'verified') return { verified: true, text: `Kết quả đã được máy kiểm chứng. Chỉ mệnh đề này: ${claim.kind} = ${claim.expression}. Phạm vi: ${scope}` };
  if (status === 'failed') return { verified: false, text: `Máy chứng minh kết quả này sai: ${reason}` };
  return { verified: false, text: `Ngoài phạm vi công bố hoặc chưa kiểm được, chưa được máy kiểm chứng: ${reason}` };
}
