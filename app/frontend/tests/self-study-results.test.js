// #78: a stale AI result is held for review instead of overwriting edits, and a result already written to the
// browser is never written twice: the content and its "applied" mark share one IndexedDB transaction, so after a
// lost receipt only the receipt is sent again.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import {
  activeVersion, addOutlineItem, applyGeneratedScenes, confirmOutline, newSelfStudyLesson, reopenOutline, updateOutlineItem, updateScene,
} from '../src/shared/storage/selfStudy.js';
import { loadSelfStudyLesson, saveSelfStudyLesson } from '../src/shared/storage/selfStudyStore.js';
import { applyCourseStep, applyStepToRecord, courseTargets } from '../src/shared/storage/selfStudyCourse.js';
import {
  appliedResult, deliverStep, mergeOutlineItems, outlineDrift, resendReceipts, scenesStepDrift, StaleResultError,
} from '../src/shared/storage/selfStudyResults.js';

const fakeDb = installFakeIndexedDB();
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const lesson = (title, items) => {
  let record = newSelfStudyLesson();
  record.lesson.title = title;
  for (const item of items) record = addOutlineItem(record, { title: item, points: [`ý ${item}`] });
  return confirmOutline(record);
};
const sceneFor = itemId => ({
  scene_id: crypto.randomUUID(), item_id: itemId, title: 'Cảnh AI', stage: 'visual', blocks: [{ kind: 'text', text: 'x' }],
  status: 'ready', origin: 'ai', problems: [], source_refs: [], input_fingerprint: 'f',
});
const stepOf = (target, at = 0, resultId = `res-${target.lesson_id}-${at}`) => ({
  step_id: `step-${target.lesson_id}-${at}`, lesson_id: target.lesson_id, item_id: target.item_ids[at], kind: 'scenes',
  state: 'completed', result_id: resultId, input_fingerprint: `fp-${resultId}`,
});

// A scripted server for results and receipts: `receiptDown` makes the receipt fail like a dropped connection.
function server(payloads, { receiptDown = false } = {}) {
  const log = [];
  const state = { receiptDown };
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url);
    const result = path.match(/results\/([^/]+)(\/receipt)?$/);
    log.push(`${init.method || 'GET'} ${result?.[2] ? 'receipt' : 'result'} ${result?.[1]}`);
    if (result?.[2]) {
      if (state.receiptDown) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ disposition: 'applied' }), { status: 200 });
    }
    const payload = payloads[result[1]];
    return new Response(JSON.stringify({ result_id: result[1], input_fingerprint: `fp-${result[1]}`, payload }), { status: 200 });
  };
  return { log, state };
}

let a, b, task;
beforeEach(async () => {
  a = await saveSelfStudyLesson(lesson('A', ['a1', 'a2']));
  b = await saveSelfStudyLesson(lesson('B', ['b1']));
  const targets = courseTargets([a, b]);
  task = { task_id: 't', targets, steps: [stepOf(targets[0], 0), stepOf(targets[0], 1), stepOf(targets[1], 0)] };
});

test('Mục giữ ID nhưng đã sửa rồi xác nhận lại: kết quả cũ thành Cần xem lại, không áp dụng', () => {
  const [target] = courseTargets([a]);
  const step = stepOf(target, 0);
  let edited = reopenOutline(a);
  edited = updateOutlineItem(edited, step.item_id, { points: ['ý đã sửa tay'] });
  edited = confirmOutline(edited);
  assert.match(scenesStepDrift(edited, target, step).join(' '), /đã sửa sau khi gửi/);
  assert.throws(() => applyStepToRecord(edited, step, target, [sceneFor(step.item_id)]), error => error instanceof StaleResultError && error.reasons.length === 1);
  assert.deepEqual(activeVersion(edited).items.find(item => item.item_id === step.item_id).points, ['ý đã sửa tay'], 'phần sửa tay giữ nguyên');
});

test('xác nhận lại mà không đổi nội dung Mục: kết quả vẫn khớp và được áp dụng', () => {
  const [target] = courseTargets([a]);
  const step = stepOf(target, 0);
  const again = confirmOutline(reopenOutline(a));
  assert.deepEqual(scenesStepDrift(again, target, step), []);
  assert.equal(activeVersion(applyStepToRecord(again, step, target, [sceneFor(step.item_id)])).scenes.length, 1);
});

test('Mục đã bị xóa khỏi Dàn ý: Cần xem lại kèm lý do', () => {
  const [target] = courseTargets([a]);
  const step = { ...stepOf(target, 0), item_id: 'khong-con' };
  assert.match(scenesStepDrift(a, { ...target, item_ids: ['khong-con'] }, step).join(' '), /không còn trong Dàn ý/);
});

test('Dàn ý: nháp đã có Mục thì kết quả AI cần xem lại; gộp giữ Mục sửa tay, chỉ thêm Mục AI chưa có', () => {
  let draft = addOutlineItem(newSelfStudyLesson(), { title: 'Mục tôi viết', points: ['ý riêng'] });
  assert.match(outlineDrift(draft).join(' '), /đã có 1 Mục/);
  draft = mergeOutlineItems(draft, [{ title: 'Mục tôi viết', points: ['ý AI'] }, { title: 'Mục AI mới', points: ['p'] }]);
  assert.deepEqual(activeVersion(draft).items.map(item => [item.title, item.points]), [['Mục tôi viết', ['ý riêng']], ['Mục AI mới', ['p']]]);
  assert.deepEqual(outlineDrift(newSelfStudyLesson()), []);
});

test('ghi xong nhưng mất biên nhận: mở lại chỉ gửi lại biên nhận, không chèn lần hai', async () => {
  const net = server({ [task.steps[0].result_id]: [sceneFor(task.steps[0].item_id)] }, { receiptDown: true });
  await assert.rejects(applyCourseStep(task, task.steps[0]), /Mất kết nối/);
  const stored = await loadSelfStudyLesson(a.lesson.lesson_id);
  assert.equal(activeVersion(stored).scenes.length, 1, 'nội dung đã ghi');
  assert.ok(appliedResult(stored, task.steps[0].result_id), 'dấu nhận ghi cùng giao dịch');

  net.state.receiptDown = false;
  net.log.length = 0;
  assert.equal(await applyCourseStep(task, task.steps[0]), 'receipt_only');
  assert.equal(await applyCourseStep(task, task.steps[0]), 'receipt_only', 'lặp cùng biên nhận vẫn không ghi lại');
  assert.deepEqual(net.log, [`POST receipt ${task.steps[0].result_id}`, `POST receipt ${task.steps[0].result_id}`]);
  assert.equal(activeVersion(await loadSelfStudyLesson(a.lesson.lesson_id)).scenes.length, 1);
});

test('mở lại Bài học: kết quả đã ghi nhưng chưa có biên nhận chỉ được gửi lại biên nhận', async () => {
  const net = server({ [task.steps[0].result_id]: [sceneFor(task.steps[0].item_id)] }, { receiptDown: true });
  await assert.rejects(applyCourseStep(task, task.steps[0]));
  net.state.receiptDown = false;
  net.log.length = 0;
  const stored = await loadSelfStudyLesson(a.lesson.lesson_id);
  assert.deepEqual(await resendReceipts(task, stored), [task.steps[0].step_id]);
  assert.deepEqual(net.log, [`POST receipt ${task.steps[0].result_id}`]);
});

test('hai tab cùng áp dụng một kết quả: chỉ một lần chèn, tab kia chỉ gửi biên nhận', async () => {
  server({ [task.steps[0].result_id]: [sceneFor(task.steps[0].item_id)] });
  const outcomes = await Promise.allSettled([applyCourseStep(task, task.steps[0]), applyCourseStep(task, task.steps[0])]);
  const loser = outcomes.find(outcome => outcome.status === 'rejected');
  if (loser) assert.equal(await applyCourseStep(task, task.steps[0]), 'receipt_only'); // tab thua tải lại rồi thử lại
  assert.equal(activeVersion(await loadSelfStudyLesson(a.lesson.lesson_id)).scenes.length, 1);
});

test('ghi IndexedDB lỗi: không gửi biên nhận, kết quả còn trên máy chủ; bài khác vẫn áp dụng; khởi động lại giữ phần đã xong', async () => {
  const payloads = Object.fromEntries(task.steps.map(step => [step.result_id, [sceneFor(step.item_id)]]));
  const net = server(payloads);
  assert.equal(await applyCourseStep(task, task.steps[0]), 'applied');
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await assert.rejects(applyCourseStep(task, task.steps[1]), /Bộ nhớ trình duyệt đã đầy/);
  assert.equal(await applyCourseStep(task, task.steps[2]), 'applied');
  assert.ok(!net.log.includes(`POST receipt ${task.steps[1].result_id}`), 'không gửi biên nhận khi chưa ghi');

  // "khởi động lại": đọc lại từ kho, áp dụng phần còn lại, phần đã xong không bị chèn lại
  for (const step of task.steps) await applyCourseStep(task, step);
  const storedA = activeVersion(await loadSelfStudyLesson(a.lesson.lesson_id));
  assert.deepEqual(storedA.scenes.map(scene => scene.item_id), [task.steps[0].item_id, task.steps[1].item_id]);
  assert.equal(activeVersion(await loadSelfStudyLesson(b.lesson.lesson_id)).scenes.length, 1);
});

test('nhiều bài: bài đã sửa Mục thành Cần xem lại, bài còn khớp vẫn được áp dụng', async () => {
  const payloads = Object.fromEntries(task.steps.map(step => [step.result_id, [sceneFor(step.item_id)]]));
  const net = server(payloads);
  let edited = reopenOutline(await loadSelfStudyLesson(a.lesson.lesson_id));
  edited = updateOutlineItem(edited, task.steps[0].item_id, { title: 'a1 đã sửa' });
  await saveSelfStudyLesson(confirmOutline(edited));
  await assert.rejects(applyCourseStep(task, task.steps[0]), StaleResultError);
  assert.equal(await applyCourseStep(task, task.steps[2]), 'applied');
  assert.ok(!net.log.some(entry => entry.startsWith('POST receipt') && entry.endsWith(task.steps[0].result_id)), 'kết quả lệch giữ trên máy chủ');
  assert.equal(activeVersion(await loadSelfStudyLesson(a.lesson.lesson_id)).scenes.length, 0);
});

// Review sau #78
test('gộp Dàn ý: Mục sửa tay chưa có tiêu đề vẫn giữ nguyên, không làm hỏng việc gộp và không mất dấu vân tay', () => {
  let draft = addOutlineItem(newSelfStudyLesson(), { title: 'Mục có sẵn', points: ['ý'] });
  activeVersion(draft).items[0].input_fingerprint = 'fp-cu';
  draft = addOutlineItem(draft, { title: '', points: [] });
  const merged = mergeOutlineItems(draft, [{ title: 'Mục AI mới', points: ['p'] }]);
  assert.deepEqual(activeVersion(merged).items.map(item => [item.title, item.input_fingerprint]), [['Mục có sẵn', 'fp-cu'], ['', ''], ['Mục AI mới', '']]);
});

test('"Vẫn thêm" kết quả Tạo lại: Cảnh AI được thêm thành bản mới cạnh Cảnh cũ, không bị lọc mất', () => {
  const step = stepOf(courseTargets([a])[0], 0);
  const old = sceneFor(step.item_id);
  const record = applyGeneratedScenes(a, step.item_id, [old]);
  const again = applyGeneratedScenes(record, step.item_id, [{ ...sceneFor(step.item_id), scene_id: old.scene_id, title: 'Cảnh tạo lại' }], { asCopy: true });
  const scenes = activeVersion(again).scenes;
  assert.deepEqual(scenes.map(scene => scene.title), ['Cảnh AI', 'Cảnh tạo lại']);
  assert.notEqual(scenes[1].scene_id, old.scene_id);
  assert.throws(() => applyGeneratedScenes(record, step.item_id, [old]), /không có Cảnh mới/, 'không thêm được gì thì không coi là đã áp dụng');
});

test('áp dụng dựng từ bản ghi mới nhất: phần sửa lúc đang tải kết quả không bị ghi đè', async () => {
  const step = task.steps[0];
  server({ [step.result_id]: [sceneFor(step.item_id)] });
  let current = applyGeneratedScenes(a, step.item_id, [{ ...sceneFor(step.item_id), title: 'Cảnh có sẵn' }]);
  const existing = activeVersion(current).scenes[0].scene_id;
  const realFetchNow = globalThis.fetch;
  globalThis.fetch = async (...args) => { current = updateScene(current, existing, { title: 'Sửa lúc đang tải' }); return realFetchNow(...args); };
  let saved = null;
  await deliverStep(task, step, () => current, (scenes, latest) => applyGeneratedScenes(latest, step.item_id, scenes), async next => { saved = next; }, 'scenes');
  assert.deepEqual(activeVersion(saved).scenes.map(scene => scene.title), ['Sửa lúc đang tải', 'Cảnh AI']);
});


test('deliverStep từ chối kết quả khác loại trước khi dựng, ghi hay gửi biên nhận', async () => {
  const step = task.steps[0];
  const calls = [];
  const realFetchNow = globalThis.fetch;
  globalThis.fetch = async (...args) => { calls.push(args[0]); return realFetchNow(...args); };
  let touched = false;
  await assert.rejects(deliverStep(task, step, a, () => { touched = true; return a; }, async () => { touched = true; }, 'outline'), error => error.code === 'wrong_kind');
  assert.equal(touched, false);
  assert.deepEqual(calls, []);
});

test('bản ghi đã có dấu áp dụng của kết quả thì khác loại vẫn không được gửi biên nhận', async () => {
  const net = server({ [task.steps[0].result_id]: [sceneFor(task.steps[0].item_id)] }, { receiptDown: true });
  await assert.rejects(applyCourseStep(task, task.steps[0])); // written with its mark, receipt lost
  net.state.receiptDown = false;
  net.log.length = 0;
  const stored = await loadSelfStudyLesson(a.lesson.lesson_id);
  await assert.rejects(deliverStep(task, task.steps[0], stored, () => stored, async () => {}, 'outline'), error => error.code === 'wrong_kind');
  assert.deepEqual(net.log, []);
  assert.equal(await deliverStep(task, task.steps[0], stored, () => stored, async () => {}, 'scenes'), 'receipt_only');
});
