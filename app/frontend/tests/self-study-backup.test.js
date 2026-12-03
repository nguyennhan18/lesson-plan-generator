// #83: one backup file carries Khóa học (order, prerequisites) and the learning history (position, events, attempts)
// next to the lessons; a new profile gets them back on the right version. Nothing existing is overwritten.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import { addLessonToCourse, addPrerequisite, newCourse } from '../src/shared/storage/courseModel.js';
import { buildSelfStudyBackup, newSelfStudyLesson, SelfStudyDataError } from '../src/shared/storage/selfStudy.js';
import { buildBackupText, importSelfStudyBackup, listCourses, listSelfStudyLessons, loadCourse, saveCourse, saveSelfStudyLesson } from '../src/shared/storage/selfStudyStore.js';
import { emptyHistory, loadHistory, moveTo, openHint, saveHistory, submitAttempt } from '../src/shared/storage/selfStudyHistory.js';

const fakeDb = installFakeIndexedDB();
const question = {
  question_id: 'q1', question_fingerprint: 'fp-q1', kind: 'single_choice', prompt: 'p', conditions: [], hints: ['h1', 'h2'],
  solution_steps: ['s1'], options: ['a', 'b', 'c', 'd'].map(id => ({ option_id: id, text: id })), answer_option_id: 'b', evidence: [],
};

async function lesson(title) {
  const record = newSelfStudyLesson();
  record.lesson.title = title;
  return saveSelfStudyLesson(record);
}
const versionOf = record => record.lesson.active_version_id;

async function studied(record) {
  let history = emptyHistory(record.lesson.lesson_id, versionOf(record));
  history = openHint(history, 'scene-1', question, 0);
  history = submitAttempt(history, 'scene-1', question, { option_id: 'c' });
  return saveHistory(moveTo(history, 'scene-1', 3));
}

async function profile() {
  const [one, two] = [await lesson('Bài một'), await lesson('Bài hai')];
  const [x, y] = [one.lesson.lesson_id, two.lesson.lesson_id];
  const course = await saveCourse(addPrerequisite([y, x].reduce(addLessonToCourse, newCourse({ title: 'Khóa A', goals: ['G'] })), x, y));
  const history = await studied(one);
  return { one, two, x, y, course, history };
}

test('xuất rồi nhập ở hồ sơ mới: Khóa học, thứ tự, tiên quyết, vị trí học, sự kiện và lượt trả lời về đúng phiên bản', async () => {
  const before = await profile();
  const text = await buildBackupText((await listSelfStudyLessons()).map(entry => entry.lesson_id));
  fakeDb.reset();
  assert.equal((await listSelfStudyLessons()).length, 0);
  const result = await importSelfStudyBackup(text);
  assert.deepEqual([result.imported, result.courses.imported, result.history.imported, result.history.skipped], [2, 1, 1, 0]);
  const course = await loadCourse(before.course.course_id);
  assert.deepEqual([course.lesson_ids, course.prerequisites, course.revision, course.title, course.goals],
    [before.course.lesson_ids, before.course.prerequisites, before.course.revision, 'Khóa A', ['G']]);
  const history = await loadHistory(before.x, versionOf(before.one));
  assert.deepEqual(history.position, { scene_id: 'scene-1', step_index: 3 });
  assert.deepEqual([history.events.length, history.attempts.length], [1, 1]);
  assert.equal(history.attempts[0].version_id, versionOf(before.one));
  assert.deepEqual((await loadHistory(before.y, versionOf(before.two))).events, [], 'Bài chưa học không có lịch sử');
});

test('nhập lần hai: không nhân đôi, không đổi gì', async () => {
  fakeDb.reset();
  const before = await profile();
  const text = await buildBackupText([before.x, before.y]);
  const again = await importSelfStudyBackup(text);
  assert.deepEqual([again.imported, again.same, again.courses.imported, again.courses.same], [0, 2, 0, 1]);
  const history = await loadHistory(before.x, versionOf(before.one));
  assert.deepEqual([history.events.length, history.attempts.length], [1, 1]);
});

test('gói cũ (không có courses/progress/attempts) vẫn nhập được', async () => {
  fakeDb.reset();
  const one = await lesson('Bài cũ');
  const old = buildSelfStudyBackup([one]);
  for (const key of ['courses', 'progress', 'attempts']) delete old[key];
  fakeDb.reset();
  const result = await importSelfStudyBackup(JSON.stringify(old));
  assert.deepEqual(result, { imported: 1, same: 0, conflicts: [] }, 'kết quả giữ nguyên dạng cũ');
});

async function bundleOf(change) {
  fakeDb.reset();
  const base = await profile();
  const bundle = JSON.parse(await buildBackupText([base.x, base.y]));
  change(bundle, base);
  fakeDb.reset();
  return JSON.stringify(bundle);
}
const refused = async (text, pattern) => {
  await assert.rejects(importSelfStudyBackup(text), error => error instanceof SelfStudyDataError && pattern.test(error.message));
  assert.equal((await listSelfStudyLessons()).length, 0, 'không có Bài học nào được ghi');
  assert.equal((await listCourses()).length, 0, 'không có Khóa học nào được ghi');
};

test('gói lỗi bị từ chối trước khi ghi: vòng tiên quyết, ID trùng, liên kết hỏng, phiên bản lỗi', async () => {
  await refused(await bundleOf((bundle, b) => bundle.courses[0].prerequisites.push({ lesson_id: b.y, requires_lesson_id: b.x })), /vòng/);
  await refused(await bundleOf(bundle => bundle.courses.push({ ...bundle.courses[0] })), /trùng/);
  await refused(await bundleOf(bundle => { bundle.courses[0].lesson_ids.push('dddddddd-dddd-4ddd-8ddd-dddddddddddd'); }), /liên kết hỏng|Bài học/);
  await refused(await bundleOf(bundle => { bundle.progress[0].version_id = 'khong-co'; }), /phiên bản/);
  await refused(await bundleOf(bundle => { bundle.attempts[0].lesson_id = 'khong-co'; }), /liên kết hỏng|Bài học/);
  await refused(await bundleOf(bundle => bundle.attempts.push({ ...bundle.attempts[0] })), /trùng/);
});

test('xung đột: Khóa học và vị trí học có sẵn được giữ; lịch sử chỉ được gộp thêm, không ghi đè', async () => {
  const before = await profile();
  const text = await buildBackupText([before.x, before.y]);
  const edited = await saveCourse({ ...before.course, title: 'Đã sửa trên máy' });
  await saveHistory({ ...(await loadHistory(before.x, versionOf(before.one))), position: { scene_id: 'scene-9', step_index: 1 } });
  const result = await importSelfStudyBackup(text);
  assert.deepEqual([result.courses.conflicts.length, result.courses.imported], [1, 0]);
  assert.equal((await loadCourse(before.course.course_id)).title, 'Đã sửa trên máy');
  assert.equal(edited.revision, before.course.revision + 1);
  const history = await loadHistory(before.x, versionOf(before.one));
  assert.deepEqual(history.position, { scene_id: 'scene-9', step_index: 1 }, 'vị trí đang học không bị gói cũ ghi đè');
  assert.equal(history.attempts.length, 1);
});

test('hết dung lượng khi nhập: báo lỗi, không có Bài học hay Khóa học nào được ghi, bản có sẵn không đổi', async () => {
  const text = await bundleOf(() => {});
  const keep = await lesson('Có sẵn');
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await assert.rejects(importSelfStudyBackup(text), error => /nhập/.test(error.message));
  assert.deepEqual((await listSelfStudyLessons()).map(entry => entry.lesson_id), [keep.lesson.lesson_id]);
  assert.equal((await listCourses()).length, 0);
  const retry = await importSelfStudyBackup(text);
  assert.deepEqual([retry.imported, retry.courses.imported], [2, 1], 'nhập lại là hoàn tất được');
});
