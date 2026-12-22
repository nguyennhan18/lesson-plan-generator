// #85: Learn warns before the page is left only while some action is not yet committed to IndexedDB, and says "saved"
// only after the commit. The warning is best effort (see docs/architecture/self-study-mvp-t03.md, "Giới hạn đóng tab").
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import {
  emptyHistory, historyWriter, leaveGuard, loadHistory, needsLeaveWarning, openHint, saveHistory, saveNotice, submitAttempt,
} from '../src/shared/storage/selfStudyHistory.js';

const fakeDb = installFakeIndexedDB();
let count = 0;
const ids = () => { count += 1; return [`leave-lesson-${count}`, `leave-version-${count}`]; };
const question = {
  question_id: 'q1', question_fingerprint: 'fp-q1', kind: 'single_choice', prompt: 'p', conditions: [], hints: ['h1', 'h2'],
  solution_steps: ['s1'], options: ['a', 'b', 'c', 'd'].map(id => ({ option_id: id, text: id })), answer_option_id: 'b', evidence: [],
};
const tick = () => new Promise(resolve => setImmediate(resolve));

function held() {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  return { release, save: async history => { await gate; return saveHistory(history); } };
}

test('chỉ cảnh báo khi đang lưu hoặc còn thao tác chưa lưu; đã commit hết thì không', () => {
  assert.equal(needsLeaveWarning({ error: null, pending: 0, saving: false }), false);
  assert.equal(needsLeaveWarning({ error: null, pending: 2, saving: false }), true);
  assert.equal(needsLeaveWarning({ error: null, pending: 0, saving: true }), true);
  assert.equal(needsLeaveWarning({ error: new Error('x'), pending: 1, saving: false }), true);
  assert.equal(needsLeaveWarning({ error: new Error('x'), pending: 0, saving: false }), false, 'lỗi nhưng không còn gì chưa lưu');
});

test('thông báo trạng thái nêu số thao tác chưa lưu và hệ quả đóng tab; "đã lưu" chỉ khi hết chờ', () => {
  assert.equal(saveNotice({ error: null, pending: 0, saving: false }).text, 'Lịch sử học: đã lưu');
  const failed = saveNotice({ error: new Error('quota'), pending: 3, saving: false });
  assert.match(failed.text, /3 thao tác chưa lưu/);
  assert.match(failed.consequence, /đóng tab/i);
  assert.match(failed.consequence, /mất/);
  const saving = saveNotice({ error: null, pending: 2, saving: true });
  assert.match(saving.text, /đang lưu/);
  assert.match(saving.text, /2 thao tác chưa lưu/);
  assert.equal(saveNotice({ error: null, pending: 0, saving: false }).consequence, '');
});

test('leaveGuard đăng ký beforeunload khi active, chặn rời trang, và gỡ khi cleanup', () => {
  const target = new EventTarget();
  const fire = () => { const event = new Event('beforeunload', { cancelable: true }); target.dispatchEvent(event); return event; };
  assert.equal(fire().defaultPrevented, false, 'chưa đăng ký thì không chặn');
  const off = leaveGuard(true, target);
  assert.equal(fire().defaultPrevented, true);
  off();
  assert.equal(fire().defaultPrevented, false, 'đã gỡ');
  const none = leaveGuard(false, target);
  assert.equal(fire().defaultPrevented, false, 'không còn gì chưa lưu thì không đăng ký');
  none();
});

test('commit chậm: trong lúc chờ có cảnh báo, "đã lưu" chưa hiện; sau commit thì hết cảnh báo', async () => {
  const [lesson, version] = ids();
  const gate = held();
  const statuses = [];
  const writer = historyWriter(emptyHistory(lesson, version), { save: gate.save, onStatus: status => statuses.push(status) });
  const done = writer.change(history => openHint(history, 's', question, 0));
  await tick();
  assert.equal(needsLeaveWarning(statuses.at(-1)), true);
  assert.notEqual(saveNotice(statuses.at(-1)).text, 'Lịch sử học: đã lưu');
  assert.equal((await loadHistory(lesson, version)).events.length, 0, 'chưa commit thì kho chưa có gì');
  gate.release();
  await done;
  assert.equal(needsLeaveWarning(statuses.at(-1)), false);
  assert.equal(saveNotice(statuses.at(-1)).text, 'Lịch sử học: đã lưu');
  assert.equal((await loadHistory(lesson, version)).events.length, 1);
});

test('commit lỗi: cảnh báo giữ nguyên kể cả khi người học nộp tiếp, rồi hết khi lưu lại thành công', async () => {
  const [lesson, version] = ids();
  const statuses = [];
  const writer = historyWriter(emptyHistory(lesson, version), { onStatus: status => statuses.push(status) });
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await writer.change(history => submitAttempt(history, 's', question, { option_id: 'c' }));
  assert.equal(needsLeaveWarning(statuses.at(-1)), true);
  assert.equal(statuses.at(-1).pending, 1);
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await writer.change(history => openHint(history, 's', question, 0));
  assert.equal(needsLeaveWarning(statuses.at(-1)), true, 'nộp tiếp mà vẫn lỗi: vẫn cảnh báo');
  assert.equal(statuses.at(-1).pending, 2);
  assert.match(saveNotice(statuses.at(-1)).text, /2 thao tác chưa lưu/);
  await writer.flush();
  assert.equal(needsLeaveWarning(statuses.at(-1)), false);
  assert.equal((await loadHistory(lesson, version)).attempts.length, 1, 'chỉ phần đã commit mới đọc lại được');
});
