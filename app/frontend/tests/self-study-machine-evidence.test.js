import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptedEvidence } from '../src/shared/storage/selfStudyHistory.js';
import { basisOf, createMachineChecker, evidenceKey, legendOf, machineVerdict } from '../src/features/self-study/machineEvidence.js';

const proof = (id = 'm1', extra = {}) => ({ evidence_id: id, kind: 'machine_proof', question_fingerprint: 'fp', claim_hash: 'h1', ...extra });
const teacher = (id = 't1') => ({ evidence_id: id, kind: 'teacher_confirmation', question_fingerprint: 'fp', signature: 's' });
const question = (extra = {}) => ({
  question_id: 'q1', kind: 'single_choice', prompt: 'Đạo hàm của hàm số $y=x^2$ là', conditions: [], options: [{ option_id: 'a', text: '$2x$' }, { option_id: 'b', text: '$x$' }],
  answer_option_id: 'a', solution_steps: ['Áp dụng quy tắc luỹ thừa.'], hints: ['Gợi ý 1'], question_fingerprint: 'fp', evidence: [proof()], ...extra,
});
const status = (id, state, reason) => ({ evidence_id: id, status: state, ...(reason ? { reason } : {}) });

// ---- the verdict: only what the server answered, for the machine proof the question really holds ----

test('chỉ phán quyết "valid" của máy chủ cho đúng bằng chứng máy của câu mới thành đã kiểm bằng máy', () => {
  assert.deepEqual(machineVerdict(question(), [status('m1', 'valid')]), { valid: true, reason: null });
  assert.equal(machineVerdict(question(), [status('m1', 'unknown', 'Đáp án không còn thuộc đề.')]).valid, false);
  assert.equal(machineVerdict(question(), [status('m1', 'unknown', 'Đáp án không còn thuộc đề.')]).reason, 'Đáp án không còn thuộc đề.');
  assert.equal(machineVerdict(question(), [status('m1', 'revoked')]).valid, false);
  assert.equal(machineVerdict(question(), []).valid, false);
  assert.equal(machineVerdict(question(), undefined).valid, false);
});

test('"valid" của giáo viên hay của bằng chứng không thuộc câu không làm câu thành đã kiểm bằng máy', () => {
  const both = question({ evidence: [proof(), teacher()] });
  assert.equal(machineVerdict(both, [status('m1', 'unknown'), status('t1', 'valid')]).valid, false); // teacher's valid is not the machine's
  assert.equal(machineVerdict(question(), [status('other', 'valid')]).valid, false);                 // an id the question does not hold
  assert.equal(machineVerdict(question({ evidence: [teacher()] }), [status('t1', 'valid')]).valid, false);
});

test('nhãn máy của Workspace trùng với việc Learn chọn bằng chứng máy cho câu đó, mọi tổ hợp', () => {
  const states = ['valid', 'unknown', 'revoked', null];
  for (const machine of states) for (const human of states) {
    const q = question({ evidence: [proof(), teacher()] });
    const statuses = [machine && status('m1', machine), human && status('t1', human)].filter(Boolean);
    assert.equal(machineVerdict(q, statuses).valid, acceptedEvidence(q, statuses)?.kind === 'machine_proof', `${machine}/${human}`);
  }
});

// ---- the key: what the server is asked about, whole, never only an id ----

test('khóa kiểm đổi khi đổi đề, điều kiện, phương án, đáp án, lời giải hay nội dung bằng chứng máy', () => {
  const base = evidenceKey(question());
  const changed = [
    question({ prompt: 'Khác' }), question({ conditions: ['x>0'] }), question({ answer_option_id: 'b' }), question({ solution_steps: ['Khác'] }),
    question({ options: [{ option_id: 'a', text: '$2x$' }, { option_id: 'b', text: '$3x$' }] }),
    question({ evidence: [proof('m1', { claim_hash: 'h2' })] }), question({ evidence: [proof('m2')] }), question({ question_id: 'q2' }),
  ];
  for (const other of changed) assert.notEqual(evidenceKey(other), base);
});

test('khóa kiểm không đổi theo phần máy chủ không xét: gợi ý, lịch sử duyệt, xác nhận giáo viên', () => {
  const base = evidenceKey(question());
  assert.equal(evidenceKey(question({ hints: ['Khác'], approval_history: [{ x: 1 }] })), base);
  assert.equal(evidenceKey(question({ evidence: [proof(), teacher()] })), base);
});

// ---- what is shown ----

test('bốn trạng thái hiển thị và nhãn chưa kiểm của Cảnh chưa mở, mỗi trạng thái một nội dung riêng', () => {
  const q = question();
  assert.equal(basisOf(q, { state: 'none' }).state, 'none');
  assert.equal(basisOf(q, { state: 'unopened' }).state, 'unopened');
  assert.equal(basisOf(q, { state: 'checking' }).state, 'checking');
  assert.equal(basisOf(q, { state: 'failed' }).state, 'unreachable');
  assert.equal(basisOf(q, { state: 'done', statuses: [status('m1', 'valid')] }).state, 'valid');
  const bad = basisOf(q, { state: 'done', statuses: [status('m1', 'unknown', 'Đáp án không còn thuộc đề.')] });
  assert.equal(bad.state, 'unverified');
  assert.match(bad.text, /Đáp án không còn thuộc đề\./);
  const texts = ['none', 'unopened', 'checking', 'failed'].map(name => basisOf(q, { state: name }).text);
  assert.equal(new Set([...texts, bad.text, basisOf(q, { state: 'done', statuses: [status('m1', 'valid')] }).text]).size, 6);
});

test('chỉ trạng thái valid mới có chữ "Cổng toán kiểm chứng"; không bằng chứng máy thì không gọi là đã kiểm', () => {
  const q = question();
  for (const entry of [{ state: 'unopened' }, { state: 'checking' }, { state: 'failed' }, { state: 'done', statuses: [status('m1', 'unknown')] }, { state: 'done', statuses: [status('m1', 'revoked')] }]) {
    assert.doesNotMatch(basisOf(q, entry).text, /Cổng toán kiểm chứng/);
  }
  assert.match(basisOf(q, { state: 'done', statuses: [status('m1', 'valid')] }).text, /Cổng toán kiểm chứng/);
  assert.equal(basisOf(question({ evidence: [teacher()] }), { state: 'none' }).text, 'chưa có phép kiểm máy');
});

test('chú thích câu hỏi: chỉ valid là "đã kiểm bằng máy"; xác nhận giáo viên đã lưu giữ nguyên chữ của nó', () => {
  const q = question();
  assert.equal(legendOf(q, basisOf(q, { state: 'done', statuses: [status('m1', 'valid')] })), 'Câu trắc nghiệm · đã kiểm bằng máy');
  for (const entry of [{ state: 'unopened' }, { state: 'checking' }, { state: 'failed' }, { state: 'done', statuses: [status('m1', 'unknown')] }]) {
    assert.equal(legendOf(q, basisOf(q, entry)), 'Câu trắc nghiệm · đáp án chưa xác minh');
  }
  const both = question({ evidence: [proof(), teacher()] });
  assert.equal(legendOf(both, basisOf(both, { state: 'done', statuses: [status('m1', 'unknown')] })), 'Câu trắc nghiệm · giáo viên đã duyệt đáp án');
  const only = question({ evidence: [teacher()] });
  assert.equal(legendOf(only, basisOf(only, { state: 'none' })), 'Câu trắc nghiệm · giáo viên đã duyệt đáp án');
  const none = question({ evidence: [] });
  assert.equal(legendOf(none, basisOf(none, { state: 'none' })), 'Câu trắc nghiệm · đáp án chưa xác minh');
});

// ---- the checker: only questions of an open scene, one request at a time, results by content ----

const later = () => new Promise(resolve => setImmediate(resolve));
function harness(verify) {
  const calls = [];
  const changes = [];
  const checker = createMachineChecker({
    verify: async asked => { calls.push(asked); return verify(asked, calls.length); },
    onChange: () => changes.push(1),
  });
  return { checker, calls, changes };
}
const scenesOf = (...entries) => entries.map(([sceneId, ...questions]) => ({ sceneId, questions }));
const settle = async () => { for (let n = 0; n < 6; n += 1) await later(); };
const valid = async asked => ({ evidence: asked.evidence.map(entry => status(entry.evidence_id, 'valid')) });

test('Cảnh chưa mở không bị kiểm; mở thì mỗi câu có bằng chứng máy được kiểm đúng một lần, từng câu một', async () => {
  let running = 0;
  let overlap = false;
  const { checker, calls } = harness(async asked => { running += 1; overlap ||= running > 1; await later(); running -= 1; return valid(asked); });
  const q1 = question();
  const q2 = question({ question_id: 'q2', evidence: [proof('m2')] });
  const q3 = question({ question_id: 'q3', evidence: [teacher('t3')] });
  const scenes = scenesOf(['s1', q1, q2, q3], ['s2', question({ question_id: 'q4', evidence: [proof('m4')] })]);
  checker.sync(scenes);
  await settle();
  assert.equal(calls.length, 0);
  assert.equal(checker.read('s1', q1).state, 'unopened');
  checker.open('s1');
  checker.sync(scenes);
  await settle();
  assert.equal(calls.length, 2); // q1 and q2, not q3 (no machine proof) and not s2 (closed)
  assert.equal(overlap, false);
  assert.equal(checker.read('s1', q1).state, 'done');
  assert.equal(checker.read('s1', q3).state, 'none');
  assert.equal(checker.read('s2', scenes[1].questions[0]).state, 'unopened');
  assert.deepEqual(calls[0].evidence.map(entry => entry.kind), ['machine_proof']);
});

test('chỉ gửi bằng chứng máy: xác nhận giáo viên của câu không đi cùng, nên mỗi câu một lượt gọi', async () => {
  const { checker, calls } = harness(valid);
  const q = question({ evidence: [proof(), teacher()] });
  checker.open('s1');
  checker.sync(scenesOf(['s1', q]));
  await settle();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].evidence.map(entry => entry.evidence_id), ['m1']);
});

test('cùng nội dung thì không kiểm lại trong phiên, kể cả khi sync nhiều lần hoặc mở lại Cảnh', async () => {
  const { checker, calls } = harness(valid);
  const scenes = scenesOf(['s1', question()]);
  checker.open('s1');
  for (let n = 0; n < 3; n += 1) { checker.sync(scenes); await settle(); }
  checker.open('s1');
  checker.sync(scenes);
  await settle();
  assert.equal(calls.length, 1);
});

test('đang kiểm thì báo "checking", và không gửi trùng khi sync lại giữa chừng', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { checker, calls } = harness(async asked => { await gate; return valid(asked); });
  const q = question();
  checker.open('s1');
  checker.sync(scenesOf(['s1', q]));
  await settle();
  checker.sync(scenesOf(['s1', q]));
  assert.equal(checker.read('s1', q).state, 'checking');
  assert.equal(calls.length, 1);
  release();
  await settle();
  assert.equal(checker.read('s1', q).state, 'done');
  assert.equal(calls.length, 1); // the sync made while it was in flight did not ask a second time
});

test('một câu mới thêm khi lượt kiểm trước chưa xong thì chờ tới lượt, không chạy song song', async () => {
  let running = 0;
  let overlap = false;
  const { checker, calls } = harness(async asked => { running += 1; overlap ||= running > 1; await later(); await later(); running -= 1; return valid(asked); });
  const first = question();
  const second = question({ question_id: 'q2', evidence: [proof('m2')] });
  checker.open('s1');
  checker.sync(scenesOf(['s1', first]));
  await later();
  checker.sync(scenesOf(['s1', first, second])); // the teacher added a question while the first is still being proved
  await settle();
  assert.equal(calls.length, 2);
  assert.equal(overlap, false);
  assert.equal(checker.read('s1', second).state, 'done');
});

test('kết quả đến muộn sau khi sửa câu không áp vào nội dung mới; nội dung mới được kiểm riêng', async () => {
  const gates = [];
  const { checker, calls } = harness(asked => new Promise(resolve => gates.push(() => resolve({ evidence: asked.evidence.map(entry => status(entry.evidence_id, 'valid')) }))));
  const before = question();
  const after = question({ evidence: [proof('m9', { claim_hash: 'h9' })], answer_option_id: 'b' }); // edited: the answer changed and a new proof replaced the old one
  checker.open('s1');
  checker.sync(scenesOf(['s1', before]));
  await settle();
  checker.sync(scenesOf(['s1', after]));
  assert.equal(checker.read('s1', after).state, 'checking'); // not 'done' from the old request
  gates[0](); // the OLD answer arrives late
  await settle();
  assert.equal(checker.read('s1', after).state, 'checking');
  assert.equal(calls.length, 2);
  gates[1]();
  await settle();
  assert.equal(checker.read('s1', after).state, 'done');
});

test('kết quả muộn của bằng chứng bị thay (cùng đề, bằng chứng đổi) không nhãn cho bằng chứng mới', async () => {
  const gates = [];
  const { checker } = harness(asked => new Promise(resolve => gates.push(() => resolve({ evidence: asked.evidence.map(entry => status(entry.evidence_id, 'valid')) }))));
  const old = question();
  const replaced = question({ evidence: [proof('m1', { claim_hash: 'khac' })] }); // same ids, other proof content
  checker.open('s1');
  checker.sync(scenesOf(['s1', old]));
  await settle();
  checker.sync(scenesOf(['s1', replaced]));
  gates[0]();
  await settle();
  assert.notEqual(checker.read('s1', replaced).state, 'done');
});

test('đổi sang Cảnh khác khi kết quả chưa về: kết quả cũ vẫn chỉ thuộc nội dung của nó, Cảnh mới chỉ kiểm khi được mở', async () => {
  const gates = [];
  const { checker, calls } = harness(asked => new Promise(resolve => gates.push(() => resolve({ evidence: asked.evidence.map(entry => status(entry.evidence_id, 'valid')) }))));
  const a = question();
  const b = question({ question_id: 'qb', evidence: [proof('mb')] });
  const scenes = scenesOf(['s1', a], ['s2', b]);
  checker.open('s1');
  checker.sync(scenes);
  await settle();
  gates[0]();
  await settle();
  assert.equal(checker.read('s2', b).state, 'unopened');
  assert.equal(calls.length, 1);
  checker.open('s2');
  checker.sync(scenes);
  await settle();
  assert.equal(calls.length, 2);
  gates[1]();
  await settle();
  assert.equal(checker.read('s1', a).state, 'done');
  assert.equal(checker.read('s2', b).state, 'done');
});

test('Cảnh bị xóa khỏi danh sách thì không còn được kiểm; kết quả muộn của nó không báo thay đổi', async () => {
  const gates = [];
  const { checker, changes } = harness(asked => new Promise(resolve => gates.push(() => resolve(valid(asked)))));
  checker.open('s1');
  checker.sync(scenesOf(['s1', question()]));
  await settle();
  checker.sync(scenesOf()); // the scene was removed
  const seen = changes.length;
  gates[0]();
  await settle();
  assert.equal(changes.length, seen);
});

test('lỗi gọi máy chủ: trạng thái failed, không bao giờ valid; không thử lặp vô hạn; mở lại Cảnh thì thử lại', async () => {
  let fail = true;
  const { checker, calls } = harness(async asked => { if (fail) throw new Error('mất kết nối'); return valid(asked); });
  const q = question();
  const scenes = scenesOf(['s1', q]);
  checker.open('s1');
  for (let n = 0; n < 3; n += 1) { checker.sync(scenes); await settle(); }
  assert.equal(checker.read('s1', q).state, 'failed');
  assert.equal(calls.length, 1);
  fail = false;
  checker.open('s1'); // the teacher opens the scene again
  checker.sync(scenes);
  await settle();
  assert.equal(calls.length, 2);
  assert.equal(checker.read('s1', q).state, 'done');
});

test('bỏ checker: kết quả đến sau đó không báo thay đổi và không gọi thêm', async () => {
  const gates = [];
  const { checker, calls, changes } = harness(asked => new Promise(resolve => gates.push(() => resolve(valid(asked)))));
  checker.open('s1');
  checker.sync(scenesOf(['s1', question(), question({ question_id: 'q2', evidence: [proof('m2')] })]));
  await settle();
  checker.dispose();
  const seen = changes.length;
  gates[0]();
  await settle();
  assert.equal(changes.length, seen);
  assert.equal(calls.length, 1);
});

test('phán quyết unknown của máy chủ đến thì hiện "unverified" kèm lý do máy chủ, không tự diễn giải', async () => {
  const { checker } = harness(async asked => ({ evidence: asked.evidence.map(entry => status(entry.evidence_id, 'unknown', 'Đáp án không còn thuộc đề.')) }));
  const q = question();
  checker.open('s1');
  checker.sync(scenesOf(['s1', q]));
  await settle();
  const basis = basisOf(q, checker.read('s1', q));
  assert.equal(basis.state, 'unverified');
  assert.match(basis.text, /Đáp án không còn thuộc đề\./);
});
