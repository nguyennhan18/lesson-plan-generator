/**
 * AI results reaching a Bài học (#78, T03 receipt contract, ADR 0016).
 *
 * Stale results: a finished step answers the input the task was built from. When the lesson moved on since
 * (a Mục edited under the same ID, a Mục gone, a draft that already holds hand-written Mục), the result is
 * held as "Cần xem lại" with reasons; nothing hand-edited is overwritten and only what still matches applies.
 *
 * Lost receipts: the content and the mark "applied result X" go into the same record, so they are written by
 * the same IndexedDB transaction. If the receipt never reached the server, reopening finds the mark and sends
 * only the receipt: no second insert, no second provider call.
 */
import { SelfStudyDataError, activeVersion, appendOutlineItems } from './selfStudy.js';
import { applyCompletedStep, assertStepKind, sendReceipt } from '../api/selfStudyApi.js';

const APPLIED_KEEP = 500;

export class StaleResultError extends SelfStudyDataError {
  constructor(reasons) {
    super(`Cần xem lại: ${reasons.join(' ')}`);
    this.name = 'StaleResultError';
    this.reasons = reasons;
  }
}

export const appliedResult = (record, resultId) => (record.lesson.applied_results ?? []).find(entry => entry.result_id === resultId) ?? null;

/** The mark travels inside the record, so whoever saves the content saves the mark in the same transaction. */
export function markApplied(record, { task_id, step_id, result_id, input_fingerprint }) {
  const next = structuredClone(record);
  const kept = (next.lesson.applied_results ?? []).filter(entry => entry.result_id !== result_id);
  next.lesson.applied_results = [...kept, { task_id, step_id, result_id, input_fingerprint, applied_at: new Date().toISOString() }].slice(-APPLIED_KEEP);
  return next;
}

const sameList = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Why a finished `scenes` step no longer fits the lesson as it is now; [] when it still matches. */
export function scenesStepDrift(record, target, step) {
  const version = activeVersion(record);
  if (!version) return ['Không tìm thấy phiên bản Bài học đang dùng.'];
  if (version.outline_status !== 'confirmed') return ['Dàn ý đang là bản nháp; xác nhận Dàn ý rồi áp dụng.'];
  const item = version.items.find(entry => entry.item_id === step.item_id);
  if (!item) return ['Mục của kết quả không còn trong Dàn ý.'];
  const reasons = [];
  const sent = target?.items?.find(entry => entry.item_id === step.item_id);
  if (sent && (sent.title !== item.title || !sameList(sent.points, item.points))) {
    reasons.push(`Mục "${item.title || sent.title}" đã sửa sau khi gửi yêu cầu.`);
  }
  if (sent?.scene_id && !version.scenes.some(scene => scene.scene_id === sent.scene_id)) reasons.push('Cảnh cần tạo lại không còn tồn tại.');
  return reasons;
}

/** An AI Dàn ý replaces the draft's Mục: a draft that already has Mục (maybe written by hand) needs a decision. */
export function outlineDrift(record) {
  const version = activeVersion(record);
  if (!version) return ['Không tìm thấy phiên bản Bài học đang dùng.'];
  if (version.outline_status !== 'draft') return ['Dàn ý đã xác nhận; bấm "Sửa tiếp" trước khi áp dụng.'];
  return version.items.length ? [`Dàn ý nháp đã có ${version.items.length} Mục, có thể đã sửa tay.`] : [];
}

const titleKey = title => String(title ?? '').trim().toLocaleLowerCase('vi');

/** Keeps every Mục already in the draft as it is and adds only the AI Mục whose title is not there yet. */
export function mergeOutlineItems(record, items) {
  const current = activeVersion(record).items;
  const known = new Set(current.map(item => titleKey(item.title)));
  const fresh = items.filter(item => !known.has(titleKey(item.title)));
  return appendOutlineItems(record, fresh);
}

/**
 * Delivers one finished step into a record: 'receipt_only' when the record already carries its mark,
 * else build(payload, record) -> next record (throw to refuse), saved together with the mark, then the receipt.
 * `record` may be a function returning the latest record (or a promise of it, when a write has to finish first): the
 * result is fetched first, and edits made meanwhile must not be overwritten by an older copy. `expectedKind`
 * ('outline' | 'scenes') must be the step's own kind.
 */
export async function deliverStep(task, step, record, build, save, expectedKind) {
  assertStepKind(step, expectedKind);
  const latest = typeof record === 'function' ? record : () => record;
  if (appliedResult(await latest(), step.result_id)) {
    await sendReceipt(task.task_id, step.result_id, 'applied', step.input_fingerprint);
    return 'receipt_only';
  }
  await applyCompletedStep(task, step, async payload => {
    const meta = { task_id: task.task_id, step_id: step.step_id, result_id: step.result_id, input_fingerprint: step.input_fingerprint };
    const current = await latest();
    if (appliedResult(current, step.result_id)) return; // another path wrote it while the result was in flight
    await save(markApplied(build(payload, current), meta));
  }, expectedKind);
  return 'applied';
}

/** On reopen: steps of this lesson that were written but whose receipt was lost get only their receipt. */
export async function resendReceipts(task, record) {
  const sent = [];
  for (const step of task.steps) {
    if (step.lesson_id !== record.lesson.lesson_id || !step.result_id || !appliedResult(record, step.result_id)) continue;
    try {
      await sendReceipt(task.task_id, step.result_id, 'applied', step.input_fingerprint);
      sent.push(step.step_id);
    } catch (failure) {
      if (failure.code === 'network_error') continue; // tried again on the next open
      throw failure;
    }
  }
  return sent;
}
