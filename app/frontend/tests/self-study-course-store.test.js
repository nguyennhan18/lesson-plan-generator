// #81: a Khóa học refers to Bài học (never copies them), keeps their order and prerequisites, and is stored apart from
// the lessons and from the learning history. Fake IndexedDB stands in for the browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import {
  addLessonToCourse, addPrerequisite, moveLessonInCourse, newCourse, normalizeCourse, prerequisiteView, removeLessonFromCourse, removePrerequisite,
} from '../src/shared/storage/courseModel.js';
import { newSelfStudyLesson, normalizeSelfStudyLesson, sealFingerprints, SelfStudyDataError } from '../src/shared/storage/selfStudy.js';
import {
  listCourses, loadCourse, loadSelfStudyLesson, saveCourse, SelfStudySaveError, saveSelfStudyLesson,
} from '../src/shared/storage/selfStudyStore.js';
import { emptyHistory, loadHistory, openHint, saveHistory } from '../src/shared/storage/selfStudyHistory.js';

const fakeDb = installFakeIndexedDB();
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const withLessons = (...ids) => ids.reduce(addLessonToCourse, newCourse({ title: 'Khóa' }));
const rejects = (fn, pattern) => assert.throws(fn, error => error instanceof SelfStudyDataError && pattern.test(error.message));

async function storedLesson(title) {
  const record = newSelfStudyLesson();
  record.lesson.title = title;
  return saveSelfStudyLesson(record);
}

test('nâng cấp kho từ bản 1: Bài học đã lưu còn nguyên, kho `courses` được thêm, không đụng kho `lessons`', async () => {
  const sealed = normalizeSelfStudyLesson(await sealFingerprints(newSelfStudyLesson()));
  const old = { lesson: { ...sealed.lesson, title: 'Bài từ bản 1', revision: 1 }, versions: sealed.versions };
  await new Promise((resolve, reject) => { // the database exactly as the first release left it: version 1, `lessons` only
    const open = indexedDB.open('lessonai-self-study', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('lessons', { keyPath: 'lesson_id' });
    open.onsuccess = () => {
      const tx = open.result.transaction('lessons', 'readwrite');
      tx.objectStore('lessons').put({ lesson_id: old.lesson.lesson_id, ...old });
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = () => reject(tx.error);
    };
  });
  assert.equal((await loadSelfStudyLesson(old.lesson.lesson_id)).lesson.title, 'Bài từ bản 1');
  const course = await saveCourse(withLessons(old.lesson.lesson_id));
  assert.equal((await loadCourse(course.course_id)).lesson_ids[0], old.lesson.lesson_id);
  assert.equal((await loadSelfStudyLesson(old.lesson.lesson_id)).lesson.revision, 1, 'Bài học không bị ghi lại khi nâng cấp');
});

test('Khóa học mới: ID riêng, revision 0, chưa có bài; thêm bài giữ thứ tự và không nhân đôi', () => {
  const course = withLessons(A, B, C);
  assert.deepEqual([course.revision, course.lesson_ids, course.prerequisites], [0, [A, B, C], []]);
  assert.match(course.course_id, /^[0-9a-f-]{36}$/);
  rejects(() => addLessonToCourse(course, B), /đã có trong Khóa học/);
});

test('đổi thứ tự chỉ đổi thứ tự; xóa bài kéo theo xóa quan hệ tiên quyết của bài đó', () => {
  let course = addPrerequisite(addPrerequisite(withLessons(A, B, C), B, A), C, B);
  course = moveLessonInCourse(course, C, 0);
  assert.deepEqual(course.lesson_ids, [C, A, B]);
  assert.equal(course.prerequisites.length, 2, 'đổi thứ tự không đụng quan hệ');
  course = removeLessonFromCourse(course, B);
  assert.deepEqual(course.lesson_ids, [C, A]);
  assert.deepEqual(course.prerequisites, [], 'cả hai cạnh có B bị bỏ');
});

test('từ chối ID trùng, ID hỏng, quan hệ ngoài Khóa học, tự tiên quyết và vòng tiên quyết', () => {
  const base = withLessons(A, B, C);
  rejects(() => normalizeCourse({ ...base, lesson_ids: [A, A] }), /trùng/);
  rejects(() => normalizeCourse({ ...base, lesson_ids: [A, 'không-phải-uuid'] }), /ID/);
  rejects(() => normalizeCourse({ ...base, course_id: 'x' }), /ID/);
  rejects(() => addPrerequisite(base, A, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'), /cùng Khóa học/);
  rejects(() => addPrerequisite(base, A, A), /chính nó/);
  const chain = addPrerequisite(addPrerequisite(base, B, A), C, B);
  rejects(() => addPrerequisite(chain, A, C), /vòng/);
  rejects(() => normalizeCourse({ ...chain, prerequisites: [...chain.prerequisites, { lesson_id: A, requires_lesson_id: C }] }), /vòng/);
  rejects(() => normalizeCourse({ ...chain, prerequisites: [chain.prerequisites[0], chain.prerequisites[0]] }), /trùng/);
  assert.deepEqual(removePrerequisite(chain, C, B).prerequisites, [{ lesson_id: B, requires_lesson_id: A }]);
});

test('bài tiên quyết của một bài hiện theo thứ tự khóa; bài đang xếp sau bài cần nó được nêu', () => {
  const course = addPrerequisite(addPrerequisite(withLessons(A, B, C), C, B), C, A); // đặt B trước, A sau
  assert.deepEqual(prerequisiteView(course, C).needs, [A, B]);
  assert.deepEqual(prerequisiteView(course, C).late, []);
  assert.deepEqual(prerequisiteView(moveLessonInCourse(course, C, 1), C).late, [B], 'C đứng giữa: A đã ở trước, B thì chưa');
  assert.deepEqual(prerequisiteView(course, A), { needs: [], late: [], choices: [{ lesson_id: B, blocked: false }, { lesson_id: C, blocked: true }] }, 'B không cần A nên chọn được, C cần A nên không');
});

test('danh sách chọn bài tiên quyết: không có chính nó và bài đã đặt, bài tạo thành vòng bị chặn đúng như lúc lưu', () => {
  const course = addPrerequisite(addPrerequisite(withLessons(A, B, C, D), B, A), C, B); // A trước B trước C, D đứng riêng
  assert.deepEqual(prerequisiteView(course, A).choices, [{ lesson_id: B, blocked: true }, { lesson_id: C, blocked: true }, { lesson_id: D, blocked: false }]);
  assert.deepEqual(prerequisiteView(course, C).choices, [{ lesson_id: A, blocked: false }, { lesson_id: D, blocked: false }]);
  for (const id of course.lesson_ids) {
    for (const { lesson_id: other, blocked } of prerequisiteView(course, id).choices) {
      if (blocked) rejects(() => addPrerequisite(course, id, other), /vòng/);
      else assert.ok(prerequisiteView(addPrerequisite(course, id, other), id).needs.includes(other));
    }
  }
});

test('lưu rồi mở lại: đúng thứ tự, quan hệ và revision; mỗi lần lưu tăng revision', async () => {
  const [one, two] = [await storedLesson('Bài 1'), await storedLesson('Bài 2')];
  const [x, y] = [one.lesson.lesson_id, two.lesson.lesson_id];
  const saved = await saveCourse(addPrerequisite(withLessons(y, x), x, y));
  assert.equal(saved.revision, 1);
  const opened = await loadCourse(saved.course_id);
  assert.deepEqual([opened.lesson_ids, opened.prerequisites, opened.revision], [[y, x], [{ lesson_id: x, requires_lesson_id: y }], 1]);
  const again = await saveCourse(moveLessonInCourse(opened, x, 0));
  assert.deepEqual([again.revision, (await loadCourse(again.course_id)).lesson_ids], [2, [x, y]]);
  assert.ok((await listCourses()).some(entry => entry.course_id === saved.course_id && entry.lessons === 2));
});

test('liên kết hỏng: Khóa học trỏ tới Bài học không có trên máy này không được lưu', async () => {
  const before = (await listCourses()).length;
  await assert.rejects(saveCourse(withLessons(A)), error => error instanceof SelfStudySaveError && error.reason === 'invalid' && /Bài học/.test(error.message));
  assert.equal((await listCourses()).length, before, 'không có Khóa học nào được ghi');
});

test('hai Khóa học dùng chung một Bài học; đổi thứ tự không đụng Bài học hay tiến độ học của nó', async () => {
  const [one, two] = [await storedLesson('Chung'), await storedLesson('Riêng')];
  const [x, y] = [one.lesson.lesson_id, two.lesson.lesson_id];
  const question = { question_id: 'q1', question_fingerprint: 'fp', hints: ['h'], solution_steps: [] };
  const progress = await saveHistory(openHint(emptyHistory(x, one.lesson.active_version_id), 's', question, 0));
  const first = await saveCourse(withLessons(x, y));
  const second = await saveCourse(withLessons(x));
  assert.notEqual(first.course_id, second.course_id);
  await saveCourse(moveLessonInCourse(first, x, 1));
  assert.equal((await loadSelfStudyLesson(x)).lesson.revision, one.lesson.revision, 'Bài học không bị ghi');
  const history = await loadHistory(x, one.lesson.active_version_id);
  assert.deepEqual([history.revision, history.events.length], [progress.revision, 1], 'tiến độ giữ nguyên');
  assert.deepEqual((await loadCourse(second.course_id)).lesson_ids, [x]);
});

test('hai tab sửa cùng Khóa học: tab lưu sau bị từ chối, bản đã lưu giữ nguyên, bản đang mở không mất', async () => {
  const lesson = await storedLesson('Xung đột');
  const base = await saveCourse(withLessons(lesson.lesson.lesson_id));
  const tabA = { ...base, title: 'Tab A' };
  const tabB = { ...base, title: 'Tab B' };
  await saveCourse(tabA);
  await assert.rejects(saveCourse(tabB), error => error instanceof SelfStudySaveError && error.reason === 'conflict');
  assert.equal((await loadCourse(base.course_id)).title, 'Tab A');
  assert.equal(tabB.title, 'Tab B');
});

test('hết dung lượng: không báo đã lưu, bản đã lưu không đổi, lưu lại được sau đó', async () => {
  const lesson = await storedLesson('Đầy bộ nhớ');
  const base = await saveCourse(withLessons(lesson.lesson.lesson_id));
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await assert.rejects(saveCourse({ ...base, title: 'Mới' }), error => error instanceof SelfStudySaveError && error.reason === 'quota');
  assert.equal((await loadCourse(base.course_id)).title, 'Khóa');
  assert.equal((await saveCourse({ ...base, title: 'Mới' })).revision, base.revision + 1);
});

test('mở Khóa học không có: báo rõ, không bịa', async () => {
  await assert.rejects(loadCourse('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'), error => error instanceof SelfStudyDataError);
});
