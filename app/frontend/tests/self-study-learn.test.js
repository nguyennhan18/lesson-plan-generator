import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assessmentSummary, emptyHistory, HistorySaveError, learnScenes, loadHistory, moveTo, openHint, openSolution, questionHistory, resolvePosition, saveHistory, submitAttempt, visibleBlocks,
} from '../src/shared/storage/selfStudyHistory.js';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';

const fakeDb = installFakeIndexedDB();
const LESSON = 'lesson-1';

const question = (id, extra = {}) => ({
  question_id: id, kind: 'single_choice', prompt: 'Tính', conditions: [], hints: ['g1', 'g2'], solution_steps: ['b1'], evidence: [],
  options: ['a', 'b', 'c', 'd'].map(option_id => ({ option_id, text: option_id })), answer_option_id: 'b', question_fingerprint: `fp-${id}-1`, ...extra,
});
const scene = (id, itemId, blocks, status = 'ready') => ({ scene_id: id, item_id: itemId, title: id, stage: 'practice', blocks, status, origin: 'ai', problems: [] });

test('gợi ý mở từng mức theo thứ tự; mở lại mức đã mở không ghi thêm', () => {
  const q = question('q1');
  let history = emptyHistory(LESSON, 'v1');
  assert.throws(() => openHint(history, 's1', q, 1), /từng mức/);
  history = openHint(history, 's1', q, 0);
  assert.equal(openHint(history, 's1', q, 0), history);
  history = openHint(history, 's1', q, 1);
  assert.deepEqual(history.events.map(event => [event.kind, event.hint_index, event.question_id, event.question_fingerprint]), [['hint_opened', 0, 'q1', 'fp-q1-1'], ['hint_opened', 1, 'q1', 'fp-q1-1']]);
  assert.throws(() => openHint(history, 's1', q, 2), /Không có mức/);
});

test('phân biệt tự giải với trả lời sau khi xem lời giải, không tự chấm đúng sai', () => {
  const q = question('q1');
  let history = submitAttempt(emptyHistory(LESSON, 'v1'), 's1', q, { option_id: 'a' });
  history = openSolution(history, 's1', q);
  history = submitAttempt(history, 's1', q, { option_id: 'b' });
  const { attempts, solutionOpened } = questionHistory(history, q);
  assert.deepEqual(attempts.map(entry => [entry.solution_seen, entry.assessment_at_submission, entry.scene_id]), [[false, 'practice_only', 's1'], [true, 'practice_only', 's1']]);
  assert.equal(solutionOpened, true);
  assert.throws(() => submitAttempt(history, 's1', q, { option_id: 'z' }), /chọn một phương án/);
  assert.throws(() => submitAttempt(history, 's1', question('t', { kind: 'self_check', options: undefined }), { text: '  ' }), /viết câu trả lời/);
});

test('câu tương đương chỉ hiện sau khi xem lời giải của câu gốc, và lượt làm được đánh dấu kiểm tra lại', () => {
  const base = question('q1');
  const twin = question('q2', { equivalent_of: 'q1' });
  const practice = scene('s1', 'i1', [{ kind: 'question', question: base }, { kind: 'question', question: twin }]);
  let history = emptyHistory(LESSON, 'v1');
  assert.deepEqual(visibleBlocks(practice, history).map(block => block.question.question_id), ['q1']);
  history = openSolution(history, 's1', base);
  assert.deepEqual(visibleBlocks(practice, history).map(block => block.question.question_id), ['q1', 'q2']);
  history = submitAttempt(history, 's1', twin, { option_id: 'b' });
  assert.equal(history.attempts[0].recheck_of, 'q1');
});

test('câu đã sửa (dấu vân tay mới) bắt đầu lịch sử mới, lịch sử cũ giữ riêng và truy về đúng câu', () => {
  const old = question('q1');
  let history = openHint(submitAttempt(emptyHistory(LESSON, 'v1'), 's1', old, { option_id: 'a' }), 's1', old, 0);
  const edited = question('q1', { question_fingerprint: 'fp-q1-2' });
  const view = questionHistory(history, edited);
  assert.deepEqual([view.hintsOpened, view.attempts.length, view.solutionOpened, view.earlierVersionEntries], [0, 0, false, 2]);
  history = openHint(history, 's1', edited, 0); // the first hint of the new version opens again
  assert.equal(questionHistory(history, edited).hintsOpened, 1);
  assert.equal(questionHistory(history, old).hintsOpened, 1);
});

test('thứ tự học theo Mục, cảnh bị chặn bị bỏ, vị trí cũ không còn thì bắt đầu từ đầu và nói rõ', () => {
  const version = {
    items: [{ item_id: 'i1' }, { item_id: 'i2' }],
    scenes: [scene('b', 'i2', []), scene('x', 'i1', [], 'blocked'), scene('a', 'i1', []), scene('c', 'i1', [])],
  };
  const scenes = learnScenes(version);
  assert.deepEqual(scenes.map(entry => entry.scene_id), ['a', 'c', 'b']);
  assert.deepEqual(resolvePosition(scenes, moveTo(emptyHistory(LESSON, 'v1'), 'c', 3)), { sceneIndex: 1, stepIndex: 3, lost: false });
  assert.deepEqual(resolvePosition(scenes, moveTo(emptyHistory(LESSON, 'v1'), 'gone', 1)), { sceneIndex: 0, stepIndex: 0, lost: true });
  assert.deepEqual(resolvePosition(scenes, emptyHistory(LESSON, 'v1')), { sceneIndex: 0, stepIndex: 0, lost: false });
});

test('lưu và mở lại lịch sử đúng vị trí; mỗi phiên bản nội dung có bản ghi riêng', async () => {
  const q = question('q1');
  const saved = await saveHistory(submitAttempt(moveTo(emptyHistory(LESSON, 'v1'), 's2', 1), 's2', q, { option_id: 'a' }));
  assert.equal(saved.revision, 1);
  const again = await loadHistory(LESSON, 'v1');
  assert.deepEqual([again.position, again.attempts.length], [{ scene_id: 's2', step_index: 1 }, 1]);
  const other = await loadHistory(LESSON, 'v2');
  assert.deepEqual([other.attempts.length, other.position, other.revision], [0, null, 0]);
});

test('hai tab cùng ghi: lượt của cả hai đều còn, không bên nào ghi đè bên kia', async () => {
  const q = question('q9');
  const base = await saveHistory(emptyHistory(LESSON, 'v-two-tabs'));
  const tabA = submitAttempt(base, 's1', q, { option_id: 'a' });
  const tabB = openSolution(base, 's1', q);
  await saveHistory(tabA);
  const merged = await saveHistory(tabB);
  assert.deepEqual([merged.attempts.length, merged.events.length], [1, 1]);
  assert.deepEqual((await loadHistory(LESSON, 'v-two-tabs')).attempts.map(entry => entry.attempt_id), tabA.attempts.map(entry => entry.attempt_id));
});

test('đầy bộ nhớ: báo lỗi rõ, không báo lưu thành công và bản đang mở không mất', async () => {
  const q = question('q8');
  const history = submitAttempt(emptyHistory(LESSON, 'v-quota'), 's1', q, { option_id: 'a' });
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await assert.rejects(() => saveHistory(history), error => error instanceof HistorySaveError && error.reason === 'quota');
  assert.equal(history.attempts.length, 1);
  assert.equal((await loadHistory(LESSON, 'v-quota')).attempts.length, 0);
});

const proved = q => ({ ...q, evidence: [{ evidence_id: `e-${q.question_id}` }] });
const keyOf = q => `${q.question_id}:${q.question_fingerprint}`;

test('câu đã kiểm chứng được chấm đúng/sai; câu chưa xác minh chỉ ghi lựa chọn, không đúng/sai', () => {
  const sure = proved(question('v1'));
  const unsure = question('u1');
  let history = submitAttempt(emptyHistory(LESSON, 'v1'), 's1', sure, { option_id: 'b' }, { verified: true });
  history = submitAttempt(history, 's1', sure, { option_id: 'a' }, { verified: true });
  history = submitAttempt(history, 's1', unsure, { option_id: 'a' });
  assert.deepEqual(history.attempts.map(entry => [entry.assessment_at_submission, entry.evidence_ids.length]), [['correct', 1], ['incorrect', 1], ['practice_only', 0]]);
});

test('Đánh giá chỉ tính câu đã kiểm chứng ở lần đầu; luyện tập không vào mẫu số; chưa có câu nào thì không có số', () => {
  const sure = proved(question('v1'));
  const unsure = question('u1');
  const scenes = [scene('s1', 'i1', [{ kind: 'question', question: sure }, { kind: 'question', question: unsure }])];
  const verifiedKeys = new Set([keyOf(sure)]);
  let history = emptyHistory(LESSON, 'v1');
  assert.deepEqual(assessmentSummary(history, scenes, verifiedKeys), { verified: 1, answered: 0, correct: 0, practiceAttempts: 0 });
  history = submitAttempt(history, 's1', unsure, { option_id: 'a' });
  history = submitAttempt(history, 's1', sure, { option_id: 'a' }, { verified: true });
  history = submitAttempt(history, 's1', sure, { option_id: 'b' }, { verified: true });
  assert.deepEqual(assessmentSummary(history, scenes, verifiedKeys), { verified: 1, answered: 1, correct: 0, practiceAttempts: 1 });
  assert.deepEqual(assessmentSummary(history, scenes, new Set()), { verified: 0, answered: 0, correct: 0, practiceAttempts: 3 }); // proof withdrawn: all practice, no denominator
});

test('lượt làm lúc chưa xác minh không bị chấm lại sau này; lượt sau khi xem lời giải không tính là tự giải', () => {
  const sure = proved(question('v1'));
  const scenes = [scene('s1', 'i1', [{ kind: 'question', question: sure }])];
  const keys = new Set([keyOf(sure)]);
  let history = submitAttempt(emptyHistory(LESSON, 'v1'), 's1', sure, { option_id: 'a' }); // sent before verification finished
  assert.deepEqual(assessmentSummary(history, scenes, keys), { verified: 1, answered: 0, correct: 0, practiceAttempts: 0 });
  history = openSolution(history, 's1', sure);
  history = submitAttempt(history, 's1', sure, { option_id: 'b' }, { verified: true }); // after the solution: not a first unaided try
  assert.equal(assessmentSummary(history, scenes, keys).answered, 0);
});
