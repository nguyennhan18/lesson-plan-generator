/**
 * Lịch sử học của Bài học tự học (T07 #69). Own IndexedDB database, apart from the lesson content store
 * (`lessonai-self-study`): learning never writes the lesson, and a full or conflicting history never
 * damages the lesson. One record per (Bài học, phiên bản nội dung) so attempts of an older version are
 * never mixed with the current one. Events and attempts are append-only and merged by id on save, so two
 * tabs add to the log instead of one overwriting the other.
 */
// What the prompt must say for a claim of this kind to be the question's own claim; same table as backend assessment.KIND_WORDS.
const KIND_WORDS = {
  derivative: ['đạo hàm'], real_roots: ['nghiệm'], stationary_points: ['điểm dừng'],
  derivative_sign: ['xét dấu', 'dấu của đạo hàm', 'đồng biến', 'nghịch biến'], extrema: ['cực trị', 'cực đại', 'cực tiểu'],
  exclusions: ['tập xác định', 'không xác định'], asymptotes: ['tiệm cận'],
};

/** One way of writing a formula, the same normalisation as backend assessment._math. */
function mathForm(text) {
  let form = String(text).replace(/\\(cdot|times)/g, '*').replaceAll('\\left', '').replaceAll('\\right', '');
  form = form.replaceAll('{', '(').replaceAll('}', ')').replace(/\s+/g, '').replace(/(?<=[0-9A-Za-z)])\*(?=[A-Za-z(])/g, '');
  for (;;) {
    const simpler = form.replace(/\(([A-Za-z0-9.]+)\)/g, '$1');
    if (simpler === form) return form;
    form = simpler;
  }
}

const dollarParts = text => [...String(text).matchAll(/\$([^$]+)\$/g)].map(match => match[1]);
const sameFunction = (a, b) => a?.expression === b?.expression && (a?.variable ?? 'x') === (b?.variable ?? 'x') && JSON.stringify(a?.parameters ?? []) === JSON.stringify(b?.parameters ?? []);

/**
 * Whether the statement the gate just proved is THIS question's own answer (review of #70), so an old or imported proof
 * for a question that asks something else never scores. Mirrors backend `binding_problem`: no own domain or conditions,
 * the prompt writes the function in $…$ and names the kind, the answer option shows exactly the proven expression, and
 * every option claim is about the same function and kind.
 */
export function proofBindsQuestion(question, statement) {
  if (!statement?.function || question.conditions?.length) return false;
  const { function: fn, kind, expression } = statement;
  const variable = fn.variable ?? 'x';
  const forms = new Set([fn.expression, `f(${variable})=${fn.expression}`, `y=${fn.expression}`].map(mathForm));
  const prompt = String(question.prompt ?? '');
  if (!dollarParts(prompt).some(part => forms.has(mathForm(part)))) return false;
  if (!(KIND_WORDS[kind] ?? []).some(word => prompt.toLowerCase().includes(word))) return false;
  const options = question.options ?? [];
  const answer = options.find(option => option.option_id === question.answer_option_id);
  const shown = answer && (dollarParts(answer.text ?? '').length ? dollarParts(answer.text) : [answer.text ?? '']).map(mathForm);
  if (!shown || shown.length !== 1 || shown[0] !== mathForm(expression)) return false;
  return options.every(option => !option.claim || (sameFunction(option.claim.function, fn) && option.claim.kind === kind));
}

const DB_NAME = 'lessonai-self-study-history';
const STORE = 'history';

export class HistorySaveError extends Error {
  constructor(reason, message) {
    super(message);
    this.name = 'HistorySaveError';
    this.reason = reason; // 'quota' | 'unavailable'
  }
}

const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const clone = value => structuredClone(value);

export const emptyHistory = (lessonId, versionId) => ({
  key: `${lessonId}:${versionId}`, lesson_id: lessonId, version_id: versionId, revision: 0, position: null, events: [], attempts: [],
});

// ---- pure operations: each returns a new history ----

export const moveTo = (history, sceneId, stepIndex) => ({ ...clone(history), position: { scene_id: sceneId, step_index: stepIndex } });

const sameQuestion = (entry, question) => entry.question_id === question.question_id && entry.question_fingerprint === question.question_fingerprint;

/** Hints open one level at a time, in order; opening a level that is already open records nothing new. */
export function openHint(history, sceneId, question, hintIndex) {
  if (!Number.isInteger(hintIndex) || hintIndex < 0 || hintIndex >= question.hints.length) throw new Error('Không có mức gợi ý này.');
  const opened = history.events.filter(event => event.kind === 'hint_opened' && sameQuestion(event, question)).map(event => event.hint_index);
  if (opened.includes(hintIndex)) return history;
  if (hintIndex > 0 && !opened.includes(hintIndex - 1)) throw new Error('Hãy mở gợi ý theo từng mức, từ mức đầu.');
  const next = clone(history);
  next.events.push({ event_id: newId(), scene_id: sceneId, question_id: question.question_id, question_fingerprint: question.question_fingerprint, kind: 'hint_opened', hint_index: hintIndex, occurred_at: now() });
  return next;
}

export function openSolution(history, sceneId, question) {
  if (!question.solution_steps.length) throw new Error('Câu này chưa có lời giải.');
  if (history.events.some(event => event.kind === 'solution_opened' && sameQuestion(event, question))) return history;
  const next = clone(history);
  next.events.push({ event_id: newId(), scene_id: sceneId, question_id: question.question_id, question_fingerprint: question.question_fingerprint, kind: 'solution_opened', occurred_at: now() });
  return next;
}

export const solutionSeen = (history, question) => history.events.some(event => event.kind === 'solution_opened' && sameQuestion(event, question));

/**
 * One submitted answer. `solution_seen` fixes, at submission time, whether the learner had already opened
 * the solution, so "tự giải" and "trả lời sau khi xem lời giải" stay distinguishable. Marking correct or
 * incorrect only when the caller says the answer is `verified` (the server re-proved it); otherwise it stays practice_only.
 */
export function submitAttempt(history, sceneId, question, response, { verified = false, evidenceIds } = {}) {
  if (question.blocked) throw new Error('Câu này bị chặn vì lỗi Toán đã phát hiện nên không nộp được.'); // #68: no answer, no score, whatever approval it once had
  const choice = question.kind === 'single_choice';
  if (choice && !question.options.some(option => option.option_id === response?.option_id)) throw new Error('Hãy chọn một phương án.');
  if (!choice && !String(response?.text ?? '').trim()) throw new Error('Hãy viết câu trả lời của bạn trước khi nộp.');
  const next = clone(history);
  next.attempts.push({
    attempt_id: newId(), lesson_id: history.lesson_id, version_id: history.version_id, scene_id: sceneId,
    question_id: question.question_id, question_fingerprint: question.question_fingerprint, submitted_at: now(),
    response: choice ? { option_id: response.option_id } : { text: String(response.text).trim() },
    assessment_at_submission: verified ? (response.option_id === question.answer_option_id ? 'correct' : 'incorrect') : 'practice_only',
    solution_seen: solutionSeen(history, question), evidence_ids: verified ? (evidenceIds ?? question.evidence.map(entry => entry.evidence_id)) : [],
    ...(question.equivalent_of ? { recheck_of: question.equivalent_of } : {}),
  });
  return next;
}

/** Everything the learner did on one question: this version of it, and earlier versions kept apart. */
export function questionHistory(history, question) {
  const mine = entry => entry.question_id === question.question_id;
  const current = entry => entry.question_fingerprint === question.question_fingerprint;
  return {
    hintsOpened: history.events.filter(event => event.kind === 'hint_opened' && mine(event) && current(event)).length,
    solutionOpened: solutionSeen(history, question),
    attempts: history.attempts.filter(entry => mine(entry) && current(entry)),
    earlierVersionEntries: history.events.filter(entry => mine(entry) && !current(entry)).length + history.attempts.filter(entry => mine(entry) && !current(entry)).length,
  };
}

/** A question marked as equivalent re-tests a base question: it appears only after the base's solution was opened. */
export function visibleBlocks(scene, history) {
  const bases = new Map(scene.blocks.filter(block => block.kind === 'question').map(block => [block.question.question_id, block.question]));
  const figures = new Map(scene.blocks.filter(block => block.kind === 'source_figure').map(block => [block.block_id, block]));
  return scene.blocks.filter(block => {
    const base = block.kind === 'question' ? bases.get(block.question.equivalent_of) : null;
    // a twin of a blocked question (older records still link it) shows at once: its base never opens a solution
    return !block.question?.equivalent_of || (base && (base.blocked || solutionSeen(history, base)));
  }).map(block => {
    // a part that depends on a source figure waits until that figure is confirmed; the independent parts stay usable
    const figure = block.depends_on_figure ? figures.get(block.depends_on_figure) : null;
    if (figure && figure.status !== 'resolved') return { kind: 'pending_source', figure_name: figure.display_name };
    // #68: a question with a detected math error is shown only as blocked, with its reason and without its options or key
    if (block.kind === 'question' && block.question.blocked) return { kind: 'blocked_question', prompt: block.question.prompt, problems: block.question.problems ?? [] };
    return block;
  });
}

/** Scenes a learner can open, in lesson order (Mục order, then the order inside the Mục). A blocked scene is left out. */
export function learnScenes(version) {
  const order = new Map(version.items.map((item, index) => [item.item_id, index]));
  return version.scenes
    .map((scene, index) => ({ scene, index }))
    .filter(({ scene }) => scene.status !== 'blocked' && order.has(scene.item_id))
    .sort((a, b) => order.get(a.scene.item_id) - order.get(b.scene.item_id) || a.index - b.index)
    .map(({ scene }) => scene);
}

/** Where to reopen: the stored position when its scene still exists in this version, otherwise the start. */
export function resolvePosition(scenes, history) {
  const at = scenes.findIndex(scene => scene.scene_id === history.position?.scene_id);
  return at < 0 ? { sceneIndex: 0, stepIndex: 0, lost: Boolean(history.position) } : { sceneIndex: at, stepIndex: history.position.step_index, lost: false };
}

/** The confirmed versions of a lesson, newest first (creation time, then position in the list). A draft is never among them. */
export const confirmedVersions = record => record.versions
  .map((version, at) => ({ version, at }))
  .filter(({ version }) => version.outline_status === 'confirmed')
  .sort((a, b) => String(b.version.created_at).localeCompare(String(a.version.created_at)) || b.at - a.at)
  .map(({ version }) => version);

/** "Bản 2 (mới nhất) · 07/12/2026 09:45": numbered from the oldest confirmed version; the time is when that version was started. */
export function confirmedVersionLabel(record, version) {
  const confirmed = confirmedVersions(record);
  const at = confirmed.findIndex(entry => entry.version_id === version.version_id);
  const when = new Date(version.created_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
  return `Bản ${confirmed.length - at}${at === 0 ? ' (mới nhất)' : ''} · ${when}`;
}

/** The version to learn: `versionId` when it names a confirmed version, otherwise the newest confirmed one; null when there is none. */
export const learnVersion = (record, versionId = null) => {
  const confirmed = confirmedVersions(record);
  return versionId ? confirmed.find(version => version.version_id === versionId) ?? null : confirmed[0] ?? null;
};

// ---- storage ----

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Không mở được kho lịch sử học.'));
  });
}

const isQuota = error => error?.name === 'QuotaExceededError' || /quota/i.test(error?.message ?? '');

export async function loadHistory(lessonId, versionId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(`${lessonId}:${versionId}`);
    tx.oncomplete = () => { db.close(); resolve(request.result ?? emptyHistory(lessonId, versionId)); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('Không đọc được lịch sử học.')); };
  });
}

const mergeById = (stored, mine, idKey, timeKey) => {
  const seen = new Map(stored.map(entry => [entry[idKey], entry]));
  for (const entry of mine) if (!seen.has(entry[idKey])) seen.set(entry[idKey], entry);
  return [...seen.values()].sort((a, b) => String(a[timeKey]).localeCompare(String(b[timeKey])));
};

/** Merges with what is stored in one transaction and resolves to the merged record. Never reports success unless it committed. */
export async function saveHistory(history) {
  let db;
  try { db = await openDatabase(); } catch { throw new HistorySaveError('unavailable', 'Không mở được kho lưu lịch sử học của trình duyệt. Nội dung đang học vẫn còn trên màn hình.'); }
  return new Promise((resolve, reject) => {
    let merged;
    let failure;
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const read = store.get(history.key);
    read.onsuccess = () => {
      const stored = read.result;
      merged = {
        ...history,
        revision: Math.max(stored?.revision ?? 0, history.revision) + 1,
        events: mergeById(stored?.events ?? [], history.events, 'event_id', 'occurred_at'),
        attempts: mergeById(stored?.attempts ?? [], history.attempts, 'attempt_id', 'submitted_at'),
      };
      try { store.put(merged); } catch (error) { failure = error; tx.abort(); }
    };
    tx.oncomplete = () => { db.close(); resolve(merged); };
    tx.onabort = tx.onerror = () => {
      db.close();
      const cause = failure || tx.error;
      reject(isQuota(cause)
        ? new HistorySaveError('quota', 'Bộ nhớ trình duyệt đã đầy nên lịch sử học chưa được lưu. Bạn vẫn học tiếp được; hãy giải phóng dung lượng.')
        : new HistorySaveError('unavailable', 'Không lưu được lịch sử học. Bạn vẫn học tiếp được trên màn hình này.'));
    };
  });
}

/**
 * Backup import (#83): adds what the backup has to the stored history of the same lesson version and never replaces it.
 * Events and attempts merge by id (a second import adds nothing); a position already stored is kept, the backup's is
 * used only when there is none. 'imported' when something was added, else 'same'.
 */
export async function importHistory(imported) {
  const local = await loadHistory(imported.lesson_id, imported.version_id);
  const known = new Set([...local.events.map(entry => entry.event_id), ...local.attempts.map(entry => entry.attempt_id)]);
  const added = imported.events.some(entry => !known.has(entry.event_id)) || imported.attempts.some(entry => !known.has(entry.attempt_id));
  const adoptsPosition = !local.position && Boolean(imported.position);
  if (!added && !adoptsPosition) return 'same';
  await saveHistory({ ...local, position: local.position ?? imported.position, events: imported.events, attempts: imported.attempts });
  return 'imported';
}

/**
 * Đánh giá vs Luyện tập, recomputed from the evidence that is valid NOW (`verifiedKeys` holds `questionId:fingerprint`).
 * Only a verified single-choice question enters the assessment; its first unaided graded attempt on the current version counts.
 * Everything else is practice: attempts are kept, never marked, never in the denominator. No percentage is made up.
 */
export function assessmentSummary(history, scenes, verifiedKeys) {
  const questions = scenes.flatMap(scene => scene.blocks.filter(block => block.kind === 'question').map(block => block.question));
  const verified = questions.filter(question => question.kind === 'single_choice' && !question.blocked && !question.equivalent_of && verifiedKeys.has(`${question.question_id}:${question.question_fingerprint}`));
  let answered = 0;
  let correct = 0;
  for (const question of verified) {
    // only an attempt recorded as graded, made before the solution was opened, counts; a practice-time attempt is never scored later
    const first = history.attempts.find(entry => sameQuestion(entry, question) && !entry.recheck_of && !entry.solution_seen && entry.assessment_at_submission !== 'practice_only');
    if (!first) continue;
    answered += 1;
    if (first.response.option_id === question.answer_option_id) correct += 1;
  }
  const practiceAttempts = history.attempts.filter(entry => !verified.some(question => sameQuestion(entry, question))).length;
  return { verified: verified.length, answered, correct, practiceAttempts };
}


const entryIds = history => [...history.events.map(event => event.event_id), ...history.attempts.map(entry => entry.attempt_id)];

/**
 * The open history and its saves (#69). A change shows at once and saves run one after another. Each save stores
 * the copy as it is when that save starts; what comes back (the store merged with other tabs) is merged INTO the
 * open copy, so a hint, answer or solution recorded while a save was running is never dropped. A failed save keeps
 * everything on screen, reports how many entries are not stored yet, and the next save (or flush) stores them.
 */
export function historyWriter(initial, { save = saveHistory, onChange = () => {}, onStatus = () => {} } = {}) {
  let latest = initial;
  const stored = new Set(entryIds(initial));
  let chain = Promise.resolve();
  const pending = () => entryIds(latest).filter(id => !stored.has(id)).length;
  const flush = () => {
    chain = chain.then(async () => {
      onStatus({ error: null, pending: pending(), saving: true });
      try {
        const saved = await save(latest);
        for (const id of entryIds(saved)) stored.add(id);
        latest = {
          ...latest, revision: Math.max(latest.revision, saved.revision),
          events: mergeById(saved.events, latest.events, 'event_id', 'occurred_at'),
          attempts: mergeById(saved.attempts, latest.attempts, 'attempt_id', 'submitted_at'),
        };
        onChange(latest);
        onStatus({ error: null, pending: pending(), saving: false });
      } catch (error) {
        onStatus({ error, pending: pending(), saving: false });
      }
    });
    return chain;
  };
  const persist = next => { latest = next; onChange(latest); return flush(); };
  return { get current() { return latest; }, persist, change: operation => persist(operation(latest)), flush };
}

// ---- Leaving the page (#85) ----------------------------------------------------------------------------------------
// "Saved" means IndexedDB committed (historyWriter marks an entry stored only after saveHistory resolves). Anything
// else is unsaved, and closing the tab would lose it. The warning is best effort: a sudden tab close, a browser or
// machine crash or the OS reclaiming the tab cannot be stopped, and uncommitted actions are then lost.

export function needsLeaveWarning(status) {
  return Boolean(status?.saving) || (status?.pending ?? 0) > 0;
}

const CONSEQUENCE = 'Nếu đóng tab lúc này, các thao tác chưa lưu sẽ mất; mở lại chỉ thấy phần đã lưu.';

export function saveNotice(status) {
  const pending = status?.pending ?? 0;
  const consequence = needsLeaveWarning(status) ? CONSEQUENCE : '';
  if (status?.saving) return { text: `Lịch sử học: đang lưu… (${pending} thao tác chưa lưu)`, consequence };
  if (status?.error || pending > 0) return { text: `Lịch sử học: ${pending} thao tác chưa lưu`, consequence };
  return { text: 'Lịch sử học: đã lưu', consequence };
}

/** Registers the leave warning while `active`; returns the cleanup. Same pattern as SelfStudyOutline. */
export function leaveGuard(active, target = globalThis) {
  if (!active) return () => {};
  const handler = event => { event.preventDefault(); event.returnValue = ''; };
  target.addEventListener('beforeunload', handler);
  return () => target.removeEventListener('beforeunload', handler);
}
