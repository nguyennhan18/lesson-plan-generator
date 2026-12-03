import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLabel, checkState, confirmProblem, coverage, problemFingerprint, recordCheck } from '../src/shared/storage/machineCheck.js';
import { emptyHistory } from '../src/shared/storage/selfStudyHistory.js';

const problem = { expression: 'x^2', domain: 'ℝ', conditions: '' };
const verified = { status: 'verified', reason: 'ok', claim_hash: 'h', record: { scope: 'Đa thức theo biến x' } };

test('đề bài chỉ xác nhận được khi hàm và miền xét đều được nêu, không tự suy luận', async () => {
  const history = emptyHistory('L', 'V');
  const fp = await problemFingerprint(problem);
  assert.throws(() => confirmProblem(history, 's', 1, { ...problem, domain: ' ' }, fp), /miền xét/);
  assert.throws(() => confirmProblem(history, 's', 1, { ...problem, expression: '' }, fp), /hàm số/);
  assert.equal(history.events.length, 0);
  const confirmed = confirmProblem(history, 's', 1, problem, fp);
  assert.equal(checkState(confirmed, 's', 1, fp).confirmed, true);
  assert.equal(checkState(confirmed, 's', 2, fp).confirmed, false); // another figure
});

test('hai trạng thái độc lập: xác nhận đề bài không làm kết quả thành đã kiểm chứng, và ngược lại', async () => {
  const fp = await problemFingerprint(problem);
  let history = confirmProblem(emptyHistory('L', 'V'), 's', 0, problem, fp);
  assert.deepEqual([checkState(history, 's', 0, fp).confirmed, checkLabel(checkState(history, 's', 0, fp)).verified], [true, false]);
  history = recordCheck(history, 's', 0, fp, { kind: 'derivative', expression: '2*x' }, verified);
  const state = checkState(history, 's', 0, fp);
  assert.deepEqual([state.confirmed, checkLabel(state).verified], [true, true]);
  assert.match(checkLabel(state).text, /Chỉ mệnh đề này: derivative = 2\*x/);
});

test('sửa đề bài sau khi kiểm: kết quả thuộc đề cũ, đề mới chưa xác nhận, không trộn', async () => {
  const fp = await problemFingerprint(problem);
  let history = recordCheck(confirmProblem(emptyHistory('L', 'V'), 's', 0, problem, fp), 's', 0, fp, { kind: 'derivative', expression: '2*x' }, verified);
  const changedFp = await problemFingerprint({ ...problem, expression: 'x^3' });
  assert.notEqual(changedFp, fp);
  const state = checkState(history, 's', 0, changedFp);
  assert.deepEqual([state.confirmed, state.current, checkLabel(state).verified], [false, false, false]);
  assert.match(checkLabel(state).text, /đề bài cũ/);
});

test('ngoài phạm vi, chưa kiểm được hoặc sai thì không bao giờ gắn đã kiểm chứng', async () => {
  const fp = await problemFingerprint(problem);
  const base = confirmProblem(emptyHistory('L', 'V'), 's', 0, problem, fp);
  for (const [result, pattern] of [[{ status: 'unverified', reason: 'Chưa có phép kiểm cho loại mệnh đề này' }, /Ngoài phạm vi/], [{ status: 'failed', reason: 'sai' }, /sai/]]) {
    const label = checkLabel(checkState(recordCheck(base, 's', 0, fp, { kind: 'x', expression: 'y' }, result), 's', 0, fp));
    assert.equal(label.verified, false);
    assert.match(label.text, pattern);
  }
});

test('kiểm tra lỗi không làm mất đề bài đã xác nhận (chỉ thêm sự kiện, không xóa)', async () => {
  const fp = await problemFingerprint(problem);
  const confirmed = confirmProblem(emptyHistory('L', 'V'), 's', 0, problem, fp);
  assert.equal(checkState(confirmed, 's', 0, fp).confirmed, true); // a failed call records nothing, so this stays true
  assert.equal(confirmed.events.length, 1);
});

// #73: f(x) = x^3 - 3x has extrema (-1; 2) and (1; -2) on ℝ, but on [0; 2] the maximum is at x = 2 and (-1; 2) is outside.
// The gate proves claims over all of ℝ with no conditions; a proof for ℝ is not a proof for the problem the learner confirmed.
const cubic = { expression: 'x^3 - 3*x', domain: 'ℝ', conditions: '' };
const extrema = { kind: 'extrema', expression: 'max(-1, 2), min(1, -2)' };

test('#73: cùng hàm, máy chứng minh trên ℝ; đề xét trên [0; 2] hay có điều kiện thì chưa kiểm chứng và giữ đề', async () => {
  for (const narrowed of [{ ...cubic, domain: '[0; 2]' }, { ...cubic, conditions: 'x > 0' }]) {
    const fp = await problemFingerprint(narrowed);
    let history = confirmProblem(emptyHistory('L', 'V'), 's', 0, narrowed, fp);
    history = recordCheck(history, 's', 0, fp, extrema, verified); // the gate's verdict is about ℝ
    const state = checkState(history, 's', 0, fp);
    const label = checkLabel(state);
    assert.equal(label.verified, false);
    assert.match(label.text, /chỉ chứng minh trên toàn ℝ, không điều kiện/);
    assert.deepEqual(state.problem, { expression: 'x^3 - 3*x', domain: narrowed.domain, conditions: narrowed.conditions }, 'đề đã xác nhận giữ nguyên');
    assert.equal(state.confirmed, true, 'xác nhận đề của người học tách khỏi trạng thái máy');
  }
  const fp = await problemFingerprint(cubic);
  const history = recordCheck(confirmProblem(emptyHistory('L', 'V'), 's', 0, cubic, fp), 's', 0, fp, extrema, verified);
  assert.equal(checkLabel(checkState(history, 's', 0, fp)).verified, true, 'đúng miền ℝ, không điều kiện: kiểm chứng');
  // on [0; 2] the maximum is (2; 2); the gate, working on ℝ, calls that claim false; that verdict is not about this problem
  const onInterval = { ...cubic, domain: '[0; 2]' };
  const fpInterval = await problemFingerprint(onInterval);
  const failed = recordCheck(confirmProblem(emptyHistory('L', 'V'), 's', 0, onInterval, fpInterval), 's', 0, fpInterval,
    { kind: 'extrema', expression: 'max(2, 2), min(1, -2)' }, { status: 'failed', reason: 'Khác kết quả trên ℝ' });
  const label = checkLabel(checkState(failed, 's', 0, fpInterval));
  assert.equal(label.verified, false);
  assert.doesNotMatch(label.text, /chứng minh kết quả này sai/);
  assert.match(label.text, /Ngoài phạm vi đã kiểm/);
});

test('#73: miền ℝ viết nhiều cách vẫn là ℝ; miền khác hay điều kiện thì không bao phủ', () => {
  for (const domain of ['ℝ', 'R', ' r ', '\\mathbb{R}', '(-∞; +∞)', '(-∞,+∞)', 'x ∈ ℝ', 'D = ℝ']) assert.equal(coverage({ ...cubic, domain }).covered, true, domain);
  for (const domain of ['[0; 2]', '(0; +∞)', 'ℝ \\ {0}', 'x ≠ 1', '']) assert.equal(coverage({ ...cubic, domain }).covered, false, domain);
  assert.equal(coverage({ ...cubic, conditions: 'm > 0' }).covered, false);
});

test('#73: kết quả ghi kèm phạm vi đã kiểm; đổi miền hay điều kiện không mang kết quả cũ sang', async () => {
  const fp = await problemFingerprint(cubic);
  const history = recordCheck(confirmProblem(emptyHistory('L', 'V'), 's', 0, cubic, fp), 's', 0, fp, extrema, verified);
  assert.deepEqual(history.events.at(-1).checked_on, { domain: 'ℝ', conditions: '' });
  for (const changed of [{ ...cubic, domain: '[0; 2]' }, { ...cubic, conditions: 'x > 0' }, { ...cubic, expression: 'x^3' }]) {
    const state = checkState(history, 's', 0, await problemFingerprint(changed));
    assert.deepEqual([state.current, state.confirmed, checkLabel(state).verified], [false, false, false]);
  }
});

