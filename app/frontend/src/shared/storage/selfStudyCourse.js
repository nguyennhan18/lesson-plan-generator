/**
 * Scope of one generation run over several Bài học (T12 #74). No new engine: the same `scenes` targets the
 * single-lesson panel sends, one per lesson, in one task, so the cap, checkpoints and takeover are the ones from T05.
 */
import { scenesTarget } from '../api/selfStudyApi.js';
import { activeVersion, applyGeneratedScenes } from './selfStudy.js';
import { deliverStep, scenesStepDrift, StaleResultError } from './selfStudyResults.js';
import { loadSelfStudyLesson, saveSelfStudyLesson } from './selfStudyStore.js';

/** Lessons whose Dàn ý is confirmed can have scenes built; the rest are listed with the reason, never silently dropped. */
export function courseCandidates(records) {
  return records.map(record => {
    const version = activeVersion(record);
    const ready = version?.outline_status === 'confirmed' && version.items.length > 0;
    return { record, lessonId: record.lesson.lesson_id, title: record.lesson.title || 'Bài học chưa đặt tên', ready, reason: ready ? null : 'Dàn ý chưa xác nhận' };
  });
}

export const courseTargets = records => records.map(record => {
  const version = activeVersion(record);
  return scenesTarget({ lessonId: record.lesson.lesson_id, outlineVersionId: version.version_id, items: version.items });
});

/** Per lesson: how many steps are done and which Mục are still not created (what to name when a run pauses). */
export function courseProgress(task, titles) {
  const byLesson = new Map();
  for (const step of task.steps) {
    const entry = byLesson.get(step.lesson_id) ?? { lessonId: step.lesson_id, title: titles[step.lesson_id]?.title ?? 'Bài học', total: 0, done: 0, pending: [] };
    entry.total += 1;
    if (step.state === 'completed') entry.done += 1;
    else entry.pending.push({ itemId: step.item_id, title: titles[step.lesson_id]?.items?.[step.item_id] ?? 'Mục', state: step.state });
    byLesson.set(step.lesson_id, entry);
  }
  return [...byLesson.values()];
}

/**
 * Puts one finished Mục into its own lesson, only while that Mục still has the content the run was built from (#78).
 * A Dàn ý reconfirmed without changes still matches; an edited or removed Mục raises StaleResultError (Cần xem lại).
 */
export function applyStepToRecord(record, step, target, scenes) {
  const reasons = scenesStepDrift(record, target, step);
  if (reasons.length) throw new StaleResultError(reasons);
  return applyGeneratedScenes(record, step.item_id, scenes);
}

/** One lesson at a time, read fresh from the store: a failure leaves the other lessons' results on the server. */
export async function applyCourseStep(task, step) {
  const record = await loadSelfStudyLesson(step.lesson_id);
  const target = task.targets.find(entry => entry.kind === 'scenes' && entry.lesson_id === step.lesson_id);
  return deliverStep(task, step, record, scenes => applyStepToRecord(record, step, target, scenes), saveSelfStudyLesson);
}
