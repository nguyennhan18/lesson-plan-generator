/** Client of /api/v1/self-study (T05.2 #67). Errors keep the server envelope {code, message, request_id}.
 * JSON POSTs go through the shared postJson (#79); reads use fetch (postJson is POST-only). */
import { postJson } from './client.js';

const BASE = '/api/v1/self-study';

export class SelfStudyApiError extends Error {
  constructor(status, code, message, requestId) {
    super(message);
    this.name = 'SelfStudyApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

async function call(method, url, body) {
  let response;
  try {
    response = method === 'POST' ? await postJson(url, body) : await fetch(url, { method });
  } catch {
    throw new SelfStudyApiError(0, 'network_error', 'Mất kết nối tới máy chủ. Tác vụ đang chạy trên máy chủ không bị dừng.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.detail ?? {};
    throw new SelfStudyApiError(response.status, detail.code || `http_${response.status}`, detail.message || `Máy chủ trả lỗi ${response.status}.`, detail.request_id);
  }
  return data;
}

/**
 * The 24 h owner session, then the durable recovery link (#79, ADR 0016).
 * - A browser that holds a valid recovery credential is bound to its old owner: 'bound'.
 * - One that holds none gets 'enroll_required' and NOTHING is created: enrolling a new owner is a separate, explicit
 *   action (`startNew: true`) the person confirms. Old tasks are never handed to a new owner.
 * - A credential that is expired or revoked throws recovery_unavailable; it is not replaced silently either.
 */
export async function startSession({ startNew = false } = {}) {
  await call('POST', '/api/v1/session');
  if (startNew) return (await call('POST', `${BASE}/recovery`, { action: 'enroll' })).recovery_status;
  try {
    return (await call('POST', `${BASE}/recovery`, { action: 'bind' })).recovery_status;
  } catch (error) {
    if (error.code === 'recovery_required') return 'enroll_required';
    throw error;
  }
}

// Two panels may connect at once on first use; one in-flight call keeps a first visit from enrolling twice.
let connecting = null;
export function connectOnce(options) {
  if (options?.startNew || !connecting) connecting = startSession(options).finally(() => { connecting = null; });
  return connecting;
}

// Must produce exactly the bytes the server hashes: sorted keys, compact separators, UTF-8 (tasks.canonical).
const sortKeys = value => (Array.isArray(value) ? value.map(sortKeys)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])])) : value);

export async function fingerprintOf(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(sortKeys(value))));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export const outlineTarget = ({ lessonId, goals, learnerContext, foundationCheck, sourceFacts = [] }) => ({
  kind: 'outline', lesson_id: lessonId, goals, learner_context: learnerContext.trim(), foundation_check: Boolean(foundationCheck),
  ...(sourceFacts.length ? { source_facts: sourceFacts } : {}),
});

// Facts of the person's documents (#82). The server rebuilds each from its own stored source and takes only an identical one
// (services/self_study/source_facts.py), so this builder must give exactly that shape. Nothing pending ever becomes a fact.
export const MAX_FACTS = 60;
export const MAX_FACT_CHARS = 30000;
const placeOf = locator => (locator ? Object.fromEntries(['kind', 'index', 'snapshot_sha256'].filter(key => locator[key] != null).map(key => [key, locator[key]])) : null);

/** { facts, pending }: clear paragraphs/tables and figures the person resolved; `pending` counts what waits for a look at the source. */
export function factsFromImport({ source, units, references }) {
  const base = { source_id: source.source_id, original_sha256: source.content_sha256, display_name: source.display_name };
  const facts = [];
  const pending = { text: 0, figures: 0 };
  for (const entry of units) {
    if (entry.status !== 'clear') { pending.text += 1; continue; }
    facts.push({ fact_id: entry.unit_id, ...base, kind: entry.kind, text: entry.text, ...(entry.kind === 'table' ? { rows: entry.rows } : {}), locator: placeOf(entry.locator), status: 'clear' });
  }
  for (const ref of references) {
    if (ref.status === 'resolved' && ref.locator && ref.crop) {
      facts.push({ fact_id: ref.ref_id, ...base, kind: 'figure', figure_kind: ref.figure_kind, text: ref.nearby_text ?? '', locator: placeOf(ref.locator), status: 'resolved' });
    } else pending.figures += 1;
  }
  return { facts, pending };
}

/** The same size limits the server enforces on one request. */
export function withinFactLimits(facts) {
  if (facts.length > MAX_FACTS) return { ok: false, reason: `Tối đa ${MAX_FACTS} dữ kiện mỗi lần.` };
  if (facts.reduce((total, fact) => total + fact.text.length, 0) > MAX_FACT_CHARS) return { ok: false, reason: `Tối đa ${MAX_FACT_CHARS} ký tự dữ kiện mỗi lần.` };
  return { ok: true };
}

/** Only what a stored Mục can carry as a fact: the server still rebuilds each one from its own source and refuses anything else (#86). */
export const isFact = ref => Boolean(ref) && typeof ref.fact_id === 'string' && typeof ref.source_id === 'string' && (ref.status === 'clear' || ref.status === 'resolved');

// ---- W9 (B3): facts of a Mục the server no longer takes ----

/** The Mục a scenes task left out because a fact could not be verified (W8 `rejected_items`); an entry without Mục, code or reason is dropped, never guessed. */
export function rejectedItemsOf(task, lessonId) {
  const target = task?.targets?.find(entry => entry.kind === 'scenes' && entry.lesson_id === lessonId);
  return (Array.isArray(target?.rejected_items) ? target.rejected_items : [])
    .filter(entry => entry && typeof entry.item_id === 'string' && typeof entry.code === 'string' && typeof entry.message === 'string');
}

const REJECTION_ADVICE = {
  source_not_found: 'Nguồn này chưa có trên máy chủ cho bạn. Chọn lại đúng tệp nguồn để nhập rồi cập nhật dữ kiện, hoặc dùng «Gỡ nguồn khỏi Mục».',
  fact_not_found: 'Dữ kiện không còn trong nguồn đã lưu (thường sau khi khôi phục sao lưu hoặc nhập lại nguồn). Chọn lại tệp nguồn để lấy dữ kiện hiện có, hoặc dùng «Gỡ nguồn khỏi Mục».',
  fact_not_reconciled: 'Hình hoặc đoạn này chưa được đối chiếu lại. Đối chiếu ở mục Nguồn tài liệu rồi cập nhật dữ kiện, hoặc dùng «Gỡ nguồn khỏi Mục».',
  fact_changed: 'Chữ hoặc vị trí đã đổi sau khi nguồn được trích xuất lại. Xem chữ cũ và chữ mới cạnh nhau rồi chấp nhận hoặc bỏ; không dữ kiện nào tự được chấp nhận.',
  fact_invalid: 'Dữ kiện lưu trong Mục không đúng dạng máy chủ nhận. Cập nhật dữ kiện từ tệp nguồn, hoặc dùng «Gỡ nguồn khỏi Mục».',
  source_outdated: 'Nguồn này còn ở bản trích xuất cũ và máy chủ không trích xuất lại được từ tệp gốc đã lưu, nên chưa dùng chữ nào của nó. Chọn lại đúng tệp nguồn để cập nhật dữ kiện, hoặc dùng «Gỡ nguồn khỏi Mục».',
};
export const rejectionAdvice = code => REJECTION_ADVICE[code]
  ?? 'Máy chủ không nhận dữ kiện nguồn của Mục này. Cập nhật dữ kiện từ tệp nguồn, hoặc dùng «Gỡ nguồn khỏi Mục».';

const IDENTITY = new Set(['fact_id', 'source_id', 'display_name', 'item_id']); // what names or labels a fact; the rest is its content (same rule as the server's)
const stable = value => JSON.stringify(value, (_, nested) => (nested && typeof nested === 'object' && !Array.isArray(nested) ? Object.fromEntries(Object.keys(nested).sort().map(key => [key, nested[key]])) : nested));
const contentOf = fact => stable(Object.fromEntries(Object.entries(fact).filter(([key]) => !IDENTITY.has(key))));
const placeKey = fact => (fact.locator ? `${fact.locator.kind}:${fact.locator.index}` : null);

function whyMissing(old, imported) {
  if (imported.units.some(unit => unit.unit_id === old.fact_id)) return 'Đoạn này chưa rõ trong bản trích xuất mới nên chưa phải dữ kiện. Đối chiếu ở mục Nguồn tài liệu rồi cập nhật lại.';
  if (imported.references.some(ref => ref.ref_id === old.fact_id)) return 'Hình này chưa được đối chiếu lại nên chưa phải dữ kiện. Đối chiếu ở mục Nguồn tài liệu rồi cập nhật lại.';
  return 'Không tìm thấy dữ kiện tương ứng trong nguồn vừa nhập (có thể tệp hoặc vị trí đã đổi). Bỏ dữ kiện này hoặc gỡ nguồn khỏi Mục.';
}

/**
 * What the server's own copy of a source says now about the facts one Mục cites from it: one row per cited fact with the old fact, the
 * server's current fact (`next`, never one the client composed) and a state:
 *   same     identical, nothing to write;     reid     same content under another id (a backup restored, a source stored again);
 *   changed  other text or position: shown next to the old one;     missing  no reconciled counterpart (`reason` says why).
 * Pairing never guesses: a shared id (or the replacement id the server named), identical content, then the same kind and place when each side
 * has exactly one candidate there; a figure only pairs by id or identical content. A new fact is paired with one old fact at most. Read only.
 * `sourceId` names the cited source being updated (a revised file has another id and hash; the rows then say `differentFile`).
 */
export function reconcileItemFacts({ item, imported, sourceId = null, replacements = {} }) {
  const { facts: pool } = factsFromImport(imported);
  const digest = imported.source.content_sha256;
  const belongs = fact => (sourceId ? fact.source_id === sourceId : fact.source_id === imported.source.source_id || fact.original_sha256 === digest);
  const stored = (item.source_refs ?? []).filter(ref => isFact(ref) && belongs(ref));
  const pairs = new Map();
  const taken = new Set();
  const take = (old, next) => { pairs.set(old.fact_id, next); taken.add(next.fact_id); };
  const free = () => pool.filter(entry => !taken.has(entry.fact_id));
  const unpaired = () => stored.filter(old => !pairs.has(old.fact_id));
  for (const old of stored) {
    const hit = [replacements[old.fact_id], old.fact_id].filter(Boolean).map(id => free().find(entry => entry.fact_id === id)).find(Boolean);
    if (hit) take(old, hit);
  }
  for (const old of unpaired()) {
    const same = free().filter(entry => contentOf(entry) === contentOf(old));
    if (same.length) take(old, same[0]);
  }
  for (const old of unpaired()) {
    if (old.kind === 'figure' || !placeKey(old)) continue;
    const here = fact => fact.kind === old.kind && placeKey(fact) === placeKey(old);
    const candidates = free().filter(here);
    if (candidates.length === 1 && unpaired().filter(here).length === 1) take(old, candidates[0]);
  }
  return stored.map(old => {
    const next = pairs.get(old.fact_id) ?? null;
    const differentFile = old.original_sha256 !== digest;
    if (!next) return { fact_id: old.fact_id, old, next: null, state: 'missing', reason: whyMissing(old, imported), differentFile };
    const state = contentOf(next) !== contentOf(old) ? 'changed' : next.fact_id === old.fact_id && next.source_id === old.source_id ? 'same' : 'reid';
    return { fact_id: old.fact_id, old, next, state, reason: null, differentFile };
  });
}

/**
 * `scenes` target: the content of the chosen Mục travels with it (the server never reads the browser's lesson), and so do the
 * facts each Mục rests on, attached to that Mục by `item_id` (#86). A Mục without sources sends none.
 */
export function scenesTarget({ lessonId, outlineVersionId, items, sceneId = null }) {
  const facts = items.flatMap(item => (item.source_refs ?? []).filter(isFact).map(fact => ({ ...fact, item_id: item.item_id })));
  return {
    kind: 'scenes', lesson_id: lessonId, outline_version_id: outlineVersionId, item_ids: items.map(item => item.item_id),
    items: items.map(item => ({ item_id: item.item_id, title: item.title, points: item.points, ...(sceneId ? { scene_id: sceneId } : {}) })),
    ...(facts.length ? { source_facts: facts } : {}),
  };
}

/**
 * Render permission and drawing data for one visual block of a Cảnh (#89/#90). A permission only lets the server draw THIS
 * content for the bound owner; it is never evidence of expertise or an assessment, and it creates no confirmation.
 * The request carries a snapshot { title, stage, blocks, status } and the scene's own content fingerprint.
 */
export const authorizeRender = request => call('POST', `${BASE}/visuals/authorize`, request);
export const renderVisual = request => call('POST', `${BASE}/visuals/render`, request);

/**
 * valid | revoked | unknown for each piece of evidence; only `valid` counts. The server re-proves a machine proof AND re-judges it against the question
 * (FF1.2: the same rule that built it, kept in one place), so the request carries the question: exactly the fields its fingerprint covers.
 * A teacher's signature is checked on its own, in a request without the question, so a question the server cannot take (too long, unreadable)
 * never costs a teacher's approval. Without the question a machine proof is never valid (an older client).
 */
export async function verifyAssessment(question) {
  const machine = (question.evidence ?? []).filter(entry => entry.kind === 'machine_proof');
  const others = (question.evidence ?? []).filter(entry => entry.kind !== 'machine_proof');
  const asked = [];
  if (machine.length) {
    asked.push({
      question_fingerprint: question.question_fingerprint, evidence: machine,
      question: { prompt: question.prompt, conditions: question.conditions, options: question.options ?? null, answer_option_id: question.answer_option_id ?? null, solution_steps: question.solution_steps },
    });
  }
  if (others.length || !machine.length) asked.push({ question_fingerprint: question.question_fingerprint, evidence: others });
  const answers = [];
  for (const body of asked) answers.push(...(await call('POST', `${BASE}/assessment/verify`, body)).evidence);
  return { evidence: answers };
}

/** Teacher confirmation: only an owner session may write it (the server refuses without one). */
export const createConfirmation = ({ scope, lessonId, versionId, subjectId, contentFingerprint }) =>
  call('POST', `${BASE}/confirmations`, { scope, lesson_id: lessonId, version_id: versionId, subject_id: subjectId, content_fingerprint: contentFingerprint });
/** valid | invalid | key_not_listed | revoked per item, checked against the owner's teacher key list now (#71); sent in batches of 50. */
export async function verifyConfirmations(items) {
  const checked = [];
  for (let at = 0; at < items.length; at += 50) checked.push(...(await call('POST', `${BASE}/confirmations/verify`, { items: items.slice(at, at + 50) })).items);
  return { items: checked };
}
/** Revocation by the holder of the key that signed it (owner session); revoking twice returns the first record. */
export const revokeConfirmation = (confirmation, reason) =>
  call('POST', `${BASE}/confirmations/${encodeURIComponent(confirmation.evidence_id)}/revoke`, { token: confirmation.token, reason });

/** The existing math gate (#20), unchanged: one claim about the confirmed function, one status back. */
export async function verifyClaim({ expression, kind, label }) {
  const { claims } = await call('POST', '/api/v1/math-spec/verify', {
    function: { variable: 'x', parameters: [], expression }, claims: [{ id: 'learn-check', kind, expression: label }],
  });
  return claims[0];
}

/** T10.1 source import. Multipart, so it does not go through the JSON helper; errors keep the same envelope. */
export async function importSource(file) {
  const body = new FormData();
  body.append('file', file);
  let response;
  try { response = await fetch(`${BASE}/sources`, { method: 'POST', body }); } catch {
    throw new SelfStudyApiError(0, 'network_error', 'Mất kết nối tới máy chủ nên chưa nhập được nguồn.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.detail ?? {};
    throw new SelfStudyApiError(response.status, detail.code || `http_${response.status}`, detail.message || `Máy chủ trả lỗi ${response.status}.`, detail.request_id);
  }
  return data;
}
/** The server re-checks the file identity and that the chosen position is one it found; `resolved` only comes back once conditions are confirmed. */
// candidateId names a place the server offered (#72); the server owns its region and crop, so no coordinates are sent for it
export const resolveSource = ({ sourceId, originalSha256, reference, conditionsConfirmed, candidateId }) =>
  call('POST', `${BASE}/sources/${sourceId}/resolve`, { request_id: crypto.randomUUID(), original_sha256: originalSha256, reference, conditions_confirmed: Boolean(conditionsConfirmed), ...(candidateId ? { candidate_id: candidateId } : {}) });
export const sourceAssetUrl = (sourceId, assetId) => `${BASE}/sources/${sourceId}/assets/${assetId}`;
/** The bytes of one asset of the caller's own source, to keep a copy on this browser (#84). Failure keeps the server's status. */
export async function fetchSourceAsset(sourceId, assetId) {
  let response;
  try {
    response = await fetch(sourceAssetUrl(sourceId, assetId));
  } catch {
    throw new SelfStudyApiError(0, 'network_error', 'Mất kết nối tới máy chủ nên chưa lấy được tệp nguồn.');
  }
  if (!response.ok) throw new SelfStudyApiError(response.status, `http_${response.status}`, `Máy chủ không trả được tệp nguồn (${response.status}).`);
  return { bytes: new Uint8Array(await response.arrayBuffer()), media_type: (response.headers.get('content-type') ?? '').split(';')[0].trim() };
}

export const estimate = targets => call('POST', `${BASE}/tasks/estimate`, { targets });
export const createTask = input => call('POST', `${BASE}/tasks`, input);
export const listTasks = (limit = 10) => call('GET', `${BASE}/tasks?limit=${limit}`);
export const getTask = taskId => call('GET', `${BASE}/tasks/${taskId}`);

/**
 * One polling read shared by every panel (#79). Expired 24 h session: `reconnect()` binds the old owner and the SAME task
 * is read again (never a new create); without a way back it returns {task: null} and the panel shows why. Lost network
 * keeps what is on screen; any other error is for the caller.
 */
export async function refreshTask(taskId, reconnect) {
  try {
    return { task: await getTask(taskId), offline: false };
  } catch (failure) {
    if (failure.code === 'network_error') return { task: null, offline: true };
    if (failure.code === 'session_expired') return (await reconnect()) ? { task: await getTask(taskId), offline: false } : { task: null, offline: false };
    throw failure;
  }
}
export const taskAction = (taskId, body) => call('POST', `${BASE}/tasks/${taskId}/actions`, body);
export const getResult = (taskId, resultId) => call('GET', `${BASE}/tasks/${taskId}/results/${resultId}`);
export const sendReceipt = (taskId, resultId, disposition, inputFingerprint) =>
  call('POST', `${BASE}/tasks/${taskId}/results/${resultId}/receipt`, { disposition, input_fingerprint: inputFingerprint });

/** The newest task (the list is newest first) that carries a `kind` target for this lesson; other kinds are never taken (B4). */
export const findLessonTask = (tasks, kind, lessonId) => tasks.find(candidate => candidate.targets.some(entry => entry.kind === kind && entry.lesson_id === lessonId));

/** A result of one kind is applied only by the screen of that kind (B4). Nothing is read, written or sent otherwise. */
export function assertStepKind(step, expectedKind) {
  if (step.kind !== expectedKind) throw new SelfStudyApiError(0, 'wrong_kind', 'Kết quả này thuộc loại bước khác nên không áp dụng được ở đây.');
}

/**
 * Fetch a finished step's result, check it belongs to the input the task recorded, let the caller store
 * it in the browser, and only then tell the server it was applied. If storing fails nothing is sent and
 * the result stays on the server.
 */
export async function applyCompletedStep(task, step, saveResult, expectedKind) {
  assertStepKind(step, expectedKind);
  const result = await getResult(task.task_id, step.result_id);
  const target = task.targets.find(candidate => candidate.kind === step.kind && candidate.lesson_id === step.lesson_id);
  const stale = !target || result.input_fingerprint !== step.input_fingerprint
    || (step.kind === 'outline' && step.input_fingerprint !== await fingerprintOf(target))
    || (step.kind === 'scenes' && !target.item_ids.includes(step.item_id));
  if (stale) throw new SelfStudyApiError(0, 'stale_result', 'Kết quả không khớp đầu vào đã gửi nên không được áp dụng.');
  await saveResult(result.payload);
  await sendReceipt(task.task_id, step.result_id, 'applied', step.input_fingerprint);
}
