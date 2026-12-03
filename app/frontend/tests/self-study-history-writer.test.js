// #69: answers and Learn events survive saves that overlap, a second tab and a full disk; the history store stays
// apart from the lesson content.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import {
  emptyHistory, historyWriter, loadHistory, openHint, openSolution, questionHistory, saveHistory, submitAttempt,
} from '../src/shared/storage/selfStudyHistory.js';
import { newSelfStudyLesson } from '../src/shared/storage/selfStudy.js';
import { loadSelfStudyLesson, saveSelfStudyLesson } from '../src/shared/storage/selfStudyStore.js';

const fakeDb = installFakeIndexedDB();
let lessonCount = 0;
const ids = () => { lessonCount += 1; return [`lesson-${lessonCount}`, `version-${lessonCount}`]; };
const question = {
  question_id: 'q1', question_fingerprint: 'fp-q1', kind: 'single_choice', prompt: 'p', conditions: [], hints: ['h1', 'h2'],
  solution_steps: ['s1'], options: ['a', 'b', 'c', 'd'].map(id => ({ option_id: id, text: id })), answer_option_id: 'b', evidence: [],
};

const tick = () => new Promise(resolve => setImmediate(resolve)); // lets the held save start before the next action

function heldOnce() {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let first = true;
  return {
    release,
    save: async history => {
      if (first) { first = false; await gate; }
      return saveHistory(history);
    },
  };
}

test('lượt lưu mở gợi ý đang chờ, nộp câu trả lời rồi thả: tải lại vẫn đủ cả hai, đúng câu, Cảnh và dấu vân tay', async () => {
  const [lesson, version] = ids();
  const held = heldOnce();
  const writer = historyWriter(emptyHistory(lesson, version), { save: held.save });
  const first = writer.change(history => openHint(history, 'scene-1', question, 0));
  await tick();
  const second = writer.change(history => submitAttempt(history, 'scene-1', question, { option_id: 'a' }));
  held.release();
  await first;
  await second;
  const stored = await loadHistory(lesson, version);
  assert.deepEqual(stored.events.map(event => [event.kind, event.question_id, event.scene_id, event.question_fingerprint]), [['hint_opened', 'q1', 'scene-1', 'fp-q1']]);
  assert.deepEqual(stored.attempts.map(entry => [entry.response.option_id, entry.question_id, entry.scene_id, entry.question_fingerprint]), [['a', 'q1', 'scene-1', 'fp-q1']]);
  assert.equal(writer.current.attempts.length, 1, 'bản đang mở cũng còn lượt trả lời');
});

test('hai tab: mỗi tab thêm bản ghi riêng, cả hai được hợp nhất và tab sau thấy bản ghi của tab trước', async () => {
  const [lesson, version] = ids();
  const tabA = historyWriter(await loadHistory(lesson, version));
  const tabB = historyWriter(await loadHistory(lesson, version));
  await tabA.change(history => submitAttempt(history, 's', question, { option_id: 'b' }));
  await tabB.change(history => openSolution(history, 's', question));
  const stored = await loadHistory(lesson, version);
  assert.equal(stored.attempts.length, 1);
  assert.equal(stored.events.length, 1);
  assert.equal(tabB.current.attempts.length, 1, 'tab B hợp nhất lượt trả lời của tab A');
});

test('hết dung lượng: giữ dữ liệu đang mở, báo đúng số thao tác chưa lưu, lưu lại được; kho nội dung không bị đụng tới', async () => {
  const [lesson, version] = ids();
  const content = await saveSelfStudyLesson(newSelfStudyLesson());
  const statuses = [];
  const writer = historyWriter(emptyHistory(lesson, version), { onStatus: status => statuses.push(status) });
  await writer.change(history => openHint(history, 's', question, 0));
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await writer.change(history => submitAttempt(history, 's', question, { option_id: 'c' }));
  assert.equal(statuses.at(-1).error.reason, 'quota');
  assert.equal(statuses.at(-1).pending, 1, 'chỉ lượt trả lời mới chưa lưu');
  assert.equal(writer.current.attempts.length, 1, 'màn hình vẫn giữ lượt trả lời');
  await writer.change(history => openHint(history, 's', question, 1));
  assert.deepEqual(statuses.at(-1), { error: null, pending: 0, saving: false });
  const stored = await loadHistory(lesson, version);
  assert.equal(stored.attempts.length, 1);
  assert.equal(stored.events.length, 2);
  assert.equal((await loadSelfStudyLesson(content.lesson.lesson_id)).lesson.revision, content.lesson.revision, 'Bài học không bị ghi khi học');
});

test('lượt tự giải và lượt sau khi xem lời giải được giữ tách biệt qua lưu chồng nhau', async () => {
  const [lesson, version] = ids();
  const held = heldOnce();
  const writer = historyWriter(emptyHistory(lesson, version), { save: held.save });
  const steps = [writer.change(history => submitAttempt(history, 's', question, { option_id: 'a' }))];
  await tick();
  steps.push(writer.change(history => openSolution(history, 's', question)));
  steps.push(writer.change(history => submitAttempt(history, 's', question, { option_id: 'b' })));
  held.release();
  await Promise.all(steps);
  const stored = await loadHistory(lesson, version);
  const mine = questionHistory(stored, question);
  assert.deepEqual(stored.attempts.map(entry => [entry.response.option_id, entry.solution_seen]), [['a', false], ['b', true]]);
  assert.equal(mine.solutionOpened, true);
});
