/**
 * The one backup file (format "lessonai-self-study", schema_version 1; contract T03). Besides the lessons it carries the
 * Khóa học and the learning history (#83): `courses`, `progress` (position + events per lesson version) and `attempts`.
 * Pure: building and checking only; the browser stores do the writing. A pack from before #83 has empty or missing
 * arrays and is read the same way. Everything is checked here, before any write.
 */
import { normalizeCourse } from './courseModel.js';
import { buildSelfStudyBackup, parseSelfStudyBackup, SelfStudyDataError } from './selfStudy.js';
import { emptyHistory } from './selfStudyHistory.js';
import { parseSourcePack } from './selfStudySources.js';

const clone = value => structuredClone(value);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new SelfStudyDataError(`Dữ liệu sao lưu không hợp lệ: ${message}`); };

export function buildBackupBundle(records, courses = [], histories = [], sourcePack = { sources: [], assets: [] }) {
  const bundle = buildSelfStudyBackup(records);
  bundle.sources = sourcePack.sources.map(clone);
  bundle.assets = sourcePack.assets.map(clone);
  bundle.courses = courses.map(clone);
  bundle.progress = histories.map(history => ({
    lesson_id: history.lesson_id, version_id: history.version_id, scene_id: history.position?.scene_id ?? null,
    step_index: history.position?.step_index ?? 0, revision: history.revision, events: clone(history.events),
  }));
  bundle.attempts = histories.flatMap(history => clone(history.attempts));
  return bundle;
}

/** Text → { records, courses, histories, sources, leftOut }, `sources` being [{ source, assets }] (#84) and `leftOut` the over-the-ceiling sources an import told to `leaveOutOversizedSources` does not take (FF2). Histories are in the shape of the history store, keyed by lesson and version. */
export function parseBackupBundle(text, { leaveOutOversizedSources = false } = {}) {
  const records = parseSelfStudyBackup(text);
  const data = JSON.parse(text);
  const lists = Object.fromEntries(['courses', 'progress', 'attempts'].map(name => [name, data[name] ?? []]));
  for (const [name, list] of Object.entries(lists)) if (!Array.isArray(list)) fail(`${name} phải là danh sách.`);

  const courseIds = new Set();
  const courses = lists.courses.map(raw => {
    const course = normalizeCourse(raw); // IDs, duplicate lessons, edges outside the Course, cycles
    if (courseIds.has(course.course_id)) fail(`course_id "${course.course_id}" bị trùng.`);
    courseIds.add(course.course_id);
    return course;
  });

  const versions = new Map(records.map(record => [record.lesson.lesson_id, new Set(record.versions.map(version => version.version_id))]));
  const histories = new Map();
  const historyFor = (lessonId, versionId) => {
    if (!versions.has(lessonId)) fail(`liên kết hỏng: lịch sử trỏ tới Bài học "${lessonId}" không có trong tệp.`);
    if (!versions.get(lessonId).has(versionId)) fail(`phiên bản "${versionId}" không thuộc Bài học "${lessonId}".`);
    const key = `${lessonId}:${versionId}`;
    if (!histories.has(key)) histories.set(key, emptyHistory(lessonId, versionId));
    return histories.get(key);
  };
  const seen = new Set();
  const once = (kind, id) => {
    if (typeof id !== 'string' || !id) fail(`${kind} thiếu ID.`);
    if (seen.has(`${kind}:${id}`)) fail(`${kind} "${id}" bị trùng.`);
    seen.add(`${kind}:${id}`);
  };
  for (const entry of lists.progress) {
    if (!isRecord(entry)) fail('tiến độ học không đúng cấu trúc.');
    const history = historyFor(entry.lesson_id, entry.version_id);
    if (history.revision !== 0 || history.events.length) fail(`tiến độ của phiên bản "${entry.version_id}" bị trùng.`);
    if (!Array.isArray(entry.events)) fail('sự kiện học phải là danh sách.');
    if (entry.scene_id !== null && (typeof entry.scene_id !== 'string' || !Number.isInteger(entry.step_index) || entry.step_index < 0)) fail('vị trí học không hợp lệ.');
    for (const event of entry.events) once('sự kiện', event?.event_id);
    history.position = entry.scene_id === null ? null : { scene_id: entry.scene_id, step_index: entry.step_index };
    history.events = clone(entry.events);
    history.revision = 0;
    history.imported = true;
  }
  for (const attempt of lists.attempts) {
    if (!isRecord(attempt)) fail('lượt trả lời không đúng cấu trúc.');
    const history = historyFor(attempt.lesson_id, attempt.version_id);
    once('lượt trả lời', attempt.attempt_id);
    history.attempts.push(clone(attempt));
  }
  const { packs: sources, leftOut } = parseSourcePack(data, records, { leaveOut: leaveOutOversizedSources }); // an older pack has none; the lessons it cites are reported as missing, not refused
  return { records, courses, histories: [...histories.values()].map(({ imported, ...history }) => history), sources, leftOut };
}
