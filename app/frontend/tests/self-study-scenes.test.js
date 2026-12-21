import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activeVersion, addOutlineItem, applyGeneratedScenes, confirmOutline, moveScene, newSelfStudyLesson, confirmScene, questionFingerprint, removeScene, reopenOutline, reviewState, sealFingerprints, updateQuestion, updateScene, approveQuestion,
} from '../src/shared/storage/selfStudy.js';
import { submitAttempt, emptyHistory } from '../src/shared/storage/selfStudyHistory.js';
import { scenesTarget } from '../src/shared/api/selfStudyApi.js';

const scene = (id, itemId, stage, extra = {}) => ({
  scene_id: id, item_id: itemId, title: `Cảnh ${id}`, stage, blocks: [{ kind: 'text', text: `Nội dung ${id}` }],
  source_refs: [], input_fingerprint: 'f', status: 'ready', origin: 'ai', problems: [], ...extra,
});
const ids = (record, itemId) => activeVersion(record).scenes.filter(entry => entry.item_id === itemId).map(entry => entry.scene_id);

function confirmedLesson() {
  let record = addOutlineItem(addOutlineItem(newSelfStudyLesson(), { title: 'Định nghĩa' }), { title: 'Quy tắc' });
  record = confirmOutline(record);
  const [a, b] = activeVersion(record).items.map(item => item.item_id);
  return { record, a, b };
}

test('cảnh mới của một Mục vào đúng thứ tự học mặc định, không đụng Mục khác', () => {
  const { record, a, b } = confirmedLesson();
  let next = applyGeneratedScenes(record, b, [scene('b1', b, 'practice')]);
  next = applyGeneratedScenes(next, a, [scene('a3', a, 'example'), scene('a1', a, 'visual'), scene('a2', a, 'definition'), scene('a5', a, 'advanced'), scene('a4', a, 'practice')]);
  assert.deepEqual(ids(next, a), ['a1', 'a2', 'a3', 'a4', 'a5']);
  assert.deepEqual(ids(next, b), ['b1']);
});

test('thứ tự người tạo đã sửa không bị áp lại thứ tự mặc định khi thêm cảnh', () => {
  const { record, a } = confirmedLesson();
  let next = applyGeneratedScenes(record, a, [scene('a1', a, 'visual'), scene('a2', a, 'definition')]);
  next = moveScene(next, 'a2', -1);
  assert.deepEqual(ids(next, a), ['a2', 'a1']);
  next = applyGeneratedScenes(next, a, [scene('a3', a, 'visual')]);
  assert.deepEqual(ids(next, a), ['a2', 'a1', 'a3']);
  assert.deepEqual(ids(moveScene(next, 'a2', -1), a), ['a2', 'a1', 'a3']); // đầu danh sách: không đổi
});

test('tạo lại một cảnh chỉ thay cảnh đó, cảnh khác giữ nguyên', () => {
  const { record, a } = confirmedLesson();
  let next = applyGeneratedScenes(record, a, [scene('a1', a, 'visual'), scene('a2', a, 'definition')]);
  next = applyGeneratedScenes(next, a, [scene('x', a, 'definition', { title: 'Bản mới' })], { replaceSceneId: 'a2' });
  const scenes = activeVersion(next).scenes;
  assert.deepEqual(scenes.map(entry => entry.scene_id), ['a1', 'a2']);
  assert.equal(scenes[1].title, 'Bản mới');
  assert.equal(scenes[0].title, 'Cảnh a1');
});

test('cảnh đã sửa tay không bị tạo lại ghi đè nếu chưa chọn thay rõ ràng', () => {
  const { record, a } = confirmedLesson();
  let next = applyGeneratedScenes(record, a, [scene('a1', a, 'visual', { confirmation: { token: 't' } })]);
  next = updateScene(next, 'a1', { title: 'Của tôi', texts: ['Tôi viết'] });
  const edited = activeVersion(next).scenes[0];
  assert.equal(edited.origin, 'manual');
  assert.equal(edited.confirmation, null); // sửa cảnh thu hồi xác nhận gắn nội dung cũ
  assert.equal(edited.status, 'needs_review');
  assert.throws(() => applyGeneratedScenes(next, a, [scene('n', a, 'visual', { title: 'AI' })], { replaceSceneId: 'a1' }), /sửa tay/);
  assert.equal(activeVersion(next).scenes[0].title, 'Của tôi');
  const forced = applyGeneratedScenes(next, a, [scene('n', a, 'visual', { title: 'AI' })], { replaceSceneId: 'a1', force: true });
  assert.equal(activeVersion(forced).scenes[0].title, 'AI');
});

test('sửa tay lời giảng chỉ đổi lời giảng đã có, thu hồi xác nhận như mọi lần sửa Cảnh', () => {
  const { record, a } = confirmedLesson();
  const blocks = [{ kind: 'text', text: 'Ý', narration: 'Lời cũ' }, { kind: 'formula', latex: 'x^2' }];
  let next = applyGeneratedScenes(record, a, [scene('a1', a, 'visual', { blocks, confirmation: { token: 't' } })]);
  next = updateScene(next, 'a1', { narrations: ['Lời mới của tôi', 'Không thêm vào khối chưa có lời giảng'] });
  const edited = activeVersion(next).scenes[0];
  assert.equal(edited.blocks[0].narration, 'Lời mới của tôi');
  assert.equal('narration' in edited.blocks[1], false);
  assert.equal(edited.blocks[0].text, 'Ý');
  assert.equal(edited.origin, 'manual');
  assert.equal(edited.confirmation, null);
  assert.equal(edited.status, 'needs_review');
});

test('cảnh bị chặn giữ nguyên trạng thái chặn sau khi sửa tay', () => {
  const { record, a } = confirmedLesson();
  const next = updateScene(applyGeneratedScenes(record, a, [scene('a1', a, 'visual', { status: 'blocked', problems: ['Công thức sai'] })]), 'a1', { title: 'Sửa' });
  assert.equal(activeVersion(next).scenes[0].status, 'blocked');
});

test('kết quả của Mục đã biến mất hoặc sai Mục bị từ chối, không ghi gì', () => {
  const { record, a, b } = confirmedLesson();
  assert.throws(() => applyGeneratedScenes(record, 'khong-co', [scene('z', 'khong-co', 'visual')]), /không còn trong Dàn ý/);
  assert.throws(() => applyGeneratedScenes(record, a, [scene('z', b, 'visual')]), /không khớp Mục/);
  assert.equal(activeVersion(record).scenes.length, 0);
});

test('xóa cảnh và phiên bản kế tiếp giữ cảnh của bản đã xác nhận', () => {
  const { record, a } = confirmedLesson();
  const withScenes = applyGeneratedScenes(record, a, [scene('a1', a, 'visual'), scene('a2', a, 'definition')]);
  assert.deepEqual(ids(removeScene(withScenes, 'a1'), a), ['a2']);
  assert.throws(() => removeScene(withScenes, 'khong-co'), /Không tìm thấy Cảnh/);
  const reopened = reopenOutline(withScenes);
  assert.equal(reopened.versions.length, 2);
  assert.deepEqual(reopened.versions[0].scenes.map(entry => entry.scene_id), ['a1', 'a2']);
  assert.deepEqual(reopened.versions[1].scenes.map(entry => entry.scene_id), ['a1', 'a2']);
});

test('scenesTarget mang nội dung Mục và, khi tạo lại, đúng một scene_id', () => {
  const target = scenesTarget({ lessonId: 'L', outlineVersionId: 'V', items: [{ item_id: 'i', title: 'T', points: ['p'], extra: 1 }], sceneId: 's' });
  assert.deepEqual(target, { kind: 'scenes', lesson_id: 'L', outline_version_id: 'V', item_ids: ['i'], items: [{ item_id: 'i', title: 'T', points: ['p'], scene_id: 's' }] });
  assert.equal('scene_id' in scenesTarget({ lessonId: 'L', outlineVersionId: 'V', items: [{ item_id: 'i', title: 'T', points: [] }] }).items[0], false);
});

test('dấu vân tay câu hỏi khớp byte với máy chủ (tiếng Việt, tự luận có options null)', async () => {
  const choice = { prompt: 'Tính đạo hàm của $x^2$', conditions: ['x thực'], options: [{ option_id: 'a', text: '2x' }, { option_id: 'b', text: 'x²' }], answer_option_id: 'a', solution_steps: ['Áp dụng quy tắc lũy thừa'] };
  assert.equal(await questionFingerprint({ ...choice, hints: ['bỏ qua'] }), 'ea9b637668bbc992ba857fae7fbd51381e8d6d40b38f3ae0a55db3190735d845');
  assert.equal(await questionFingerprint({ prompt: 'Tự luận', conditions: [], solution_steps: [] }), '7af855c55bdd92eb9fd1fa50f7e3e1775f68aef3e75ca6728577fcdd3fb8e1ea');
});

test('sửa đề hoặc đáp án thu hồi bằng chứng, sửa lại về cũ không phục hồi, dấu vân tay mới được ghi khi lưu', async () => {
  const { record, a } = confirmedLesson();
  const question = { question_id: 'q', kind: 'single_choice', prompt: 'Đề', conditions: [], hints: [], solution_steps: ['b'], evidence: [{ evidence_id: 'e', question_fingerprint: 'x' }],
    options: ['a', 'b', 'c', 'd'].map(option_id => ({ option_id, text: option_id })), answer_option_id: 'a', question_fingerprint: '' };
  let next = applyGeneratedScenes(record, a, [scene('s1', a, 'practice', { blocks: [{ kind: 'question', question }] })]);
  next = await sealFingerprints(next);
  const before = activeVersion(next).scenes[0].blocks[0].question.question_fingerprint;
  next = updateQuestion(next, 's1', 'q', { answer_option_id: 'b' });
  const edited = activeVersion(next).scenes[0];
  assert.deepEqual(edited.blocks[0].question.evidence, []);
  assert.equal(edited.origin, 'manual');
  next = updateQuestion(next, 's1', 'q', { answer_option_id: 'a' }); // back to the old key
  assert.deepEqual(activeVersion(next).scenes[0].blocks[0].question.evidence, []); // not restored
  const changed = updateQuestion(next, 's1', 'q', { prompt: 'Đề mới' });
  const sealed = await sealFingerprints(changed);
  assert.notEqual(activeVersion(sealed).scenes[0].blocks[0].question.question_fingerprint, before);
  assert.throws(() => updateQuestion(next, 's1', 'q', { answer_option_id: 'z' }), /bốn phương án/);
  assert.throws(() => updateQuestion(next, 's1', 'q', { prompt: ' ' }), /không được để trống/);
});

async function sealedScene() {
  const { record, a } = confirmedLesson();
  const next = await sealFingerprints(applyGeneratedScenes(record, a, [scene('s1', a, 'definition'), scene('s2', a, 'practice')]));
  return { next, a };
}
const signed = (next, sceneId = 's1') => ({ evidence_id: 'ev-1', token: 't', signer_key_id: 'k', confirmed_at: 1780000000, content_fingerprint: activeVersion(next).scenes.find(entry => entry.scene_id === sceneId).content_fingerprint });

test('duyệt gắn dấu vân tay nội dung hiện tại; nguồn AI và trạng thái duyệt là hai thông tin riêng', async () => {
  const { next } = await sealedScene();
  assert.deepEqual(reviewState(activeVersion(next).scenes[0]), { state: 'none' });
  const approved = confirmScene(next, 's1', signed(next));
  const first = activeVersion(approved).scenes[0];
  assert.equal(first.origin, 'ai'); // approving does not turn an AI scene into a human one
  assert.equal(reviewState(first).state, 'confirmed');
  assert.equal(first.confirmation.content_fingerprint, first.content_fingerprint);
  assert.equal(reviewState(activeVersion(approved).scenes[1]).state, 'none'); // the other scene is untouched
});

test('xác nhận gửi cho nội dung cũ, cảnh bị chặn hoặc chưa lưu bị từ chối', async () => {
  const { next } = await sealedScene();
  assert.throws(() => confirmScene(next, 's1', { ...signed(next), content_fingerprint: 'cu' }), /đã đổi sau khi gửi/);
  const blocked = applyGeneratedScenes(next, activeVersion(next).items[0].item_id, [scene('b', activeVersion(next).items[0].item_id, 'visual', { status: 'blocked' })]);
  assert.throws(() => confirmScene(blocked, 'b', { ...signed(next), content_fingerprint: 'x' }), /bị chặn/);
  const { record, a } = confirmedLesson();
  const unsaved = applyGeneratedScenes(record, a, [scene('u', a, 'visual')]);
  assert.throws(() => confirmScene(unsaved, 'u', { evidence_id: 'e', token: 't', signer_key_id: 'k', confirmed_at: 1, content_fingerprint: 'x' }), /lưu Bài học/);
});

test('sửa sau khi duyệt thu hồi ngay, ghi thời điểm duyệt và thu hồi, và hiện rõ chứ không giữ nhãn cũ', async () => {
  const { next } = await sealedScene();
  const approved = confirmScene(next, 's1', signed(next));
  const edited = updateScene(approved, 's1', { texts: ['Sửa sau khi duyệt'] });
  const first = activeVersion(edited).scenes[0];
  assert.equal(first.confirmation, null);
  const review = reviewState(first);
  assert.deepEqual([review.state, review.reason, typeof review.at, review.confirmedAt], ['revoked', 'content_edited', 'string', new Date(1780000000 * 1000).toISOString()]);
  assert.equal(first.confirmation_history.length, 1);
  const again = confirmScene(await sealFingerprints(edited), 's1', signed(await sealFingerprints(edited)));
  assert.equal(reviewState(activeVersion(again).scenes[0]).state, 'confirmed');
  assert.equal(activeVersion(again).scenes[0].confirmation_history.length, 1); // history is kept after re-approval
});

test('sửa câu hỏi trong cảnh đã duyệt cũng thu hồi; thay cảnh bằng bản AI giữ lịch sử duyệt', async () => {
  const { next, a } = await sealedScene();
  const quizBlock = { kind: 'question', question: { question_id: 'q', kind: 'single_choice', prompt: 'Đề', conditions: [], hints: [], solution_steps: [], evidence: [],
    options: ['a', 'b', 'c', 'd'].map(option_id => ({ option_id, text: option_id })), answer_option_id: 'a', question_fingerprint: '' } };
  const withQuestion = await sealFingerprints(applyGeneratedScenes(next, a, [scene('q1', a, 'practice', { blocks: [quizBlock] })]));
  const approved = confirmScene(withQuestion, 'q1', signed(withQuestion, 'q1'));
  assert.equal(reviewState(activeVersion(updateQuestion(approved, 'q1', 'q', { answer_option_id: 'b' })).scenes.at(-1)).state, 'revoked');
  const replaced = applyGeneratedScenes(approved, a, [scene('n', a, 'practice', { origin: 'ai' })], { replaceSceneId: 'q1' });
  const fresh = activeVersion(replaced).scenes.at(-1);
  assert.deepEqual([fresh.scene_id, fresh.confirmation ?? null, reviewState(fresh).state, fresh.confirmation_history.length], ['q1', null, 'revoked', 1]);
});

test('nội dung bị đổi ngoài ứng dụng: khi lưu, xác nhận cũ tự thu hồi; nhiều phiên bản giữ đúng xác nhận theo nội dung', async () => {
  const { next } = await sealedScene();
  const approved = confirmScene(next, 's1', signed(next));
  const tampered = structuredClone(approved);
  activeVersion(tampered).scenes[0].title = 'Bị sửa ngoài ứng dụng';
  const resealed = await sealFingerprints(tampered);
  assert.equal(reviewState(activeVersion(resealed).scenes[0]).reason, 'content_changed');
  const reopened = reopenOutline(approved); // a new draft version has the same scene content: its approval still covers it
  assert.equal(reopened.versions.length, 2);
  assert.equal(reviewState(reopened.versions[0].scenes[0]).state, 'confirmed');
  const draftScene = reopened.versions[1].scenes[0];
  assert.equal(reviewState(draftScene).state, 'confirmed');
  const editedDraft = updateScene(reopened, 's1', { title: 'Bản nháp mới' });
  assert.equal(reviewState(editedDraft.versions[1].scenes[0]).state, 'revoked');
  assert.equal(reviewState(editedDraft.versions[0].scenes[0]).state, 'confirmed'); // the confirmed version keeps its own approval
});

// #86: a Mục that rests on facts of the person's documents sends exactly those facts, attached to it; a Mục without any sends none.
const FACT = { fact_id: 'u-1', source_id: 's-1', original_sha256: 'a'.repeat(64), display_name: 'bai.pptx', kind: 'paragraph', text: 'Hàm số có hai điểm cực trị', locator: { kind: 'slide', index: 1 }, status: 'clear' };

test('scenesTarget gắn dữ kiện của từng Mục vào đúng Mục đó; Mục không có nguồn không gửi dữ kiện nào', () => {
  const items = [{ item_id: 'a', title: 'A', points: [], source_refs: [FACT, { note: 'không phải dữ kiện' }] }, { item_id: 'b', title: 'B', points: [], source_refs: [] }, { item_id: 'c', title: 'C', points: [] }];
  const target = scenesTarget({ lessonId: 'L', outlineVersionId: 'V', items });
  assert.deepEqual(target.source_facts, [{ ...FACT, item_id: 'a' }]);
  assert.deepEqual(target.items.map(item => Object.keys(item).sort()), [['item_id', 'points', 'title'], ['item_id', 'points', 'title'], ['item_id', 'points', 'title']], 'nội dung Mục không mang theo nguồn');
});

test('scenesTarget không có trường source_facts khi không Mục nào có dữ kiện (hợp đồng cũ giữ nguyên)', () => {
  const target = scenesTarget({ lessonId: 'L', outlineVersionId: 'V', items: [{ item_id: 'a', title: 'A', points: [], source_refs: [] }] });
  assert.equal('source_facts' in target, false);
});

test('scenesTarget chỉ nhận mục giống dữ kiện (đủ fact_id, source_id, trạng thái clear hoặc resolved); mục lạ bị bỏ, không đoán', () => {
  const odd = [{ ...FACT, status: 'needs_condition_review' }, { ...FACT, fact_id: 7 }, null, 'x'];
  const target = scenesTarget({ lessonId: 'L', outlineVersionId: 'V', items: [{ item_id: 'a', title: 'A', points: [], source_refs: odd }] });
  assert.equal('source_facts' in target, false);
});

// W1 (B2): a hand edit never lifts the Cổng toán's block; only a new, re-proved question can (by regenerating the Cảnh).
async function blockedQuestionLesson() {
  const { record, a } = confirmedLesson();
  const question = { question_id: 'q', kind: 'single_choice', prompt: 'Đề', conditions: [], hints: [], solution_steps: ['b'], evidence: [],
    options: ['a', 'b', 'c', 'd'].map(option_id => ({ option_id, text: option_id })), answer_option_id: 'a', question_fingerprint: '',
    blocked: true, problems: ['Đáp án: Cổng toán chứng minh là sai'] };
  const reason = '«Đề» bị chặn: Đáp án: Cổng toán chứng minh là sai';
  const next = await sealFingerprints(applyGeneratedScenes(record, a, [scene('s1', a, 'practice', { status: 'needs_review', problems: [reason], blocks: [{ kind: 'question', question }] })]));
  return { next, reason };
}

for (const changes of [{ prompt: 'Đề sửa một ký tự' }, { answer_option_id: 'b' }]) {
  test(`sửa tay ${Object.keys(changes)[0]} không gỡ chặn, không xóa lý do của câu và của Cảnh`, async () => {
    const { next, reason } = await blockedQuestionLesson();
    const edited = activeVersion(updateQuestion(next, 's1', 'q', changes)).scenes[0];
    const question = edited.blocks[0].question;
    assert.equal(question.blocked, true);
    assert.deepEqual(question.problems, ['Đáp án: Cổng toán chứng minh là sai']);
    assert.ok(edited.problems.includes(reason));
    assert.equal(edited.origin, 'manual');
    assert.ok(edited.problems.includes('Đã sửa tay, chưa kiểm lại.'));
  });
}

test('câu bị chặn đã sửa tay vẫn không duyệt đáp án, không xác nhận Cảnh, không nộp đáp án', async () => {
  const { next } = await blockedQuestionLesson();
  const edited = await sealFingerprints(updateQuestion(next, 's1', 'q', { prompt: 'Đề đã sửa' }));
  const question = activeVersion(edited).scenes[0].blocks[0].question;
  assert.throws(() => approveQuestion(edited, 's1', 'q', { evidence_id: 'e', token: 't', signer_key_id: 'k', confirmed_at: 1780000000, content_fingerprint: question.question_fingerprint }), /bị chặn/);
  assert.throws(() => confirmScene(edited, 's1', signed(edited)), /bị chặn/);
  assert.throws(() => submitAttempt(emptyHistory('l', 'v'), 's1', question, { option_id: 'a' }), /bị chặn/);
});

test('sửa nhiều lần liên tiếp vẫn giữ chặn', async () => {
  let { next } = await blockedQuestionLesson();
  for (const changes of [{ prompt: 'x' }, { answer_option_id: 'c' }, { prompt: 'Đề' }, { answer_option_id: 'a' }]) next = updateQuestion(next, 's1', 'q', changes); // even back to the original text
  assert.equal(activeVersion(next).scenes[0].blocks[0].question.blocked, true);
});
