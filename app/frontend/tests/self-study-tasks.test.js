import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  activeVersion, addOutlineItem, confirmOutline, newSelfStudyLesson, setOutlineItems, updateLessonInfo,
} from '../src/shared/storage/selfStudy.js';
import {
  applyCompletedStep, fingerprintOf, outlineTarget, SelfStudyApiError, startSession,
} from '../src/shared/api/selfStudyApi.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

// A scripted server: answers by "METHOD path" and records every request in order.
function fakeServer(routes) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const key = `${init.method || 'GET'} ${url}`;
    calls.push(key);
    const handler = routes[key];
    if (!handler) throw new Error(`không có kịch bản cho ${key}`);
    const { status = 200, body = {} } = await handler(init.body ? JSON.parse(init.body) : undefined);
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return calls;
}
const error = (status, code) => () => ({ status, body: { detail: { code, message: `lỗi ${code}`, request_id: 'r' } } });

test('dấu vân tay đầu vào ở trình duyệt khớp đúng giá trị máy chủ tính (số liệu từ Python)', async () => {
  const target = {
    kind: 'outline', lesson_id: '11111111-1111-4111-8111-111111111111', goals: ['Đạo hàm hàm hợp', "Quy tắc $(f\\circ g)'$"],
    learner_context: 'Lớp 12', foundation_check: true,
  };
  assert.equal(await fingerprintOf(target), '5ee3efbcebc08d7bbb768a947dcef2c0e65eccbc91b8376517b3715b07ee6be6');
  assert.equal(await fingerprintOf({ ...target }), await fingerprintOf(Object.fromEntries(Object.entries(target).reverse())), 'thứ tự khóa không đổi dấu vân tay');
});

test('mục tiêu Dàn ý gom mục tiêu, bối cảnh người học và đề xuất kiểm tra nền tảng', () => {
  const lesson = updateLessonInfo(newSelfStudyLesson(), { title: 'Bài', goals: ['A', 'B'] }).lesson;
  assert.deepEqual(outlineTarget({ lessonId: lesson.lesson_id, goals: lesson.goals, learnerContext: ' Lớp 12 ', foundationCheck: false }),
    { kind: 'outline', lesson_id: lesson.lesson_id, goals: ['A', 'B'], learner_context: 'Lớp 12', foundation_check: false });
});

test('phiên: nối phiên 24 giờ rồi khôi phục; lần đầu chưa có quyền thì đăng ký mới', async () => {
  const calls = fakeServer({
    'POST /api/v1/session': () => ({}),
    'POST /api/v1/self-study/recovery': body => (body.action === 'bind' ? error(401, 'recovery_required')() : { body: { recovery_status: 'enrolled' } }),
  });
  assert.equal(await startSession(), 'enrolled');
  assert.deepEqual(calls, ['POST /api/v1/session', 'POST /api/v1/self-study/recovery', 'POST /api/v1/self-study/recovery']);
});

test('phiên: quyền khôi phục đã mất báo recovery_unavailable, không tự đăng ký mới và gán lại tác vụ cũ', async () => {
  const calls = fakeServer({
    'POST /api/v1/session': () => ({}),
    'POST /api/v1/self-study/recovery': error(401, 'recovery_unavailable'),
  });
  await assert.rejects(startSession(), e => e instanceof SelfStudyApiError && e.code === 'recovery_unavailable');
  assert.equal(calls.filter(call => call.includes('recovery')).length, 1);
  const restarted = fakeServer({
    'POST /api/v1/session': () => ({}),
    'POST /api/v1/self-study/recovery': body => ({ body: { recovery_status: body.action === 'enroll' ? 'enrolled' : 'bound' } }),
  });
  assert.equal(await startSession({ startNew: true }), 'enrolled');
  assert.equal(restarted.length, 2);
});

const stepFor = async target => ({ step_id: 's1', lesson_id: target.lesson_id, kind: 'outline', state: 'completed', result_id: 'res1', input_fingerprint: await fingerprintOf(target) });
const items = [{ item_id: 'i1', title: 'Mục AI', points: ['ý'], source_refs: [], input_fingerprint: '' }];

test('kết quả chỉ được xác nhận với máy chủ sau khi nội dung đã ghi vào trình duyệt', async () => {
  const target = { kind: 'outline', lesson_id: 'L', goals: ['A'], learner_context: '', foundation_check: false };
  const step = await stepFor(target);
  const task = { task_id: 't1', targets: [target], steps: [step] };
  const order = [];
  const calls = fakeServer({
    'GET /api/v1/self-study/tasks/t1/results/res1': () => ({ body: { result_id: 'res1', input_fingerprint: step.input_fingerprint, payload: items } }),
    'POST /api/v1/self-study/tasks/t1/results/res1/receipt': body => { order.push(`receipt:${body.disposition}`); return { body: { disposition: body.disposition } }; },
  });
  await applyCompletedStep(task, step, async payload => { order.push(`save:${payload[0].title}`); });
  assert.deepEqual(order, ['save:Mục AI', 'receipt:applied']);
  assert.equal(calls.length, 2);
});

test('ghi vào trình duyệt lỗi thì không gửi biên nhận, kết quả vẫn còn trên máy chủ', async () => {
  const target = { kind: 'outline', lesson_id: 'L', goals: ['A'], learner_context: '', foundation_check: false };
  const step = await stepFor(target);
  const calls = fakeServer({
    'GET /api/v1/self-study/tasks/t1/results/res1': () => ({ body: { result_id: 'res1', input_fingerprint: step.input_fingerprint, payload: items } }),
  });
  await assert.rejects(applyCompletedStep({ task_id: 't1', targets: [target], steps: [step] }, step, async () => { throw new Error('đầy bộ nhớ'); }), /đầy bộ nhớ/);
  assert.deepEqual(calls, ['GET /api/v1/self-study/tasks/t1/results/res1']);
});

test('kết quả lệch đầu vào bị bỏ qua: không ghi, không áp dụng', async () => {
  const target = { kind: 'outline', lesson_id: 'L', goals: ['A'], learner_context: '', foundation_check: false };
  const step = await stepFor(target);
  const calls = fakeServer({
    'GET /api/v1/self-study/tasks/t1/results/res1': () => ({ body: { result_id: 'res1', input_fingerprint: 'f'.repeat(64), payload: items } }),
  });
  let saved = false;
  await assert.rejects(applyCompletedStep({ task_id: 't1', targets: [target], steps: [step] }, step, async () => { saved = true; }), /không khớp/);
  assert.equal(saved, false);
  assert.equal(calls.length, 1);
});

test('đặt Mục từ kết quả AI thay Dàn ý nháp, giữ nháp và bỏ Cảnh của Mục đã mất', () => {
  let record = addOutlineItem(newSelfStudyLesson(), { title: 'Cũ' });
  record = setOutlineItems(record, items);
  assert.deepEqual(activeVersion(record).items.map(item => item.title), ['Mục AI']);
  assert.equal(activeVersion(record).outline_status, 'draft');
  assert.throws(() => setOutlineItems(record, [{ ...items[0], title: '' }]), /tiêu đề/);
  assert.throws(() => setOutlineItems(confirmOutline(record), items), /Dàn ý đã xác nhận/);
});
