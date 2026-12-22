import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeVersion, normalizeSelfStudyLesson, sealFingerprints, reviewState } from '../src/shared/storage/selfStudy.js';
import { convertLessonToSelfStudy } from '../src/shared/storage/legacyLesson.js';
import { normalizeLesson } from '../src/shared/storage/lessonProject.js';

const el = (element_id, type, extra = {}) => ({ element_id, type, x: 100, y: 100, w: 400, h: 100, reveal: 0, parts: 1, ...extra });
const quiz = overrides => el('q', 'quiz', {
  question: 'Đạo hàm của x^2 là?',
  options: [{ label: 'A', text: 'x', correct: false, why: '' }, { label: 'B', text: '2x', correct: true, why: 'Quy tắc lũy thừa.' }, { label: 'C', text: '2', correct: false, why: '' }, { label: 'D', text: 'x^2', correct: false, why: '' }],
  ...overrides,
});

function v3({ withToken = true } = {}) {
  return normalizeLesson({
    schema_version: 3, project_id: 'p-old', title: 'Đạo hàm',
    outline: { items: [
      { item_id: 'i1', activity: 'Hình thành kiến thức', kind: 'Kiến thức trọng tâm', title: 'Định nghĩa', points: ['Giới hạn tỉ số'], slide_count: 2, minutes: 10, visuals: [
        { visual_id: 'v1', kind: 'graph', origin: 'ai', status: withToken ? 'confirmed' : 'proposed', data: { expression: 'x^2' }, requirement_token: withToken ? 'tok' : undefined }], needs_review: false },
      { item_id: 'i2', activity: 'Luyện tập', kind: 'Câu hỏi trắc nghiệm', title: 'Kiểm tra', points: [], slide_count: 1, minutes: 5, visuals: [], needs_review: false },
    ] },
    deck: { revision: 3, review_token: withToken ? 'deck-token' : undefined, slides: [
      { slide_id: 's1', item_id: 'i1', layout: 'Tiêu đề', notes: 'Nhấn mạnh giới hạn', elements: [
        el('t', 'title', { text: 'Định nghĩa đạo hàm' }), el('f', 'formula', { latex: "f'(x)=\\lim\\frac{\\Delta y}{\\Delta x}" }),
        el('p', 'text', { items: ['Dòng 1', 'Dòng 2'], parts: 2 }), el('img', 'image', { src: 'data:image/png;base64,AAAA', alt: 'Sơ đồ tay' })] },
      { slide_id: 's2', item_id: 'i1', layout: 'Hình', notes: '', elements: [el('g', 'graph', { visual_id: 'v1' }), el('tb', 'table', { headers: ['x', 'y'], rows: [['1', '1']] })] },
      { slide_id: 's3', item_id: 'i2', layout: 'Trắc nghiệm', notes: '', elements: [quiz()] },
    ] },
    annotations: {}, polls: {},
  });
}

test('giữ thứ tự Mục và slide, nội dung và đáp án đã sửa; mỗi slide thành một Cảnh theo đúng Mục', async () => {
  const source = v3();
  const before = JSON.stringify(source);
  const { record, report } = await convertLessonToSelfStudy(source);
  assert.equal(JSON.stringify(source), before); // bản gốc không bị đổi
  const version = activeVersion(record);
  assert.deepEqual(version.items.map(item => item.title), ['Định nghĩa', 'Kiểm tra']);
  assert.deepEqual(version.scenes.map(scene => scene.title), ['Định nghĩa đạo hàm', 'Định nghĩa', 'Kiểm tra']);
  assert.deepEqual(version.scenes.map(scene => scene.item_id), [version.items[0].item_id, version.items[0].item_id, version.items[1].item_id]);
  const [first, second, third] = version.scenes;
  assert.deepEqual(first.blocks.map(block => block.kind), ['formula', 'text']);
  assert.equal(first.blocks[1].text, 'Dòng 1\nDòng 2');
  assert.deepEqual(second.blocks.map(block => block.kind), ['visual', 'table']);
  assert.deepEqual(second.blocks[0].visual, { kind: 'graph', data: { expression: 'x^2' } });
  const question = third.blocks[0].question;
  assert.equal(question.options.find(option => option.option_id === question.answer_option_id).text, '2x');
  assert.deepEqual(question.solution_steps, ['Quy tắc lũy thừa.']);
  assert.deepEqual(question.evidence, []); // chưa kiểm chứng: chỉ luyện tập
  assert.equal(report.scenes, 3);
  assert.doesNotThrow(() => normalizeSelfStudyLesson(record));
});

test('phần không chuyển được được nêu tên và đánh dấu cần xem lại, không bịa và không bỏ âm thầm', async () => {
  const { record, report } = await convertLessonToSelfStudy(v3());
  const [first] = activeVersion(record).scenes;
  assert.equal(first.status, 'needs_review');
  assert.ok(first.problems.some(text => /Ảnh "Sơ đồ tay" chưa chuyển được/.test(text)));
  assert.ok(first.problems.some(text => /Ghi chú của giáo viên/.test(text)));
  assert.deepEqual(report.unconverted.map(entry => entry.type).sort(), ['image', 'notes']);
  assert.ok(activeVersion(record).scenes.every(scene => scene.origin === 'legacy' && scene.status === 'needs_review' && scene.problems[0].startsWith('Chuyển từ Bài giảng cũ')));
});

test('xác nhận cũ không được mang sang: Cảnh không có xác nhận, báo cáo nêu rõ cần xác nhận lại', async () => {
  const { record, report } = await convertLessonToSelfStudy(v3());
  const sealed = await sealFingerprints(record);
  assert.ok(activeVersion(sealed).scenes.every(scene => scene.confirmation === null && reviewState(scene).state === 'none'));
  assert.deepEqual(report.dropped_confirmations.map(entry => entry.kind).sort(), ['deck', 'graph']);
  assert.equal((await convertLessonToSelfStudy(v3({ withToken: false }))).report.dropped_confirmations.length, 0);
  assert.equal(JSON.stringify(record).includes('tok'), false);
});

test('trắc nghiệm hỏng và slide rỗng được báo, không đoán đáp án', async () => {
  const bad = v3();
  bad.deck.slides[2].elements[0] = quiz({ options: quiz().options.map(option => ({ ...option, correct: false })) });
  bad.deck.slides.push({ slide_id: 's4', item_id: 'i2', layout: 'Tiêu đề', notes: '', elements: [el('only', 'title', { text: 'Chỉ tiêu đề' })] });
  const { record, report } = await convertLessonToSelfStudy(bad);
  assert.ok(report.unconverted.some(entry => entry.type === 'quiz'));
  assert.ok(report.unconverted.some(entry => entry.type === 'slide' && entry.slide === 'Chỉ tiêu đề'));
  const last = activeVersion(record).scenes.at(-1);
  assert.match(last.blocks[0].text, /chưa có nội dung chuyển được/);
});

// ---- through the stores (fake browser database) ----
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import { previewConversion, saveConversion } from '../src/shared/storage/legacyConvertStore.js';
import { listSelfStudyLessons, loadSelfStudyLesson } from '../src/shared/storage/selfStudyStore.js';
import { saveLesson } from '../src/shared/storage/lessonProject.js';
import { listProjects, saveProject } from '../src/shared/storage/projectStore.js';
import { parseSelfStudyBackup } from '../src/shared/storage/selfStudy.js';

const fakeDb = installFakeIndexedDB();
const snapshot = async () => JSON.stringify((await listProjects()).sort((a, b) => a.project_id.localeCompare(b.project_id)));

test('chuyển Bài giảng v3 và dự án v2 thành bản sao mới; kho cũ không bị ghi, có sao lưu JSON nạp lại được', async () => {
  const lesson = v3();
  await saveLesson(lesson);
  await saveProject({ schema_version: 2, project_id: 'ban-2', title: 'Dự án bản 2', deck: { slides: [{ slide_number: 1, title: 'Mở đầu', content: ['Ý chính'] }] }, plan: null, outline: null, config: {}, annotations: {}, analytics: null });
  const before = await snapshot();

  const fromV3 = await saveConversion(await previewConversion({ projectId: 'p-old' }));
  const fromV2 = await saveConversion(await previewConversion({ projectId: 'ban-2', legacy: true }));
  assert.equal(await snapshot(), before, 'lessonai-projects giữ nguyên từng byte');
  assert.notEqual(fromV3.saved.lesson.lesson_id, fromV2.saved.lesson.lesson_id);
  assert.equal(fromV3.saved.lesson.converted_from.project_id, 'p-old');
  const stored = await loadSelfStudyLesson(fromV3.saved.lesson.lesson_id);
  assert.equal(activeVersion(stored).scenes.length, 3);
  assert.equal(parseSelfStudyBackup(fromV3.backup).length, 1);
  assert.equal((await listSelfStudyLessons()).length, 2);
});

test('hết dung lượng khi lưu: báo lỗi rõ, không lưu nửa chừng, bản xem trước và kho cũ còn nguyên', async () => {
  const before = await snapshot();
  const count = (await listSelfStudyLessons()).length;
  const preview = await previewConversion({ projectId: 'p-old' });
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await assert.rejects(saveConversion(preview), error => error.reason === 'quota');
  assert.equal((await listSelfStudyLessons()).length, count);
  assert.equal(await snapshot(), before);
  await saveConversion(preview); // thử lại sau khi giải phóng dung lượng: cùng bản xem trước lưu được
  assert.equal((await listSelfStudyLessons()).length, count + 1);
});

test('hai tab cùng chuyển một bài: mỗi tab ra một bản sao riêng, không đè nhau', async () => {
  const count = (await listSelfStudyLessons()).length;
  const [a, b] = await Promise.all([previewConversion({ projectId: 'p-old' }), previewConversion({ projectId: 'p-old' })]);
  const saved = await Promise.all([saveConversion(a), saveConversion(b)]);
  assert.notEqual(saved[0].saved.lesson.lesson_id, saved[1].saved.lesson.lesson_id);
  assert.equal((await listSelfStudyLessons()).length, count + 2);
});

// --- #93: Cảnh di trú không vượt 12 block (giới hạn của Cảnh AI và API render); tách tại ranh giới nhóm, giữ thứ tự và nguồn ---
function longLesson(elements, extra = {}) {
  return normalizeLesson({
    schema_version: 3, project_id: 'p-long', title: 'Bài dài',
    outline: { items: [{ item_id: 'i1', activity: 'Hình thành kiến thức', kind: 'Kiến thức trọng tâm', title: 'Mục dài', points: [], slide_count: 1, minutes: 10, visuals: [
      { visual_id: 'v1', kind: 'graph', origin: 'ai', status: 'proposed', data: { expression: 'x^2' } }], needs_review: false }] },
    deck: { revision: 1, slides: [{ slide_id: 's1', item_id: 'i1', layout: 'Tiêu đề', notes: extra.notes ?? '', elements: [el('t', 'title', { text: 'Slide dài' }), ...elements] }] },
    annotations: {}, polls: {},
  });
}
const paragraphs = (count, from = 1) => Array.from({ length: count }, (_, at) => el(`p${from + at}`, 'paragraph', { text: `Đoạn ${from + at}` }));
const textsOf = scenes => scenes.flatMap(scene => scene.blocks.filter(block => block.kind === 'text').map(block => block.text));

test('#93: slide trên 12 block thành các Cảnh liền nhau ≤ 12 block, giữ thứ tự, không bỏ block, cùng Mục, vẫn Cần xem lại', async () => {
  const source = longLesson(paragraphs(30));
  const before = JSON.stringify(source);
  const { record, report } = await convertLessonToSelfStudy(source);
  assert.equal(JSON.stringify(source), before);
  const scenes = activeVersion(record).scenes;
  assert.ok(scenes.length > 1 && scenes.every(scene => scene.blocks.length <= 12));
  assert.deepEqual(textsOf(scenes), paragraphs(30).map(element => element.text)); // đủ 30, đúng thứ tự
  assert.deepEqual(scenes.map(scene => scene.title), scenes.map((_, at) => `Slide dài (${at + 1}/${scenes.length})`));
  assert.ok(scenes.every(scene => scene.item_id === scenes[0].item_id && scene.origin === 'legacy' && scene.status === 'needs_review' && scene.confirmation === null));
  assert.equal(new Set(scenes.map(scene => scene.scene_id)).size, scenes.length);
  assert.equal(report.scenes, scenes.length);
  assert.equal(report.blocks, 30);
  assert.deepEqual(report.split.map(({ slide, parts, blocks }) => ({ slide, parts, blocks })), [{ slide: 'Slide dài', parts: scenes.length, blocks: 30 }]);
  assert.ok(scenes.every(scene => scene.problems.some(reason => reason.includes(`/${scenes.length}`) && reason.includes('thứ tự'))));
});

test('#93: hình và chú thích của nó không bị tách ở ranh giới 12 block; slide ≤ 12 block giữ nguyên một Cảnh', async () => {
  const elements = [...paragraphs(11), el('g', 'graph', { visual_id: 'v1' }), el('c', 'caption', { text: 'Hình 1: đồ thị x^2' }), ...paragraphs(2, 12)];
  const { record, report } = await convertLessonToSelfStudy(longLesson(elements));
  const scenes = activeVersion(record).scenes;
  assert.equal(scenes.length, 2);
  assert.deepEqual(scenes[0].blocks.map(block => block.kind), Array(11).fill('text'));
  assert.deepEqual(scenes[1].blocks.map(block => block.kind), ['visual', 'text', 'text', 'text']);
  assert.equal(scenes[1].blocks[1].text, 'Hình 1: đồ thị x^2');
  assert.equal(report.split[0].forced, false);
  const small = await convertLessonToSelfStudy(longLesson(paragraphs(12)));
  assert.equal(activeVersion(small.record).scenes.length, 1);
  assert.equal(small.report.split.length, 0);
  assert.equal(activeVersion(small.record).scenes[0].title, 'Slide dài');
});

test('#93: nhóm phụ thuộc lớn hơn 12 buộc phải tách, được báo rõ, vẫn không mất block; ghi chú slide có trong mọi phần', async () => {
  const elements = [el('g', 'graph', { visual_id: 'v1' }), ...Array.from({ length: 13 }, (_, at) => el(`c${at}`, 'caption', { text: `Chú thích ${at}` }))];
  const { record, report } = await convertLessonToSelfStudy(longLesson(elements, { notes: 'Ghi chú giáo viên' }));
  const scenes = activeVersion(record).scenes;
  assert.ok(scenes.every(scene => scene.blocks.length <= 12));
  assert.equal(scenes.reduce((sum, scene) => sum + scene.blocks.length, 0), 14);
  assert.equal(report.split[0].forced, true);
  assert.ok(scenes.every(scene => scene.problems.some(reason => reason.includes('Ghi chú của giáo viên'))));
  assert.ok(scenes.every(scene => scene.problems.some(reason => reason.includes('nhóm'))));
});

test('#93: nhóm bị cắt giữa chừng không bao giờ được coi là hợp lệ hay đã đối chiếu: không xác nhận, cần xem lại, phần mồ côi nêu rõ nguồn', async () => {
  const elements = [el('g', 'graph', { visual_id: 'v1' }), ...Array.from({ length: 13 }, (_, at) => el(`c${at}`, 'caption', { text: `Chú thích ${at}` }))];
  const { record, report } = await convertLessonToSelfStudy(longLesson(elements));
  const sealed = await sealFingerprints(normalizeSelfStudyLesson(record));
  const scenes = activeVersion(sealed).scenes;
  assert.ok(scenes.length >= 2 && report.split[0].forced === true);
  for (const scene of scenes) {
    assert.equal(scene.status, 'needs_review');
    assert.equal(scene.origin, 'legacy');
    assert.equal(scene.confirmation, null);
    assert.equal(reviewState(scene).state, 'none');
    assert.ok(scene.problems.some(reason => reason.includes('đối chiếu Bài giảng gốc')), 'mọi phần của nhóm bị cắt đều nêu cần đối chiếu nguồn');
    assert.ok(scene.blocks.every(block => block.kind !== 'question' || (block.question.evidence ?? []).length === 0)); // không bằng chứng nào được tạo ra
  }
  assert.equal(report.split[0].parts, scenes.length);
});
