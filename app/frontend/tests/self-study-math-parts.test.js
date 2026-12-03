// #68 (shared with #70): Learn on the scenes the backend gate built from the shared fixture
// app/backend/tests/fixtures/self_study_math_parts.json. A blocked scene is left out, a blocked question is shown as
// blocked and never answered or scored, the independent parts stay learnable, and an old approval never lets an error through.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { questionFingerprint } from '../src/shared/storage/selfStudy.js';
import { assessmentSummary, emptyHistory, learnScenes, submitAttempt, visibleBlocks } from '../src/shared/storage/selfStudyHistory.js';

const fixture = JSON.parse(readFileSync(new URL('../../backend/tests/fixtures/self_study_math_parts.json', import.meta.url), 'utf8'));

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
const byPrompt = (scene, prompt) => questionsOf(scene).find(question => question.prompt === prompt);

test('Cảnh có lỗi Toán đã biết hoặc mệnh đề ngoài phạm vi bị loại khỏi Learn; Cảnh độc lập vẫn học được', async () => {
  const scenes = learnScenes(await version());
  assert.deepEqual(scenes.map(scene => scene.title), ['Độc lập đúng', 'Câu hỏi trộn']);
});

test('trong Cảnh trộn: chặn đúng câu lỗi, giữ phần độc lập và câu chỉ thiếu căn cứ để luyện tập', async () => {
  const mixed = learnScenes(await version())[1];
  const shown = visibleBlocks(mixed, emptyHistory('L', 'v1'));
  assert.deepEqual(shown.map(block => (block.kind === 'question' ? `question:${block.question.prompt}` : block.kind === 'blocked_question' ? `blocked:${block.prompt}` : block.kind)), [
    'text', 'question:Câu kiểm chứng được', 'blocked:Câu có đáp án sai', 'question:Câu chỉ thiếu căn cứ',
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
  const proven = byPrompt(mixed, 'Câu kiểm chứng được');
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
