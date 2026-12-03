/**
 * Reads one Bài giảng (v3) or legacy project (v2) from `lessonai-projects` and writes a NEW Bài học tự học into
 * `lessonai-self-study` (T13 #75). The old store is only ever read: no write, no upgrade, no delete.
 */
import { buildSelfStudyBackup } from './selfStudy.js';
import { saveSelfStudyLesson } from './selfStudyStore.js';
import { convertLegacyProjectToV3, loadLesson } from './lessonProject.js';
import { loadProject } from './projectStore.js';
import { convertLessonToSelfStudy } from './legacyLesson.js';

/** Builds the converted record and its report without saving anything (a preview the person can read first). */
export async function previewConversion({ projectId, legacy = false }) {
  let lesson;
  let notices = [];
  if (legacy) {
    const converted = convertLegacyProjectToV3(await loadProject(projectId)); // in memory only: the v2 record stays as it is
    lesson = converted.lesson;
    notices = [converted.noticeMessage];
  } else {
    lesson = await loadLesson(projectId);
  }
  const { record, report } = convertLessonToSelfStudy(lesson);
  return { record, report: { ...report, notices } };
}

/** Saves the previewed copy as a new Bài học and returns it with the JSON backup of exactly what was saved. */
export async function saveConversion(preview) {
  const saved = await saveSelfStudyLesson(preview.record); // quota / unavailable errors propagate; the preview stays usable
  return { saved, backup: JSON.stringify(buildSelfStudyBackup([saved]), null, 2) };
}
