import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeVersion, addOutlineItem, confirmOutline, newSelfStudyLesson } from '../src/shared/storage/selfStudy.js';
import { applyStepToRecord, courseCandidates, courseProgress, courseScope, courseTargets } from '../src/shared/storage/selfStudyCourse.js';
import { addLessonToCourse, newCourse } from '../src/shared/storage/courseModel.js';
import { applyCompletedStep } from '../src/shared/api/selfStudyApi.js';

const lesson = (title, items, confirm = true) => {
  let record = newSelfStudyLesson();
  record.lesson.title = title;
  for (const item of items) record = addOutlineItem(record, { title: item });
  return confirm ? confirmOutline(record) : record;
};

test('chỉ Bài học đã xác nhận Dàn ý được dựng; Bài học nháp được liệt kê kèm lý do', () => {
  const [ready, draft] = courseCandidates([lesson('A', ['m1']), lesson('B', ['m1'], false)]);
  assert.deepEqual([ready.ready, draft.ready, draft.reason], [true, false, 'Dàn ý chưa xác nhận']);
});

test('mỗi Bài học một mục tiêu `scenes` riêng trong cùng một tác vụ, mang đúng Mục của bài đó', () => {
  const a = lesson('A', ['a1', 'a2']);
  const b = lesson('B', ['b1']);
  const targets = courseTargets([a, b]);
  assert.deepEqual(targets.map(target => [target.kind, target.lesson_id, target.items.length]), [['scenes', a.lesson.lesson_id, 2], ['scenes', b.lesson.lesson_id, 1]]);
  assert.equal(targets[1].outline_version_id, activeVersion(b).version_id);
});

test('tiến độ theo từng bài và danh sách Mục chưa tạo gọi đúng tên bài/Mục', () => {
  const a = lesson('A', ['a1', 'a2']);
  const b = lesson('B', ['b1']);
  const [ia1, ia2] = activeVersion(a).items.map(item => item.item_id);
  const [ib1] = activeVersion(b).items.map(item => item.item_id);
  const titles = {
    [a.lesson.lesson_id]: { title: 'A', items: { [ia1]: 'a1', [ia2]: 'a2' } }, [b.lesson.lesson_id]: { title: 'B', items: { [ib1]: 'b1' } },
  };
  const task = { steps: [
    { lesson_id: a.lesson.lesson_id, item_id: ia1, state: 'completed' }, { lesson_id: a.lesson.lesson_id, item_id: ia2, state: 'completed' },
    { lesson_id: b.lesson.lesson_id, item_id: ib1, state: 'pending' },
  ] };
  const progress = courseProgress(task, titles);
  assert.deepEqual(progress.map(entry => [entry.title, entry.done, entry.total, entry.pending.map(item => item.title)]), [['A', 2, 2, []], ['B', 0, 1, ['b1']]]);
});

test('kết quả của một Mục chỉ áp vào đúng bài và khi Mục còn đúng nội dung đã dùng khi tạo (#78)', () => {
  const a = lesson('A', ['a1']);
  const item = activeVersion(a).items[0].item_id;
  const step = { lesson_id: a.lesson.lesson_id, item_id: item };
  const scene = { scene_id: 's1', item_id: item, title: 'Cảnh', stage: 'visual', blocks: [{ kind: 'text', text: 'x' }], status: 'ready', origin: 'ai', problems: [], source_refs: [], input_fingerprint: 'f' };
  const [target] = courseTargets([a]);
  assert.equal(activeVersion(applyStepToRecord(a, step, target, [scene])).scenes.length, 1);
  const sentEarlier = { ...target, items: target.items.map(entry => ({ ...entry, title: 'a1 trước khi sửa' })) };
  assert.throws(() => applyStepToRecord(a, step, sentEarlier, [scene]), /đã sửa sau khi gửi/);
});

test('áp dụng kết quả chọn đúng mục tiêu của bài chứ không phải mục tiêu `scenes` đầu tiên', async () => {
  const a = lesson('A', ['a1']);
  const b = lesson('B', ['b1']);
  const targets = courseTargets([a, b]);
  const step = { step_id: 's', lesson_id: b.lesson.lesson_id, item_id: targets[1].item_ids[0], kind: 'scenes', state: 'completed', result_id: 'r', input_fingerprint: 'fp' };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url => (String(url).includes('/results/r/receipt') || String(url).endsWith('/receipt')
    ? { ok: true, json: async () => ({}) } : { ok: true, json: async () => ({ payload: [], input_fingerprint: 'fp' }) });
  try {
    let stored = false;
    await applyCompletedStep({ task_id: 't', targets, steps: [step] }, step, async () => { stored = true; }, 'scenes');
    assert.equal(stored, true);
    await assert.rejects(applyCompletedStep({ task_id: 't', targets: [targets[0]], steps: [step] }, step, async () => {}, 'scenes'), /không khớp/); // bài của bước không có trong tác vụ
  } finally { globalThis.fetch = realFetch; }
});

// ---- #74: the run is limited to the Khóa học that was chosen ----

const inCourse = (...records) => records.reduce((course, record) => addLessonToCourse(course, record.lesson.lesson_id), newCourse({ title: 'Khóa' }));

test('phạm vi Khóa học: toàn khóa theo đúng thứ tự của Khóa học, không theo thứ tự danh sách Bài học', () => {
  const [a, b, c] = [lesson('A', ['a1']), lesson('B', ['b1']), lesson('C', ['c1'])];
  const scope = courseScope(inCourse(c, a, b), [a, b, c]);
  assert.deepEqual(scope.lessons.map(entry => entry.title), ['C', 'A', 'B']);
  assert.deepEqual(courseTargets(scope.lessons.filter(entry => entry.ready).map(entry => entry.record)).map(target => target.lesson_id),
    [c, a, b].map(record => record.lesson.lesson_id));
});

test('phạm vi Khóa học: một bài hoặc một nhóm bài giữ thứ tự khóa; bài ở Khóa học khác không bị đưa vào dù được chọn', () => {
  const [a, b, c, other] = [lesson('A', ['a1']), lesson('B', ['b1']), lesson('C', ['c1']), lesson('Khác', ['k1'])];
  const course = inCourse(a, b, c);
  const group = courseScope(course, [a, b, c, other], [c.lesson.lesson_id, a.lesson.lesson_id, other.lesson.lesson_id]);
  assert.deepEqual(group.selected.map(entry => entry.title), ['A', 'C'], 'thứ tự của khóa, không phải thứ tự đã chọn');
  assert.deepEqual(group.outside, [other.lesson.lesson_id], 'bài ngoài khóa được báo, không bị đưa vào');
  assert.deepEqual(courseScope(course, [a, b, c], [b.lesson.lesson_id]).selected.map(entry => entry.title), ['B']);
});

test('phạm vi Khóa học: bài chưa xác nhận Dàn ý hoặc chưa có trên máy được nêu lý do, không bị bỏ lặng lẽ', () => {
  const [a, draft] = [lesson('A', ['a1']), lesson('Nháp', ['n1'], false)];
  const ghost = { lesson: { lesson_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' } };
  const course = inCourse(a, draft, ghost);
  const scope = courseScope(course, [a, draft]);
  assert.deepEqual(scope.lessons.map(entry => [entry.title, entry.ready, entry.reason]), [
    ['A', true, null], ['Nháp', false, 'Dàn ý chưa xác nhận'], ['Bài học chưa có trên máy này', false, 'Bài học chưa có trên máy này'],
  ]);
  assert.deepEqual(scope.selected.map(entry => entry.title), ['A', 'Nháp'].slice(0, 1), 'mặc định chỉ chọn bài dựng được');
});
