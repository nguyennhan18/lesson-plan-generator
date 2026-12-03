/**
 * Scope of one generation run over several Bài học (T12 #74). No new engine: the same `scenes` targets the
 * single-lesson panel sends, one per lesson, in one task, so the cap, checkpoints and takeover are the ones from T05.
 */
import { scenesTarget } from '../api/selfStudyApi.js';
import { activeVersion, applyGeneratedScenes, SelfStudyDataError } from './selfStudy.js';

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

/** Puts one finished Mục into its own lesson, only while that lesson still has the Dàn ý the run was built from. */
export function applyStepToRecord(record, step, target, scenes) {
  if (record.lesson.active_version_id !== target.outline_version_id) {
    throw new SelfStudyDataError('Dàn ý của Bài học đã đổi sau khi tạo nên kết quả này không được áp dụng.');
  }
  return applyGeneratedScenes(record, step.item_id, scenes);
}
