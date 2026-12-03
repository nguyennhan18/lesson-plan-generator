import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLabel, checkState, confirmProblem, problemFingerprint, recordCheck } from '../src/shared/storage/machineCheck.js';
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
