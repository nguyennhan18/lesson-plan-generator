/**
 * Bài học tự học (T04 #66, hợp đồng T03: docs/architecture/self-study-mvp-t03.md).
 * One record = one Bài học with its LessonVersion list. Pure functions: nothing here touches storage.
 * The old Bài giảng (schema_version 2/3) are a different format and never pass through this module.
 */
import { assertUserImageHashes, checkUserImageBlock, lessonImageBytes, LIMITS, UserImageError } from './userImage.js';

export const SELF_STUDY_FORMAT = 'lessonai-self-study';
export const SELF_STUDY_SCHEMA_VERSION = 1;
export const FINGERPRINT_RULES_VERSION = 1;
export const OUTLINE_STATUSES = ['draft', 'confirmed'];

export class SelfStudyDataError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SelfStudyDataError';
  }
}
const PREFIX = 'Dữ liệu Dàn ý tự học không hợp lệ: ';
const fail = message => { throw new SelfStudyDataError(PREFIX + message); };

const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isFilled = value => typeof value === 'string' && value.trim() !== '';
const isTextList = value => Array.isArray(value) && value.every(entry => typeof entry === 'string');
const clone = value => structuredClone(value);

export function newSelfStudyLesson() {
  const lessonId = newId();
  const version = { version_id: newId(), lesson_id: lessonId, created_at: now(), outline_status: 'draft', items: [], scenes: [] };
  return {
    lesson: { lesson_id: lessonId, revision: 0, title: '', goals: [], prerequisite_notes: [], active_version_id: version.version_id },
    versions: [version],
  };
}

export const activeVersion = record => record.versions.find(version => version.version_id === record.lesson.active_version_id);

function editableDraft(record) {
  const version = activeVersion(record);
  if (!version) throw new SelfStudyDataError('Không tìm thấy phiên bản Dàn ý đang dùng.');
  if (version.outline_status !== 'draft') throw new SelfStudyDataError('Dàn ý đã xác nhận. Chọn "Sửa tiếp" để tạo bản nháp mới trước khi sửa.');
  return version;
}

function withDraft(record, change) {
  const next = clone(record);
  change(editableDraft(next), next);
  return next;
}

const cleanList = list => (list ?? []).map(entry => String(entry).trim()).filter(Boolean);

/** Optional fields may stay empty; a blank duration is dropped rather than forced to 45 minutes. */
export function updateLessonInfo(record, { title, goals, prerequisite_notes, duration_minutes, language }) {
  const next = clone(record);
  const lesson = next.lesson;
  if (title !== undefined) lesson.title = String(title);
  if (goals !== undefined) lesson.goals = cleanList(goals);
  if (prerequisite_notes !== undefined) lesson.prerequisite_notes = cleanList(prerequisite_notes);
  if (language !== undefined) {
    if (String(language).trim()) lesson.language = String(language).trim(); else delete lesson.language;
  }
  if (duration_minutes !== undefined) {
    if (duration_minutes === null || duration_minutes === '') delete lesson.duration_minutes;
    else if (Number.isInteger(duration_minutes) && duration_minutes > 0) lesson.duration_minutes = duration_minutes;
    else throw new SelfStudyDataError('Thời lượng phải là số phút nguyên dương hoặc để trống.');
  }
  return next;
}

export function addOutlineItem(record, { title = '', points = [], item_id = newId() } = {}) {
  return withDraft(record, version => {
    version.items.push({ item_id, title: String(title), points: cleanList(points), source_refs: [], input_fingerprint: '' });
  });
}

export function updateOutlineItem(record, itemId, { title, points }) {
  return withDraft(record, version => {
    const item = version.items.find(entry => entry.item_id === itemId);
    if (!item) throw new SelfStudyDataError('Không tìm thấy Mục cần sửa.');
    if (title !== undefined) item.title = String(title);
    if (points !== undefined) item.points = cleanList(points);
  });
}

export function removeOutlineItem(record, itemId) {
  return withDraft(record, version => {
    if (!version.items.some(entry => entry.item_id === itemId)) throw new SelfStudyDataError('Không tìm thấy Mục cần xóa.');
    version.items = version.items.filter(entry => entry.item_id !== itemId);
    version.scenes = version.scenes.filter(scene => scene.item_id !== itemId);
  });
}

export function moveOutlineItem(record, itemId, toIndex) {
  return withDraft(record, version => {
    const from = version.items.findIndex(entry => entry.item_id === itemId);
    if (from < 0) throw new SelfStudyDataError('Không tìm thấy Mục cần di chuyển.');
    const [item] = version.items.splice(from, 1);
    version.items.splice(Math.max(0, Math.min(toIndex, version.items.length)), 0, item);
  });
}

/**
 * A write brings back the copy it stored. `edits`, the operations made on screen while it was running, go on top of that copy in the same order.
 * One whose target is gone (an AI result took its place) is left out and `refused` says so; '' when every edit is kept.
 */
export function withLateEdits(stored, edits) {
  let record = stored;
  let refused = '';
  for (const edit of edits) {
    try { record = edit(record); } catch (failure) { refused = `Một chỗ vừa sửa lúc đang lưu không giữ được: ${failure.message}`; }
  }
  return { record, refused };
}

/** Why the Dàn ý cannot be confirmed yet, or null. */
export function outlineProblem(version) {
  if (!version.items.length) return 'Dàn ý cần ít nhất một Mục.';
  const blank = version.items.findIndex(item => !isFilled(item.title));
  if (blank >= 0) return `Mục ${blank + 1} chưa có tiêu đề.`;
  return null;
}

export function confirmOutline(record) {
  const next = clone(record);
  const version = editableDraft(next);
  const problem = outlineProblem(version);
  if (problem) throw new SelfStudyDataError(problem);
  version.outline_status = 'confirmed';
  return next;
}

/** A confirmed version stays as it is (Learn may have pinned it); editing continues in a new draft copy. */
export function reopenOutline(record) {
  const next = clone(record);
  const current = activeVersion(next);
  if (!current || current.outline_status !== 'confirmed') throw new SelfStudyDataError('Dàn ý đang là bản nháp, có thể sửa ngay.');
  const draft = { ...clone(current), version_id: newId(), created_at: now(), outline_status: 'draft' };
  next.versions.push(draft);
  next.lesson.active_version_id = draft.version_id;
  return next;
}

// ---- fingerprints (contract: SHA-256 over canonical JSON with a rule version) ----

const canonical = value => JSON.stringify(value, (key, nested) =>
  (isRecord(nested) ? Object.fromEntries(Object.keys(nested).sort().map(name => [name, nested[name]])) : nested));

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Covers the Mục's own content and its sources; its position in the array does not take part. */
export const itemFingerprint = item => sha256Hex(canonical({
  rules: FINGERPRINT_RULES_VERSION, title: item.title, points: item.points, source_refs: item.source_refs,
}));

/** Writes the fingerprint of every Mục; run just before a save so stored values always match content. */
export async function sealFingerprints(record) {
  const next = clone(record);
  for (const version of next.versions) {
    for (const item of version.items) item.input_fingerprint = await itemFingerprint(item);
    for (const scene of version.scenes ?? []) {
      if (!isRecord(scene) || !Array.isArray(scene.blocks) || !scene.blocks.every(isRecord)) continue; // malformed: validation reports it, nothing is sealed over it
      for (const block of scene.blocks) if (block.kind === 'question' && isRecord(block.question)) block.question.question_fingerprint = await questionFingerprint(block.question);
      scene.content_fingerprint = await sceneFingerprint(scene);
      // a confirmation made for other content than what is stored now (edited outside the editor) stops counting, and says so
      if (scene.confirmation && scene.confirmation.content_fingerprint !== scene.content_fingerprint) withdrawConfirmation(scene, 'content_changed');
    }
  }
  return next;
}

/** What a teacher confirmation covers: the scene's title, stage and blocks (questions with their hints), not the evidence or the order. */
export const sceneFingerprint = scene => sha256Hex(canonical({
  rules: FINGERPRINT_RULES_VERSION, title: scene.title, stage: scene.stage,
  blocks: scene.blocks.map(block => (block.kind === 'question' ? { ...block, question: { ...block.question, evidence: undefined, approval_history: undefined } } : block)),
}));

/** Moves the current confirmation into the scene's history with the moment it stopped counting (the server's, for a revocation). */
export function withdrawConfirmation(scene, reason, at = now()) {
  if (!scene.confirmation) return;
  scene.confirmation_history = [...(scene.confirmation_history ?? []), { ...scene.confirmation, revoked_at: at, reason }];
  scene.confirmation = null;
}

/** Why a past confirmation stopped counting, as the history shows it. */
export const WITHDRAWAL_TEXT = {
  content_changed: 'nội dung đã đổi', content_edited: 'nội dung đã đổi', scene_replaced: 'Cảnh được tạo lại',
  revoked_by_teacher: 'giáo viên thu hồi', superseded: 'đã có xác nhận mới thay thế',
};

/** Records in the lesson a revocation the server already wrote (#71): the confirmation moves to history with the server's time. */
export function revokeSceneConfirmation(record, sceneId, revoked) {
  const next = clone(record);
  const scene = findScene(sceneVersion(next), sceneId);
  if (scene.confirmation?.evidence_id !== revoked.evidence_id) throw new SelfStudyDataError('Xác nhận đã thu hồi không còn là xác nhận hiện tại của Cảnh.');
  withdrawConfirmation(scene, 'revoked_by_teacher', revoked.revoked_at);
  return next;
}

/** Same bytes as the server (tasks.fingerprint): prompt, conditions, ordered options, answer and solution; hints take no part. */
export const questionFingerprint = question => sha256Hex(canonical({
  prompt: question.prompt, conditions: question.conditions, options: question.options ?? null,
  answer_option_id: question.answer_option_id ?? null, solution_steps: question.solution_steps,
}));

/** Every stored picture must hash to the SHA-256 written next to it (the structure was checked by normalize). */
export async function assertUserImages(record) {
  try {
    await assertUserImageHashes(record.versions);
  } catch (error) {
    if (error instanceof UserImageError) fail(`ảnh không hợp lệ. ${error.message}`);
    throw error;
  }
}

/** A confirmed Dàn ý whose content no longer matches its fingerprints was changed outside the app. */
export async function assertFingerprints(record) {
  await assertUserImages(record);
  for (const version of record.versions) {
    if (version.outline_status !== 'confirmed') continue;
    for (const item of version.items) {
      if (item.input_fingerprint !== await itemFingerprint(item)) fail(`Mục "${item.title}" của Dàn ý đã xác nhận không khớp dấu vân tay; nội dung bị sửa ngoài ứng dụng.`);
    }
  }
  return record;
}

// ---- validation ----

function normalizeItems(items, where) {
  if (!Array.isArray(items)) fail(`${where}: danh sách Mục (items) phải là một mảng.`);
  const seen = new Set();
  return items.map((item, index) => {
    if (!isRecord(item)) fail(`${where}: Mục ${index + 1} không đúng cấu trúc.`);
    if (!isFilled(item.item_id)) fail(`${where}: Mục ${index + 1} thiếu item_id.`);
    if (seen.has(item.item_id)) fail(`${where}: item_id "${item.item_id}" bị trùng.`);
    seen.add(item.item_id);
    if (typeof item.title !== 'string') fail(`${where}: tiêu đề của Mục ${index + 1} phải là chữ.`);
    if (!isTextList(item.points)) fail(`${where}: các ý (points) của Mục ${index + 1} phải là danh sách chữ.`);
    if (!Array.isArray(item.source_refs)) fail(`${where}: source_refs của Mục ${index + 1} phải là một mảng.`);
    if (typeof item.input_fingerprint !== 'string') fail(`${where}: Mục ${index + 1} thiếu input_fingerprint.`);
    return item;
  });
}

function normalizeVersion(version, lessonId, index) {
  const where = `phiên bản ${index + 1}`;
  if (!isRecord(version)) fail(`${where} không đúng cấu trúc.`);
  if (!isFilled(version.version_id)) fail(`${where} thiếu version_id.`);
  if (version.lesson_id !== lessonId) fail(`${where} thuộc Bài học khác (lesson_id không khớp).`);
  if (!isFilled(version.created_at) || Number.isNaN(Date.parse(version.created_at))) fail(`${where} thiếu thời điểm tạo hợp lệ (created_at).`);
  if (!OUTLINE_STATUSES.includes(version.outline_status)) fail(`${where} có outline_status không hợp lệ.`);
  const items = normalizeItems(version.items, where);
  if (!Array.isArray(version.scenes)) fail(`${where}: scenes phải là một mảng.`);
  const itemIds = new Set(items.map(item => item.item_id));
  const sceneIds = new Set();
  for (const scene of version.scenes) {
    if (!isRecord(scene) || !isFilled(scene.scene_id)) fail(`${where}: có Cảnh thiếu scene_id.`);
    if (sceneIds.has(scene.scene_id)) fail(`${where}: scene_id "${scene.scene_id}" bị trùng.`);
    sceneIds.add(scene.scene_id);
    if (!itemIds.has(scene.item_id)) fail(`${where}: Cảnh "${scene.scene_id}" trỏ tới Mục không tồn tại.`);
    for (const block of Array.isArray(scene.blocks) ? scene.blocks : []) {
      if (!isRecord(block) || block.kind !== 'user_image') continue;
      try {
        checkUserImageBlock(block);
      } catch (error) {
        if (error instanceof UserImageError) fail(`${where}: Cảnh "${scene.scene_id}" có ảnh không hợp lệ. ${error.message}`);
        throw error;
      }
    }
  }
  if (version.outline_status === 'confirmed') {
    const problem = outlineProblem({ items });
    if (problem) fail(`${where} đã xác nhận nhưng ${problem.charAt(0).toLowerCase()}${problem.slice(1)}`);
    if (items.some(item => !isFilled(item.input_fingerprint))) fail(`${where} đã xác nhận nhưng thiếu dấu vân tay của Mục.`);
  }
  return { ...version, items };
}

/** Structure check for one Bài học record; throws SelfStudyDataError. Returns a copy, unknown fields kept. */
export function normalizeSelfStudyLesson(input) {
  if (!isRecord(input) || !isRecord(input.lesson) || !Array.isArray(input.versions)) fail('tệp không chứa một Bài học tự học.');
  const { lesson, versions } = clone(input);
  if (!isFilled(lesson.lesson_id)) fail('thiếu lesson_id.');
  if (!Number.isInteger(lesson.revision) || lesson.revision < 0) fail('revision phải là số nguyên không âm.');
  if (typeof lesson.title !== 'string') fail('tiêu đề Bài học (title) phải là chữ.');
  if (!isTextList(lesson.goals)) fail('mục tiêu (goals) phải là danh sách chữ.');
  if (!isTextList(lesson.prerequisite_notes)) fail('kiến thức đầu vào (prerequisite_notes) phải là danh sách chữ.');
  if (lesson.duration_minutes != null && !(Number.isInteger(lesson.duration_minutes) && lesson.duration_minutes > 0)) fail('thời lượng (duration_minutes) phải là số nguyên dương.');
  if (lesson.language != null && typeof lesson.language !== 'string') fail('ngôn ngữ (language) phải là chữ.');
  if (!versions.length) fail('Bài học cần ít nhất một phiên bản.');
  const normalized = versions.map((version, index) => normalizeVersion(version, lesson.lesson_id, index));
  const versionIds = new Set();
  for (const version of normalized) {
    if (versionIds.has(version.version_id)) fail(`version_id "${version.version_id}" bị trùng.`);
    versionIds.add(version.version_id);
  }
  if (!versionIds.has(lesson.active_version_id)) fail('active_version_id trỏ tới phiên bản không tồn tại.');
  if (lessonImageBytes(normalized) > LIMITS.maxLessonBytes) fail('tổng ảnh của Bài học (mọi lần xuất hiện, mọi phiên bản) vượt giới hạn 8 MiB.');
  return { lesson, versions: normalized };
}

export const sameContent = (a, b) => canonical(a) === canonical(b);

// ---- backup bundle (contract: format "lessonai-self-study", schema_version 1) ----

/** T04 fills lessons and lesson_versions; the other collections stay empty until their tickets land. */
export function buildSelfStudyBackup(records) {
  return {
    format: SELF_STUDY_FORMAT,
    schema_version: SELF_STUDY_SCHEMA_VERSION,
    courses: [],
    lessons: records.map(record => clone(record.lesson)),
    lesson_versions: records.flatMap(record => clone(record.versions)),
    progress: [],
    attempts: [],
    sources: [],
    assets: [],
  };
}

/**
 * Text of a backup file → Bài học records, or a SelfStudyDataError. Everything is checked here, before
 * any write: format, version, duplicate IDs and links. Fingerprints are checked by the caller (async).
 */
export function parseSelfStudyBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SelfStudyDataError('Tệp không phải JSON hợp lệ.');
  }
  if (!isRecord(data) || data.format !== SELF_STUDY_FORMAT) {
    throw new SelfStudyDataError(`Tệp không đúng định dạng sao lưu "${SELF_STUDY_FORMAT}".`);
  }
  if (data.schema_version !== SELF_STUDY_SCHEMA_VERSION) {
    throw new SelfStudyDataError(`Phiên bản sao lưu chưa hỗ trợ: tệp ghi ${JSON.stringify(data.schema_version)}, ứng dụng đọc được bản ${SELF_STUDY_SCHEMA_VERSION}.`);
  }
  if (!Array.isArray(data.lessons) || !Array.isArray(data.lesson_versions)) fail('thiếu danh sách lessons hoặc lesson_versions.');
  const lessons = new Map();
  for (const lesson of data.lessons) {
    if (!isRecord(lesson) || !isFilled(lesson.lesson_id)) fail('có Bài học thiếu lesson_id.');
    if (lessons.has(lesson.lesson_id)) fail(`lesson_id "${lesson.lesson_id}" bị trùng.`);
    lessons.set(lesson.lesson_id, []);
  }
  const versionIds = new Set();
  for (const version of data.lesson_versions) {
    if (!isRecord(version) || !isFilled(version.version_id)) fail('có phiên bản thiếu version_id.');
    if (versionIds.has(version.version_id)) fail(`version_id "${version.version_id}" bị trùng.`);
    versionIds.add(version.version_id);
    if (!lessons.has(version.lesson_id)) fail(`liên kết hỏng: phiên bản "${version.version_id}" trỏ tới Bài học không tồn tại.`);
    lessons.get(version.lesson_id).push(version);
  }
  return data.lessons.map(lesson => normalizeSelfStudyLesson({ lesson, versions: lessons.get(lesson.lesson_id) }));
}

/** Replaces the draft's Mục with `items` (e.g. an applied AI result). Scenes of vanished Mục go with them. */
export function setOutlineItems(record, items) {
  return withDraft(record, version => {
    items.forEach((item, index) => {
      if (!isFilled(item?.title)) throw new SelfStudyDataError(`Mục ${index + 1} của kết quả chưa có tiêu đề.`);
    });
    version.items = items.map(item => ({
      item_id: item.item_id || newId(), title: String(item.title).trim(), points: cleanList(item.points),
      source_refs: Array.isArray(item.source_refs) ? clone(item.source_refs) : [], input_fingerprint: '',
    }));
    const kept = new Set(version.items.map(item => item.item_id));
    version.scenes = version.scenes.filter(scene => kept.has(scene.item_id));
  });
}

/** Adds AI Mục after the ones in the draft, leaving every existing Mục exactly as it is (even one without a title yet). */
export function appendOutlineItems(record, items) {
  return withDraft(record, version => {
    items.forEach((item, index) => {
      if (!isFilled(item?.title)) throw new SelfStudyDataError(`Mục ${index + 1} của kết quả AI chưa có tiêu đề.`);
    });
    version.items = [...version.items, ...items.map(item => ({
      item_id: newId(), title: String(item.title).trim(), points: cleanList(item.points),
      source_refs: Array.isArray(item.source_refs) ? clone(item.source_refs) : [], input_fingerprint: '',
    }))];
  });
}

// ---- sources of a Mục (W9, B3) ----
// Only a draft changes. A confirmed Dàn ý stays as it is (Learn may have pinned it); "Sửa tiếp" makes the draft. Nothing here touches a Cảnh,
// its confirmations or the learning history: the Cảnh were built from the facts that were current then and keep saying so.

function findDraftItem(version, itemId, what) {
  const item = version.items.find(entry => entry.item_id === itemId);
  if (!item) throw new SelfStudyDataError(`Không tìm thấy Mục cần ${what}.`);
  return item;
}

/** "Gỡ nguồn khỏi Mục": empties `source_refs` of that one Mục and of no other. */
export function removeItemSources(record, itemId) {
  return withDraft(record, version => { findDraftItem(version, itemId, 'gỡ nguồn').source_refs = []; });
}

/** A fact the person may accept for a Mục: the server's own shape, and reconciled (clear text or a resolved figure). */
function newFactProblem(fact) {
  const text = key => typeof fact?.[key] === 'string';
  if (!isRecord(fact) || !['fact_id', 'source_id', 'original_sha256', 'kind'].every(key => text(key) && fact[key] !== '') || !text('text') || !(fact.locator === null || isRecord(fact.locator))) {
    return 'Dữ kiện mới không hợp lệ.';
  }
  return fact.status === 'clear' || fact.status === 'resolved' ? null : 'Dữ kiện mới chưa đối chiếu nên không dùng được.';
}

/**
 * What the person decided about the facts of one Mục: `{ fact_id, action: 'accept', fact }` swaps the old fact for the server's new one
 * (in place), `{ fact_id, action: 'drop' }` removes it. A fact with no decision stays exactly as it is. Nothing is decided here: every
 * decision comes from the person, and the whole call is refused when any one of them is not valid.
 */
export function applyFactDecisions(record, itemId, decisions) {
  return withDraft(record, version => {
    const item = findDraftItem(version, itemId, 'cập nhật nguồn');
    const decided = new Map();
    for (const decision of decisions) {
      if (!isRecord(decision) || !['accept', 'drop'].includes(decision.action)) throw new SelfStudyDataError('Quyết định về dữ kiện không hợp lệ.');
      if (!item.source_refs.some(ref => ref?.fact_id === decision.fact_id)) throw new SelfStudyDataError('Dữ kiện được chọn không có trong Mục.');
      if (decided.has(decision.fact_id)) throw new SelfStudyDataError('Mỗi dữ kiện chỉ có một quyết định.');
      if (decision.action === 'accept') {
        if (!decision.fact) throw new SelfStudyDataError('Quyết định chấp nhận thiếu dữ kiện mới.');
        const problem = newFactProblem(decision.fact);
        if (problem) throw new SelfStudyDataError(problem);
      }
      decided.set(decision.fact_id, decision);
    }
    const refs = [];
    for (const ref of item.source_refs) {
      const decision = decided.get(ref?.fact_id);
      if (!decision) refs.push(ref);
      else if (decision.action === 'accept') refs.push(clone(decision.fact));
    }
    const ids = refs.map(ref => ref?.fact_id).filter(Boolean);
    if (new Set(ids).size !== ids.length) throw new SelfStudyDataError('Sau khi cập nhật có hai dữ kiện trùng mã; mỗi dữ kiện chỉ được ghi một lần trong Mục.');
    item.source_refs = refs;
  });
}

/** What replacing a Cảnh costs: its teacher confirmation and the teacher approvals of its answers move to history (revoked). */
export function sceneReplacementImpact(scene) {
  const approvedAnswers = (scene.blocks ?? []).filter(block => block.kind === 'question')
    .reduce((total, block) => total + (block.question?.evidence ?? []).filter(entry => entry.kind === 'teacher_confirmation').length, 0);
  return { confirmation: Boolean(scene.confirmation), approvedAnswers };
}

/** The Cảnh that rest on a Mục, for saying plainly that changing the Mục's sources changes none of them (only "Tạo lại" replaces one). */
export function itemSceneImpact(record, itemId) {
  const scenes = (activeVersion(record)?.scenes ?? []).filter(scene => scene.item_id === itemId);
  return {
    scenes: scenes.length,
    confirmed: scenes.filter(scene => scene.confirmation).map(scene => ({ scene_id: scene.scene_id, title: scene.title })),
    approvedAnswers: scenes.reduce((total, scene) => total + sceneReplacementImpact(scene).approvedAnswers, 0),
  };
}

/** What a change of a Mục's sources did and did not touch, in the person's words (W9/AC5). `what` opens the sentence ("Đã cập nhật dữ kiện của"). */
export function sourceChangeNotice(record, itemId, what) {
  const number = activeVersion(record).items.findIndex(entry => entry.item_id === itemId) + 1;
  const impact = itemSceneImpact(record, itemId);
  const own = impact.scenes
    ? ` Mục này có ${impact.scenes} Cảnh${impact.confirmed.length ? `, trong đó ${impact.confirmed.length} Cảnh đã xác nhận chuyên môn` : ''}${impact.approvedAnswers ? ` và ${impact.approvedAnswers} đáp án giáo viên đã duyệt` : ''}: chúng được dựng từ dữ kiện cũ nên vẫn nguyên như cũ. Chỉ «Tạo lại» một Cảnh mới thay Cảnh đó, và khi đó xác nhận chuyên môn của Cảnh bị thu hồi (còn trong lịch sử duyệt).`
    : '';
  return `${what} Mục ${number}; nguồn và dấu vân tay của Mục được ghi vào kho cùng một lần. Cảnh, lịch sử học và xác nhận chuyên môn đã có giữ nguyên nội dung.${own} Xác nhận lại Dàn ý để dựng Cảnh từ dữ kiện này; bản Dàn ý đã xác nhận trước đó vẫn còn nguyên.`;
}

// ---- scenes (T06 #68) ----

export const SCENE_STAGES = ['visual', 'definition', 'example', 'practice', 'application', 'advanced'];
const stageRank = stage => { const at = SCENE_STAGES.indexOf(stage); return at < 0 ? SCENE_STAGES.length : at; };

export function sceneVersion(record) {
  const version = activeVersion(record);
  if (!version) throw new SelfStudyDataError('Không tìm thấy phiên bản Bài học đang dùng.');
  return version;
}

export function findScene(version, sceneId) {
  const scene = version.scenes.find(entry => entry.scene_id === sceneId);
  if (!scene) throw new SelfStudyDataError('Không tìm thấy Cảnh.');
  return scene;
}

/**
 * Stores the scenes an AI step returned for one Mục. New scenes go to the end of that Mục's scenes in the
 * default learning order (a stable sort by stage); scenes already there, and the order the teacher chose,
 * are never touched. With `replaceSceneId` the one scene is replaced in place; a scene the teacher edited
 * (origin "manual") is kept unless `force` says the teacher chose to replace it.
 */
export function applyGeneratedScenes(record, itemId, scenes, { replaceSceneId = null, force = false, asCopy = false } = {}) {
  const next = clone(record);
  const version = sceneVersion(next);
  if (!version.items.some(item => item.item_id === itemId)) throw new SelfStudyDataError('Mục của kết quả không còn trong Dàn ý nên chưa áp dụng.');
  for (const scene of scenes) if (!isRecord(scene) || scene.item_id !== itemId || !isFilled(scene.scene_id)) throw new SelfStudyDataError('Kết quả Cảnh không khớp Mục đã yêu cầu.');
  if (replaceSceneId) {
    const at = version.scenes.findIndex(entry => entry.scene_id === replaceSceneId);
    if (at < 0) throw new SelfStudyDataError('Cảnh cần thay không còn tồn tại.');
    if (version.scenes[at].origin === 'manual' && !force) throw new SelfStudyDataError('Cảnh này đã được sửa tay nên không bị thay. Chọn thay thế rõ ràng nếu muốn.');
    if (scenes.length !== 1) throw new SelfStudyDataError('Cần đúng một Cảnh để thay.');
    const old = version.scenes[at];
    withdrawConfirmation(old, 'scene_replaced'); // the approval belonged to the text that is being replaced; its history stays
    version.scenes[at] = { ...scenes[0], scene_id: replaceSceneId, confirmation_history: old.confirmation_history ?? [] };
    return next;
  }
  const known = new Set(version.scenes.map(scene => scene.scene_id));
  // asCopy: a regenerated scene kept beside the one it was meant to replace gets its own id instead of being dropped
  const fresh = (asCopy ? scenes.map(scene => (known.has(scene.scene_id) ? { ...scene, scene_id: newId() } : scene)) : scenes.filter(scene => !known.has(scene.scene_id)))
    .sort((a, b) => stageRank(a.stage) - stageRank(b.stage));
  if (!fresh.length) throw new SelfStudyDataError('Kết quả không có Cảnh mới để thêm nên chưa áp dụng.');
  const last = version.scenes.reduce((index, scene, at) => (scene.item_id === itemId ? at : index), -1);
  version.scenes.splice(last < 0 ? version.scenes.length : last + 1, 0, ...fresh);
  return next;
}

/** A hand edit keeps the scene (origin "manual"), drops any confirmation tied to the old content and asks for a re-check. */
export function updateScene(record, sceneId, { title, texts, narrations }) {
  const next = clone(record);
  const scene = findScene(sceneVersion(next), sceneId);
  if (title !== undefined) scene.title = String(title);
  if (texts) {
    let at = 0;
    for (const block of scene.blocks) if (block.kind === 'text' && at < texts.length) block.text = String(texts[at++]);
  }
  if (narrations) { // one entry per block; only a block that already has a Lời giảng is edited (an empty one stays, and Learn hides it)
    scene.blocks.forEach((block, at) => { if (typeof block.narration === 'string' && typeof narrations[at] === 'string') block.narration = narrations[at]; });
  }
  scene.origin = 'manual';
  withdrawConfirmation(scene, 'content_edited');
  if (scene.status !== 'blocked') scene.status = 'needs_review';
  scene.problems = [...(scene.problems ?? []).filter(text => text !== 'Đã sửa tay, chưa kiểm lại.'), 'Đã sửa tay, chưa kiểm lại.'];
  return next;
}

/** Moves a scene inside its Mục. Manual order is final: nothing re-applies the default order later. */
export function moveScene(record, sceneId, delta) {
  const next = clone(record);
  const version = sceneVersion(next);
  const scene = findScene(version, sceneId);
  const mates = version.scenes.filter(entry => entry.item_id === scene.item_id);
  const from = mates.indexOf(scene);
  const target = mates[from + delta];
  if (!target) return next;
  const a = version.scenes.indexOf(scene);
  const b = version.scenes.indexOf(target);
  [version.scenes[a], version.scenes[b]] = [version.scenes[b], version.scenes[a]];
  return next;
}

export function removeScene(record, sceneId) {
  const next = clone(record);
  const version = sceneVersion(next);
  findScene(version, sceneId);
  version.scenes = version.scenes.filter(scene => scene.scene_id !== sceneId);
  return next;
}

/**
 * Edits the prompt and/or the answer key of one question; a question the math gate blocked stays blocked. Its machine proof is withdrawn at once and is not
 * restored by editing back: the question has to be verified again as a new version (the fingerprint is
 * recomputed when the record is saved, so history and evidence of the old text stay with the old text).
 */
export function updateQuestion(record, sceneId, questionId, { prompt, answer_option_id }) {
  const next = clone(record);
  const scene = findScene(sceneVersion(next), sceneId);
  const block = scene.blocks.find(entry => entry.kind === 'question' && entry.question.question_id === questionId);
  if (!block) throw new SelfStudyDataError('Không tìm thấy câu hỏi.');
  const question = block.question;
  if (prompt !== undefined) {
    if (!isFilled(prompt)) throw new SelfStudyDataError('Đề câu hỏi không được để trống.');
    question.prompt = String(prompt);
  }
  if (answer_option_id !== undefined) {
    if (question.kind !== 'single_choice' || !question.options.some(option => option.option_id === answer_option_id)) throw new SelfStudyDataError('Đáp án phải là một trong bốn phương án.');
    question.answer_option_id = answer_option_id;
  }
  withdrawQuestionApproval(question, 'content_edited');
  question.evidence = [];
  // B2: a hand edit never lifts the block, nor drops its reasons (question or Cảnh level). Only the server's gate can
  // clear it, on a new question the gate has proven (regenerate the Cảnh); the client has no path that removes it.
  scene.origin = 'manual';
  withdrawConfirmation(scene, 'content_edited');
  if (scene.status !== 'blocked') scene.status = 'needs_review';
  scene.problems = [...(scene.problems ?? []).filter(text => text !== 'Đã sửa tay, chưa kiểm lại.'), 'Đã sửa tay, chưa kiểm lại.'];
  return next;
}

/** True while any question of the Cảnh is blocked by the math gate. */
export const hasBlockedQuestion = scene => (scene.blocks ?? []).some(block => block.kind === 'question' && block.question?.blocked);

const MANUAL_NOTE = 'Đã sửa tay, chưa kiểm lại.';

const findQuestion = (scene, questionId) => {
  const block = scene.blocks.find(entry => entry.kind === 'question' && entry.question.question_id === questionId);
  if (!block) throw new SelfStudyDataError('Không tìm thấy câu hỏi.');
  return block.question;
};

/** Moves a teacher approval of the answer out of the evidence into the question's own history (#70/#71). */
function withdrawQuestionApproval(question, reason, at = now()) {
  const approvals = (question.evidence ?? []).filter(entry => entry.kind === 'teacher_confirmation');
  if (!approvals.length) return;
  question.approval_history = [...(question.approval_history ?? []),
    ...approvals.map(entry => ({ evidence_id: entry.evidence_id, signer_key_id: entry.signer_key_id, confirmed_at: entry.issued_at, revoked_at: at, reason }))];
  question.evidence = question.evidence.filter(entry => entry.kind !== 'teacher_confirmation');
}

/**
 * Stores a teacher approval of one question version (the server signed scope "question" for its fingerprint) as
 * evidence; Learn counts it only after the server re-checks the signature. Machine evidence is kept beside it.
 */
export function approveQuestion(record, sceneId, questionId, signed) {
  const next = clone(record);
  const question = findQuestion(findScene(sceneVersion(next), sceneId), questionId);
  if (question.blocked) throw new SelfStudyDataError('Câu bị chặn vì lỗi Toán đã phát hiện nên không duyệt được.');
  if (question.kind !== 'single_choice') throw new SelfStudyDataError('Chỉ duyệt đáp án của câu trắc nghiệm.');
  if (!isFilled(question.question_fingerprint) || signed.content_fingerprint !== question.question_fingerprint) throw new SelfStudyDataError('Câu hỏi đã đổi sau khi gửi duyệt; hãy lưu rồi duyệt lại.');
  withdrawQuestionApproval(question, 'superseded');
  question.evidence = [...(question.evidence ?? []), {
    evidence_id: signed.evidence_id, question_id: questionId, question_fingerprint: question.question_fingerprint,
    issued_at: new Date(signed.confirmed_at * 1000).toISOString(), kind: 'teacher_confirmation', signer_key_id: signed.signer_key_id, signature: signed.token,
  }];
  return next;
}

/** Records in the lesson a revocation of the answer approval that the server already wrote. */
export function revokeQuestionApproval(record, sceneId, questionId, revoked) {
  const next = clone(record);
  const question = findQuestion(findScene(sceneVersion(next), sceneId), questionId);
  if (!(question.evidence ?? []).some(entry => entry.evidence_id === revoked.evidence_id)) throw new SelfStudyDataError('Duyệt đã thu hồi không còn là duyệt hiện tại của câu.');
  withdrawQuestionApproval(question, 'revoked_by_teacher', revoked.revoked_at);
  return next;
}

/**
 * Stores a teacher confirmation the server signed for this scene's saved content. Refuses a blocked scene and any
 * content that changed after the fingerprint was sealed. The teacher's act clears only the "edited by hand" note.
 */
export function confirmScene(record, sceneId, signed) {
  const next = clone(record);
  const scene = findScene(sceneVersion(next), sceneId);
  if (scene.status === 'blocked') throw new SelfStudyDataError('Cảnh bị chặn vì lỗi đã phát hiện nên chưa thể xác nhận chuyên môn.');
  if (hasBlockedQuestion(scene)) throw new SelfStudyDataError('Cảnh còn câu bị chặn vì lỗi Toán đã phát hiện nên chưa thể xác nhận chuyên môn; hãy tạo lại Cảnh này.');
  if (!isFilled(scene.content_fingerprint)) throw new SelfStudyDataError('Hãy lưu Bài học trước khi xác nhận chuyên môn.');
  if (signed.content_fingerprint !== scene.content_fingerprint) throw new SelfStudyDataError('Nội dung Cảnh đã đổi sau khi gửi xác nhận; hãy lưu rồi xác nhận lại.');
  withdrawConfirmation(scene, 'superseded'); // one that no longer counts (revoked, key removed) stays in history
  scene.confirmation = {
    evidence_id: signed.evidence_id, token: signed.token, signer_key_id: signed.signer_key_id,
    confirmed_at: new Date(signed.confirmed_at * 1000).toISOString(), content_fingerprint: scene.content_fingerprint, version_id: record.lesson.active_version_id,
  };
  scene.problems = (scene.problems ?? []).filter(text => text !== MANUAL_NOTE);
  if (scene.status === 'needs_review' && scene.problems.length === 0) scene.status = 'ready';
  return next;
}

/** Review state apart from origin: none | confirmed | revoked (the last confirmation was withdrawn, with when and why). */
export function reviewState(scene) {
  if (scene.confirmation) return { state: 'confirmed', at: scene.confirmation.confirmed_at };
  const last = (scene.confirmation_history ?? []).at(-1);
  return last ? { state: 'revoked', at: last.revoked_at, confirmedAt: last.confirmed_at, reason: last.reason } : { state: 'none' };
}
