import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  activeVersion, addOutlineItem, confirmOutline, newSelfStudyLesson, setOutlineItems, updateLessonInfo,
} from '../src/shared/storage/selfStudy.js';
import {
  applyCompletedStep, connectOnce, createTask, factsFromImport, findLessonTask, fingerprintOf, MAX_FACTS, MAX_FACT_CHARS, outlineTarget, refreshTask, SelfStudyApiError, startSession, withinFactLimits,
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

test('phiên (#79): đã có quyền khôi phục thì nối lại chủ cũ bằng bind, không enroll', async () => {
  const calls = fakeServer({
    'POST /api/v1/session': () => ({}),
    'POST /api/v1/self-study/recovery': body => ({ body: { recovery_status: body.action === 'bind' ? 'bound' : 'enrolled' } }),
  });
  assert.equal(await startSession(), 'bound');
  assert.deepEqual(calls, ['POST /api/v1/session', 'POST /api/v1/self-study/recovery']);
});

test('phiên (#79): chưa có quyền khôi phục thì KHÔNG tự đăng ký; chỉ đăng ký sau thao tác xác nhận rõ (startNew)', async () => {
  const actions = [];
  fakeServer({
    'POST /api/v1/session': () => ({}),
    'POST /api/v1/self-study/recovery': body => { actions.push(body.action); return body.action === 'bind' ? error(401, 'recovery_required')() : { body: { recovery_status: 'enrolled' } }; },
  });
  assert.equal(await startSession(), 'enroll_required');
  assert.deepEqual(actions, ['bind'], 'mở panel không tạo chủ mới');
  assert.equal(await startSession({ startNew: true }), 'enrolled');
  assert.deepEqual(actions, ['bind', 'enroll']);
});

test('phiên (#79): hai panel/tab cùng nối một lúc chỉ gọi một lần, kể cả khi chưa có quyền', async () => {
  const calls = fakeServer({
    'POST /api/v1/session': () => ({}),
    'POST /api/v1/self-study/recovery': error(401, 'recovery_required'),
  });
  const [a, b] = await Promise.all([connectOnce(), connectOnce()]);
  assert.deepEqual([a, b], ['enroll_required', 'enroll_required']);
  assert.equal(calls.length, 2);
});

test('theo dõi (#79): hết phiên 24 giờ khi đang theo dõi thì nối lại bằng bind và đọc lại đúng tác vụ, không tạo tác vụ mới', async () => {
  let reads = 0;
  const calls = fakeServer({
    'GET /api/v1/self-study/tasks/t1': () => (++reads === 1 ? error(401, 'session_expired')() : { body: { task_id: 't1', state: 'running' } }),
    'POST /api/v1/session': () => ({}),
    'POST /api/v1/self-study/recovery': body => ({ body: { recovery_status: body.action === 'bind' ? 'bound' : 'enrolled' } }),
  });
  const reconnected = [];
  const result = await refreshTask('t1', async () => { reconnected.push(await connectOnce() === 'bound'); return reconnected.at(-1); });
  assert.deepEqual(result, { task: { task_id: 't1', state: 'running' }, offline: false });
  assert.deepEqual(reconnected, [true]);
  assert.ok(!calls.some(call => call === 'POST /api/v1/self-study/tasks'), 'không gửi yêu cầu tạo trùng');
});

test('theo dõi (#79): hết phiên mà không còn quyền khôi phục thì không đăng ký chủ mới và không đọc lại', async () => {
  const calls = fakeServer({
    'GET /api/v1/self-study/tasks/t1': error(401, 'session_expired'),
    'POST /api/v1/session': () => ({}),
    'POST /api/v1/self-study/recovery': error(401, 'recovery_unavailable'),
  });
  const result = await refreshTask('t1', async () => { try { await connectOnce(); return true; } catch { return false; } });
  assert.deepEqual(result, { task: null, offline: false });
  assert.equal(calls.filter(call => call.includes('recovery')).length, 1);
  assert.equal(calls.filter(call => call === 'GET /api/v1/self-study/tasks/t1').length, 1);
});

test('theo dõi (#79): mất mạng giữ tác vụ đang xem và báo offline; lỗi khác được ném lại', async () => {
  globalThis.fetch = async () => { throw new TypeError('network'); };
  assert.deepEqual(await refreshTask('t1', async () => true), { task: null, offline: true });
  fakeServer({ 'GET /api/v1/self-study/tasks/t1': error(500, 'internal') });
  await assert.rejects(refreshTask('t1', async () => true), e => e.code === 'internal');
});

test('JSON POST đi qua client chung postJson: giữ Content-Type và mã lỗi của hợp đồng lỗi', async () => {
  let seen;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ detail: { code: 'task_conflict', message: 'm', request_id: 'r' } }), { status: 409 }); };
  await assert.rejects(createTask({ targets: [], initial_cap: 1, request_id: 'x' }), e => e instanceof SelfStudyApiError && e.code === 'task_conflict' && e.status === 409 && e.requestId === 'r');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['Content-Type'], 'application/json');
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
  await applyCompletedStep(task, step, async payload => { order.push(`save:${payload[0].title}`); }, 'outline');
  assert.deepEqual(order, ['save:Mục AI', 'receipt:applied']);
  assert.equal(calls.length, 2);
});

test('ghi vào trình duyệt lỗi thì không gửi biên nhận, kết quả vẫn còn trên máy chủ', async () => {
  const target = { kind: 'outline', lesson_id: 'L', goals: ['A'], learner_context: '', foundation_check: false };
  const step = await stepFor(target);
  const calls = fakeServer({
    'GET /api/v1/self-study/tasks/t1/results/res1': () => ({ body: { result_id: 'res1', input_fingerprint: step.input_fingerprint, payload: items } }),
  });
  await assert.rejects(applyCompletedStep({ task_id: 't1', targets: [target], steps: [step] }, step, async () => { throw new Error('đầy bộ nhớ'); }, 'outline'), /đầy bộ nhớ/);
  assert.deepEqual(calls, ['GET /api/v1/self-study/tasks/t1/results/res1']);
});

test('kết quả lệch đầu vào bị bỏ qua: không ghi, không áp dụng', async () => {
  const target = { kind: 'outline', lesson_id: 'L', goals: ['A'], learner_context: '', foundation_check: false };
  const step = await stepFor(target);
  const calls = fakeServer({
    'GET /api/v1/self-study/tasks/t1/results/res1': () => ({ body: { result_id: 'res1', input_fingerprint: 'f'.repeat(64), payload: items } }),
  });
  let saved = false;
  await assert.rejects(applyCompletedStep({ task_id: 't1', targets: [target], steps: [step] }, step, async () => { saved = true; }, 'outline'), /không khớp/);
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


// #82: facts of the person's documents. The server rebuilds each fact from its own stored source and accepts only an identical one,
// so this builder must give exactly the server's shape (same literals as tests/test_self_study_outline_executor.py FACT_A / FACT_B).
const SOURCE = { source_id: 's-1', content_sha256: 'a'.repeat(64), display_name: 'bai.pptx' };
const imported = (units, references = []) => ({ source: SOURCE, units, references, warnings: [] });
const unit = (extra = {}) => ({ unit_id: 'u-1', kind: 'paragraph', text: 'Hàm số $y=x^3-3x$ có hai điểm cực trị', rows: null, locator: { kind: 'slide', index: 1 }, status: 'clear', reason: null, ...extra });

test('dữ kiện: đoạn rõ và bảng rõ thành dữ kiện đúng dạng máy chủ; phần chưa rõ và hình chưa đối chiếu không bao giờ thành dữ kiện', () => {
  const { facts, pending } = factsFromImport(imported([
    unit(),
    unit({ unit_id: 't-1', kind: 'table', text: 'x | y\'\n-1 | 0', rows: [['x', "y'"], ['-1', '0']], locator: { kind: 'slide', index: 2 } }),
    unit({ unit_id: 'u-2', status: 'unclear', reason: 'công thức nhúng' }),
  ], [
    { ref_id: 'r-1', figure_kind: 'raster', locator: { kind: 'slide', index: 1, snapshot_sha256: null }, crop: { asset_id: 'c', x: 0, y: 0, width: 1, height: 1 }, status: 'needs_condition_review', nearby_text: 'x' },
  ]));
  assert.deepEqual(facts, [
    { fact_id: 'u-1', source_id: 's-1', original_sha256: 'a'.repeat(64), display_name: 'bai.pptx', kind: 'paragraph', text: 'Hàm số $y=x^3-3x$ có hai điểm cực trị', locator: { kind: 'slide', index: 1 }, status: 'clear' },
    { fact_id: 't-1', source_id: 's-1', original_sha256: 'a'.repeat(64), display_name: 'bai.pptx', kind: 'table', text: 'x | y\'\n-1 | 0', rows: [['x', "y'"], ['-1', '0']], locator: { kind: 'slide', index: 2 }, status: 'clear' },
  ]);
  assert.deepEqual(pending, { text: 1, figures: 1 });
});

test('dữ kiện: hình đã đối chiếu thành dữ kiện hình; vị trí DOCX giữ snapshot_sha256, đoạn DOCX không trang giữ locator null', () => {
  const { facts } = factsFromImport(imported([unit({ locator: null })], [
    { ref_id: 'r-1', figure_kind: 'raster', locator: { kind: 'page', index: 3, snapshot_sha256: 'b'.repeat(64) }, crop: { asset_id: 'c', x: 0, y: 0, width: 1, height: 1 }, status: 'resolved', nearby_text: null },
    { ref_id: 'r-2', figure_kind: 'raster', locator: { kind: 'page', index: 3, snapshot_sha256: 'b'.repeat(64) }, crop: null, status: 'resolved', nearby_text: 'x' },
  ]));
  assert.equal(facts[0].locator, null);
  assert.deepEqual(facts[1], { fact_id: 'r-1', source_id: 's-1', original_sha256: 'a'.repeat(64), display_name: 'bai.pptx', kind: 'figure', figure_kind: 'raster', text: '', locator: { kind: 'page', index: 3, snapshot_sha256: 'b'.repeat(64) }, status: 'resolved' });
  assert.equal(facts.length, 2, 'hình thiếu vùng cắt không thành dữ kiện dù ghi resolved');
});

test('dữ kiện: outlineTarget chỉ mang source_facts khi có; giới hạn số lượng và độ dài khớp máy chủ', () => {
  const base = { lessonId: 'L', goals: ['g'], learnerContext: '', foundationCheck: false };
  assert.equal('source_facts' in outlineTarget(base), false);
  const fact = factsFromImport(imported([unit()])).facts[0];
  assert.deepEqual(outlineTarget({ ...base, sourceFacts: [fact] }).source_facts, [fact]);
  assert.deepEqual([MAX_FACTS, MAX_FACT_CHARS], [60, 30000]);
  assert.deepEqual(withinFactLimits(Array.from({ length: 61 }, () => fact)), { ok: false, reason: 'Tối đa 60 dữ kiện mỗi lần.' });
  assert.equal(withinFactLimits([{ ...fact, text: 'x'.repeat(30001) }]).ok, false);
  assert.deepEqual(withinFactLimits([fact]), { ok: true });
});

// W3 (B4): a result is applied only on the screen of its own kind; a refused result writes nothing and tells nobody.
const scenesStep = { step_id: 's1', lesson_id: 'L', item_id: 'i1', kind: 'scenes', state: 'completed', result_id: 'res1', input_fingerprint: 'f'.repeat(64) };
const scenesTargetFor = { kind: 'scenes', lesson_id: 'L', item_ids: ['i1'] };

test('kết quả bước Cảnh không áp dụng được ở màn Dàn ý: không đọc, không ghi, không biên nhận', async () => {
  const calls = fakeServer({});
  let saved = false;
  await assert.rejects(applyCompletedStep({ task_id: 't1', targets: [scenesTargetFor], steps: [scenesStep] }, scenesStep, async () => { saved = true; }, 'outline'), error => error.code === 'wrong_kind');
  assert.equal(saved, false);
  assert.deepEqual(calls, []);
});

test('kết quả bước Dàn ý không áp dụng được ở màn Cảnh', async () => {
  const target = { kind: 'outline', lesson_id: 'L', goals: ['A'], learner_context: '', foundation_check: false };
  const step = await stepFor(target);
  const calls = fakeServer({});
  let saved = false;
  await assert.rejects(applyCompletedStep({ task_id: 't1', targets: [target], steps: [step] }, step, async () => { saved = true; }, 'scenes'), error => error.code === 'wrong_kind');
  assert.equal(saved, false);
  assert.deepEqual(calls, []);
});

test('thiếu loại bước mong đợi thì từ chối, không đoán', async () => {
  fakeServer({});
  await assert.rejects(applyCompletedStep({ task_id: 't1', targets: [scenesTargetFor], steps: [scenesStep] }, scenesStep, async () => {}), error => error.code === 'wrong_kind');
});

test('màn Dàn ý chỉ lấy tác vụ có mục tiêu `outline` của chính bài, không lấy tác vụ Cảnh mới hơn', () => {
  const scenesTask = { task_id: 'new', targets: [{ kind: 'scenes', lesson_id: 'L', item_ids: ['i1'] }] };
  const outlineTask = { task_id: 'old', targets: [{ kind: 'outline', lesson_id: 'L' }] };
  assert.equal(findLessonTask([scenesTask, outlineTask], 'outline', 'L').task_id, 'old');
  assert.equal(findLessonTask([scenesTask, outlineTask], 'scenes', 'L').task_id, 'new');
  assert.equal(findLessonTask([scenesTask], 'outline', 'L'), undefined);
  assert.equal(findLessonTask([outlineTask], 'outline', 'khác'), undefined);
});
