// #68 (shared with #70): Learn on the scenes the backend gate built from the shared fixture
// app/backend/tests/fixtures/self_study_math_parts.json. A blocked scene is left out, a blocked question is shown as
// blocked and never answered or scored, the independent parts stay learnable, and an old approval never lets an error through.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { activeVersion, questionFingerprint, updateQuestion } from '../src/shared/storage/selfStudy.js';
import { verifyAssessment } from '../src/shared/api/selfStudyApi.js';
import * as history from '../src/shared/storage/selfStudyHistory.js';
import { acceptedEvidence, assessmentSummary, emptyHistory, learnScenes, submitAttempt, visibleBlocks } from '../src/shared/storage/selfStudyHistory.js';

const fixture = JSON.parse(readFileSync(new URL('../../backend/tests/fixtures/self_study_math_parts.json', import.meta.url), 'utf8'));

const version_ = () => version();
async function version() {
  const scenes = structuredClone(fixture.built);
  for (const scene of scenes) {
    for (const block of scene.blocks) {
      if (block.kind !== 'question' || !block.question.question_id) continue;
      block.question.question_fingerprint = await questionFingerprint(block.question);
      for (const evidence of block.question.evidence) evidence.question_fingerprint = block.question.question_fingerprint;
    }
  }
  return { version_id: 'v1', items: [{ item_id: 'i1', title: 'Mục' }], scenes };
}
const questionsOf = scene => scene.blocks.filter(block => block.kind === 'question').map(block => block.question);
const PROVEN = 'Cho hàm số $y=x^2$. Đạo hàm của hàm số là'; // FF1.1: a proved question's prompt is only the function and the words of its kind
const byPrompt = (scene, prompt) => questionsOf(scene).find(question => question.prompt === prompt);

test('Cảnh có lỗi Toán đã biết hoặc mệnh đề ngoài phạm vi bị loại khỏi Learn; Cảnh độc lập vẫn học được', async () => {
  const scenes = learnScenes(await version());
  assert.deepEqual(scenes.map(scene => scene.title), ['Độc lập đúng', 'Câu hỏi trộn', 'Mệnh đề đúng nhưng lệch đề']);
});

test('trong Cảnh trộn: chặn đúng câu lỗi, giữ phần độc lập và câu chỉ thiếu căn cứ để luyện tập', async () => {
  const mixed = learnScenes(await version())[1];
  const shown = visibleBlocks(mixed, emptyHistory('L', 'v1'));
  assert.deepEqual(shown.map(block => (block.kind === 'question' ? `question:${block.question.prompt}` : block.kind === 'blocked_question' ? `blocked:${block.prompt}` : block.kind)), [
    'text', `question:${PROVEN}`, 'blocked:Câu có đáp án sai', 'question:Câu chỉ thiếu căn cứ',
    'blocked:Câu có đáp án ngoài phạm vi', 'blocked:Câu thiếu phương án',
  ]);
  for (const block of shown.filter(entry => entry.kind === 'blocked_question')) {
    assert.ok(block.problems.length > 0 && !('options' in block) && !('answer_option_id' in block), 'câu bị chặn chỉ hiện lý do, không lộ đáp án');
  }
});

test('câu bị chặn không nộp được và không vào Đánh giá, kể cả khi có căn cứ cũ trỏ tới nó', async () => {
  const mixed = learnScenes(await version())[1];
  const wrong = byPrompt(mixed, 'Câu có đáp án sai');
  assert.throws(() => submitAttempt(emptyHistory('L', 'v1'), mixed.scene_id, wrong, { option_id: wrong.options[0].option_id }, { verified: true }), /bị chặn/);
  const proven = byPrompt(mixed, PROVEN);
  const practice = byPrompt(mixed, 'Câu chỉ thiếu căn cứ');
  const keys = new Set([proven, wrong].map(question => `${question.question_id}:${question.question_fingerprint}`)); // `wrong` as if an old approval still listed it
  let history = submitAttempt(emptyHistory('L', 'v1'), mixed.scene_id, proven, { option_id: proven.answer_option_id }, { verified: true });
  history = submitAttempt(history, mixed.scene_id, practice, { option_id: practice.options[0].option_id });
  assert.deepEqual(assessmentSummary(history, [mixed], keys), { verified: 1, answered: 1, correct: 1, practiceAttempts: 1 });
});

test('fixture: trạng thái từng câu khớp kỳ vọng chung với backend', async () => {
  const mixed = (await version()).scenes[3];
  const states = Object.fromEntries(questionsOf(mixed).map(question => [question.prompt, question.blocked ? 'blocked' : question.evidence.length ? 'verified' : 'practice']));
  assert.deepEqual(states, fixture.expected.questions);
});

test('#70: mệnh đề đúng nhưng lệch hàm, loại câu, miền hay phương án thì vào Luyện tập, không vào mẫu số và không có 0% giả', async () => {
  const off = learnScenes(await version())[2];
  const questions = questionsOf(off);
  assert.deepEqual(Object.fromEntries(questions.map(question => [question.prompt, question.evidence.length ? 'verified' : 'practice'])), fixture.expected.mismatched);
  let history = emptyHistory('L', 'v1');
  for (const question of questions) history = submitAttempt(history, off.scene_id, question, { option_id: question.answer_option_id }); // learnt, never scored
  assert.deepEqual(history.attempts.map(entry => entry.assessment_at_submission), questions.map(() => 'practice_only'));
  assert.deepEqual(assessmentSummary(history, [off], new Set()), { verified: 0, answered: 0, correct: 0, practiceAttempts: questions.length });
});

test('#70/#71: lượt chấm theo duyệt của giáo viên giữ căn cứ cũ khi duyệt bị thu hồi; điểm hiện hành tính lại, câu về Luyện tập', async () => {
  const mixed = learnScenes(await version())[1];
  const practice = byPrompt(mixed, 'Câu chỉ thiếu căn cứ');
  const approved = { ...practice, evidence: [{ evidence_id: 'gv-1', kind: 'teacher_confirmation' }] };
  const key = new Set([`${approved.question_id}:${approved.question_fingerprint}`]);
  let history = submitAttempt(emptyHistory('L', 'v1'), mixed.scene_id, approved, { option_id: approved.answer_option_id }, { verified: true, evidenceIds: ['gv-1'] });
  const scenes = [{ ...mixed, blocks: mixed.blocks.map(block => (block.kind === 'question' && block.question.question_id === approved.question_id ? { ...block, question: approved } : block)) }];
  assert.deepEqual(assessmentSummary(history, scenes, new Set([...key, `${byPrompt(mixed, PROVEN).question_id}:${byPrompt(mixed, PROVEN).question_fingerprint}`])).answered, 1);
  // the server now answers "revoked": the key is gone, the question is practice again and leaves the denominator
  const after = assessmentSummary(history, scenes, new Set());
  assert.deepEqual(after, { verified: 0, answered: 0, correct: 0, practiceAttempts: 1 });
  assert.deepEqual([history.attempts[0].assessment_at_submission, history.attempts[0].evidence_ids], ['correct', ['gv-1']], 'lịch sử giữ căn cứ chấm lúc nộp');
});

test('review #68 + W1 (B2, Q4): sửa tay đáp án của câu bị chặn không gỡ chặn, lý do chặn cũ còn, vẫn không có bằng chứng', async () => {
  const version = await version_();
  const mixed = version.scenes[3];
  const wrong = byPrompt(mixed, 'Câu có đáp án sai');
  const record = { lesson: { lesson_id: 'L', active_version_id: 'v1' }, versions: [{ ...version, outline_status: 'confirmed' }] };
  const before = activeVersion(record).scenes[3].problems.filter(text => text.includes('«Câu có đáp án sai»'));
  const fixed = updateQuestion(record, mixed.scene_id, wrong.question_id, { answer_option_id: wrong.options[0].option_id });
  const scene = activeVersion(fixed).scenes[3];
  const question = byPrompt(scene, 'Câu có đáp án sai');
  assert.deepEqual([question.blocked, question.problems, question.evidence], [true, wrong.problems, []]);
  assert.ok(before.length > 0 && before.every(text => scene.problems.includes(text)), 'lý do chặn cấp Cảnh còn nguyên');
  assert.equal(scene.status, 'needs_review');
});

test('review #68: câu tương đương của một câu bị chặn vẫn hiện (dữ liệu cũ còn liên kết), không chờ lời giải không bao giờ mở được', async () => {
  const mixed = learnScenes(await version())[1];
  const wrong = byPrompt(mixed, 'Câu có đáp án sai');
  const twin = { ...byPrompt(mixed, 'Câu chỉ thiếu căn cứ'), question_id: 'twin', equivalent_of: wrong.question_id };
  const scene = { ...mixed, blocks: [...mixed.blocks, { kind: 'question', question: twin }] };
  assert.ok(visibleBlocks(scene, emptyHistory('L', 'v1')).some(block => block.kind === 'question' && block.question.question_id === 'twin'));
});

// FF1.2: the server alone decides whether a stored machine proof still belongs to its question. The frontend holds no copy of that rule: it sends
// the question, and counts a proof only when the server answers `valid`. The cases and the statuses the server must give are in the shared fixture.
const binding = JSON.parse(readFileSync(new URL('../../backend/tests/fixtures/self_study_binding_cases.json', import.meta.url), 'utf8')).cases;
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test('FF1.2 (AC5): vân tay JS của từng câu dùng chung khớp literal do Python tính, kể cả Unicode và ký tự đặc biệt', async () => {
  assert.ok(binding.length >= 20);
  for (const entry of binding) assert.equal(await questionFingerprint(entry.question), entry.fingerprint, entry.name);
});

const stub = respond => {
  const calls = [];
  globalThis.fetch = async (url, init) => { const body = JSON.parse(init.body); calls.push({ url, body }); return new Response(JSON.stringify(respond(body)), { status: 200 }); };
  return calls;
};
const asked = entry => ({ ...entry.question, question_fingerprint: entry.fingerprint, evidence: [{ evidence_id: 'm1', kind: 'machine_proof', question_id: 'q', question_fingerprint: entry.fingerprint, issued_at: 'x', check: entry.check, claim_hash: 'h' }] });

test('FF1.2 (S4): verifyAssessment gửi nội dung câu đúng các trường đã tạo vân tay, và không gửi gì khác', async () => {
  const entry = binding[0];
  const calls = stub(body => ({ evidence: body.evidence.map(item => ({ evidence_id: item.evidence_id, status: 'valid' })) }));
  await verifyAssessment({ ...asked(entry), hints: ['không gửi'], blocked: false, problems: [], equivalent_of: 'x' });
  assert.equal(calls.length, 1);
  assert.deepEqual(Object.keys(calls[0].body).sort(), ['evidence', 'question', 'question_fingerprint']);
  assert.deepEqual(calls[0].body.question, {
    prompt: entry.question.prompt, conditions: entry.question.conditions, options: entry.question.options,
    answer_option_id: entry.question.answer_option_id, solution_steps: entry.question.solution_steps,
  });
});

test('FF1.2: một câu tự luận không có phương án gửi options và đáp án là null, đúng như vân tay đã tính', async () => {
  const open = { prompt: 'Tự luận', conditions: [], solution_steps: [], question_fingerprint: await questionFingerprint({ prompt: 'Tự luận', conditions: [], solution_steps: [] }),
    evidence: [{ evidence_id: 'm1', kind: 'machine_proof' }] };
  const calls = stub(() => ({ evidence: [] }));
  await verifyAssessment(open);
  assert.deepEqual([calls[0].body.question.options, calls[0].body.question.answer_option_id], [null, null]);
});

test('FF1.2 (xác nhận chuyên môn): chữ ký giáo viên được kiểm trong lượt riêng, không kèm nội dung câu; không lượt nào làm mất kết quả của lượt kia', async () => {
  const entry = binding[0];
  const question = asked(entry);
  question.evidence.push({ evidence_id: 't1', kind: 'teacher_confirmation', signature: 's' });
  const calls = stub(body => ({ evidence: body.evidence.map(item => ({ evidence_id: item.evidence_id, status: item.kind === 'machine_proof' ? 'unknown' : 'valid' })) }));
  const { evidence } = await verifyAssessment(question);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(call => ('question' in call.body)), [true, false]);
  assert.deepEqual(calls.map(call => call.body.evidence.map(item => item.kind)), [['machine_proof'], ['teacher_confirmation']]);
  assert.deepEqual(evidence.map(item => [item.evidence_id, item.status]), [['m1', 'unknown'], ['t1', 'valid']]);
  const onlyTeacher = stub(body => ({ evidence: body.evidence.map(item => ({ evidence_id: item.evidence_id, status: 'valid' })) }));
  await verifyAssessment({ ...question, evidence: [question.evidence[1]] });
  assert.deepEqual([onlyTeacher.length, 'question' in onlyTeacher[0].body], [1, false]);
});

const stored = (...kinds) => ({ question_id: 'q', question_fingerprint: 'f', evidence: kinds.map((kind, at) => ({ evidence_id: `e${at}`, kind })) });
const answered = (question, ...statuses) => acceptedEvidence(question, statuses.map((status, at) => ({ evidence_id: `e${at}`, status, statement: { n: at } })));

test('FF1.2 (S5): Learn chỉ tính bằng chứng khi máy chủ trả valid cho đúng bằng chứng đã lưu', () => {
  const question = stored('machine_proof');
  assert.equal(answered(question, 'valid')?.kind, 'machine_proof');
  for (const status of ['unknown', 'revoked']) assert.equal(answered(question, status), undefined);
  assert.equal(acceptedEvidence(question, []), undefined);
  assert.equal(acceptedEvidence(question, [{ evidence_id: 'khong-co-trong-ban-luu', status: 'valid' }]), undefined, 'một bằng chứng máy chủ trả mà câu không có thì không được tính');
});

test('FF1.2 (S5): giáo viên duyệt vẫn tính khi bằng chứng máy không còn hiệu lực; nhãn máy thắng khi cả hai còn', () => {
  const question = stored('machine_proof', 'teacher_confirmation');
  assert.equal(answered(question, 'unknown', 'valid').kind, 'teacher_confirmation');
  assert.equal(answered(question, 'revoked', 'valid').kind, 'teacher_confirmation');
  assert.equal(answered(question, 'valid', 'valid').kind, 'machine_proof');
  assert.equal(answered(question, 'unknown', 'unknown'), undefined);
});

test('FF1.2 (AC4): chọn bằng chứng không sửa câu, bằng chứng đã lưu hay lịch sử học', () => {
  const question = stored('machine_proof', 'teacher_confirmation');
  const before = structuredClone(question);
  const past = { ...emptyHistory('L', 'v'), attempts: [{ attempt_id: 'a', assessment_at_submission: 'correct' }] };
  const pastBefore = structuredClone(past);
  answered(question, 'unknown', 'valid');
  assert.deepEqual(question, before);
  assert.deepEqual(past, pastBefore);
});

test('FF1.2 (AC1): frontend không còn bản sao quy tắc gắn bằng chứng với đề', () => {
  assert.equal('proofBindsQuestion' in history, false);
  assert.equal('KIND_WORDS' in history, false);
});
