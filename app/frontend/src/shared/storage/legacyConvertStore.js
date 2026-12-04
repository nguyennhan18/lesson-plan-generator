/**
 * Reads one Bài giảng (v3) or legacy project (v2) from `lessonai-projects` and writes a NEW Bài học tự học into
 * `lessonai-self-study` (T13 #75). The old store is only ever read: no write, no upgrade, no delete.
 */
import { buildSelfStudyBackup } from './selfStudy.js';
import { saveSelfStudyLesson } from './selfStudyStore.js';
import { convertLegacyProjectToV3, loadLesson } from './lessonProject.js';
import { loadProject } from './projectStore.js';
import { collectV2Images, convertLessonToSelfStudy } from './legacyLesson.js';

/** Builds the converted record and its report without saving anything (a preview the person can read first). */
export async function previewConversion({ projectId, legacy = false }) {
  let lesson;
  let notices = [];
  let options = {};
  if (legacy) {
    // In memory only: the v2 record stays as it is. Every deck slide gets a stable id first so each raster field of the
    // old slide (which `convertLegacyProjectToV3` drops, and whose order it changes) can be put back on its own Cảnh (#75).
    const original = await loadProject(projectId);
    const withIds = structuredClone(original);
    const slideIds = (withIds.deck?.slides ?? []).map((slide, at) => { slide.slide_id ||= `v2-slide-${at + 1}`; return slide.slide_id; });
    const converted = convertLegacyProjectToV3(withIds);
    lesson = converted.lesson;
    notices = [converted.noticeMessage];
    options = { v2Images: collectV2Images(withIds, slideIds), v2ProjectId: original.project_id };
  } else {
    lesson = await loadLesson(projectId);
  }
  const { record, report } = await convertLessonToSelfStudy(lesson, options);
  return { record, report: { ...report, notices } };
}

/** Saves the previewed copy as a new Bài học and returns it with the JSON backup of exactly what was saved. */
export async function saveConversion(preview) {
  const saved = await saveSelfStudyLesson(preview.record); // quota / unavailable errors propagate; the preview stays usable
  return { saved, backup: JSON.stringify(buildSelfStudyBackup([saved]), null, 2) };
}
