import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { activeVersion, sceneFingerprint, sealFingerprints, normalizeSelfStudyLesson } from '../src/shared/storage/selfStudy.js';
import { convertLessonToSelfStudy } from '../src/shared/storage/legacyLesson.js';
import { normalizeLesson, saveLesson } from '../src/shared/storage/lessonProject.js';
import { previewConversion, saveConversion } from '../src/shared/storage/legacyConvertStore.js';
import { importSelfStudyBackup, listSelfStudyLessons, loadSelfStudyLesson } from '../src/shared/storage/selfStudyStore.js';
import { listProjects, saveProject } from '../src/shared/storage/projectStore.js';
import { LIMITS } from '../src/shared/storage/userImage.js';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import { IMAGES, JPEG_URL, PNG_URL, WEBP_URL, craftedPng, dataUrl } from './helpers/userImages.js';

const fakeDb = installFakeIndexedDB();
const el = (element_id, type, extra = {}) => ({ element_id, type, x: 100, y: 100, w: 400, h: 100, reveal: 0, parts: 1, ...extra });
const sha = base64 => createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex');

function v3(images, { withToken = true } = {}) {
  return normalizeLesson({
    schema_version: 3, project_id: 'p-img', title: 'Có ảnh',
    outline: { items: [{ item_id: 'i1', activity: 'Hình thành kiến thức', kind: 'Kiến thức trọng tâm', title: 'Định nghĩa', points: [], slide_count: 2, minutes: 10, visuals: [
      { visual_id: 'v1', kind: 'graph', origin: 'ai', status: withToken ? 'confirmed' : 'proposed', data: { expression: 'x^2' }, requirement_token: withToken ? 'tok-old' : undefined }], needs_review: false }] },
    deck: { revision: 2, review_token: withToken ? 'deck-tok-old' : undefined, slides: [
      { slide_id: 's1', item_id: 'i1', layout: 'Tiêu đề', notes: '', elements: [
        el('t', 'title', { text: 'Có ảnh' }), el('a', 'paragraph', { text: 'Trước ảnh (đã sửa tay)' }),
        ...images.map(([id, src, alt]) => el(id, 'image', { src, alt })), el('z', 'paragraph', { text: 'Sau ảnh' })] },
      { slide_id: 's2', item_id: 'i1', layout: 'Hình', notes: '', elements: [el('g', 'graph', { visual_id: 'v1' })] }] },
    annotations: {}, polls: {},
  });
}

const scenes = record => activeVersion(record).scenes;

test('v3: ảnh PNG/JPEG/WebP thành khối user_image giữ nguyên byte, SHA-256, kích thước, alt, thứ tự và nguồn gốc', async () => {
  const source = v3([['i-png', PNG_URL, 'Ảnh PNG'], ['i-jpg', JPEG_URL, ''], ['i-webp', WEBP_URL, 'Ảnh WebP']]);
  const before = JSON.stringify(source);
  const { record, report } = await convertLessonToSelfStudy(source);
  assert.equal(JSON.stringify(source), before);
  const [first, second] = scenes(record);
  assert.deepEqual(first.blocks.map(block => block.kind), ['text', 'user_image', 'user_image', 'user_image', 'text'], 'ảnh nằm đúng vị trí phần tử gốc');
  const images = first.blocks.filter(block => block.kind === 'user_image');
  assert.deepEqual(images.map(block => block.image.mime_type), ['image/png', 'image/jpeg', 'image/webp']);
  assert.deepEqual(images.map(block => block.image.data_base64), [IMAGES.png, IMAGES.jpeg, IMAGES.webp]);
  assert.deepEqual(images.map(block => block.image.sha256), [sha(IMAGES.png), sha(IMAGES.jpeg), sha(IMAGES.webp)]);
  assert.ok(images.every(block => block.image.width === 12 && block.image.height === 8));
  assert.deepEqual(images.map(block => block.image.alt), ['Ảnh PNG', '', 'Ảnh WebP']);
  assert.deepEqual(images[1].legacy_origin, { schema_version: 3, project_id: 'p-img', slide_id: 's1', element_id: 'i-jpg', source_path: '/deck/slides/0/elements/3' });
  assert.equal(first.blocks[0].text, 'Trước ảnh (đã sửa tay)');
  assert.equal(first.status, 'needs_review');
  assert.equal(first.origin, 'legacy');
  assert.equal(second.blocks[0].kind, 'visual');
  assert.equal(report.images.converted, 3);
  assert.equal(report.images.bytes, [IMAGES.png, IMAGES.jpeg, IMAGES.webp].reduce((sum, item) => sum + Buffer.from(item, 'base64').length, 0));
  assert.equal(report.unconverted.length, 0);
  assert.doesNotThrow(() => normalizeSelfStudyLesson(record));
});

test('v3: không mang token cũ sang; dấu vân tay Cảnh bao phủ cả khối ảnh', async () => {
  const { record } = await convertLessonToSelfStudy(v3([['i-png', PNG_URL, 'Alt gốc']]));
  assert.equal(JSON.stringify(record).includes('tok-old'), false);
  const sealed = await sealFingerprints(record);
  const [scene] = scenes(sealed);
  assert.equal(scene.confirmation, null);
  const edit = change => { const copy = structuredClone(scene); change(copy.blocks.find(block => block.kind === 'user_image')); return sceneFingerprint(copy); };
  const base = await sceneFingerprint(scene);
  for (const change of [
    block => { block.image.alt = 'Alt khác'; },
    block => { block.image.sha256 = 'f'.repeat(64); },
    block => { block.image.data_base64 = IMAGES.jpeg; },
    block => { block.legacy_origin.slide_id = 'khác'; },
    block => { block.legacy_origin.source_path = '/deck/slides/9'; },
  ]) assert.notEqual(await edit(change), base);
});

const cases = [
  ['SVG', dataUrl('image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')), /SVG|loại ảnh/i],
  ['GIF', dataUrl('image/gif', IMAGES.gif), /GIF|loại ảnh/i],
  ['WebP động', dataUrl('image/webp', IMAGES.webp_anim), /động/i],
  ['URL mạng', 'https://example.com/a.png', /data:|URL|mạng/i],
  ['blob:', 'blob:http://localhost/abc', /data:|URL|mạng|blob/i],
  ['file:', 'file:///etc/passwd', /data:|URL|mạng|file/i],
  ['MIME khai sai so với byte', dataUrl('image/jpeg', IMAGES.png), /không khớp|khớp/i],
  ['dữ liệu hỏng', dataUrl('image/png', 'AAAA'), /hỏng|không đọc/i],
  ['base64 sai', dataUrl('image/png', '@@@@'), /base64|hỏng/i],
  ['quá 4096 px', dataUrl('image/png', craftedPng({ width: 4097, height: 10 })), /4096/],
  ['quá 16 triệu pixel', dataUrl('image/png', craftedPng({ width: 4096, height: 4096 })), /pixel/i],
  ['quá 2 MiB', dataUrl('image/png', craftedPng({ bytes: LIMITS.maxImageBytes + 1 })), /2 MiB/],
  ['alt quá 1000 ký tự', PNG_URL, /alt|1000/i],
];
for (const [name, src, reason] of cases) {
  test(`v3: ảnh không hợp lệ (${name}) được báo, không có pixel thay thế, phần còn lại giữ nguyên`, async () => {
    const alt = name.startsWith('alt') ? 'a'.repeat(1001) : 'Ảnh lỗi';
    const source = v3([['bad', src, alt]]);
    const before = JSON.stringify(source);
    const { record, report } = await convertLessonToSelfStudy(source);
    assert.equal(JSON.stringify(source), before);
    const [first] = scenes(record);
    assert.deepEqual(first.blocks.map(block => block.kind), ['text', 'text']);
    assert.equal(JSON.stringify(record).includes('data:image'), false);
    assert.equal(first.status, 'needs_review');
    const entry = report.unconverted.find(item => item.type === 'image');
    assert.ok(entry, 'có dòng báo cáo');
    assert.equal(entry.element_id, 'bad');
    assert.match(entry.reason, reason);
    assert.ok(first.problems.some(text => text.includes(entry.reason)));
    assert.equal(report.images.converted, 0);
  });
}

test('v3: tổng 8 MiB/Bài học tính từng lần xuất hiện, kể cả cùng một ảnh lặp lại; phần vượt được báo', async () => {
  const big = craftedPng({ bytes: Math.floor(1.9 * 1024 * 1024) });
  const repeated = Array.from({ length: 5 }, (_, at) => [`r${at}`, dataUrl('image/png', big), `Lần ${at + 1}`]);
  const { record, report } = await convertLessonToSelfStudy(v3(repeated));
  const kept = scenes(record)[0].blocks.filter(block => block.kind === 'user_image');
  assert.equal(kept.length, 4);
  assert.deepEqual(kept.map(block => block.image.alt), ['Lần 1', 'Lần 2', 'Lần 3', 'Lần 4']);
  const over = report.unconverted.filter(item => item.type === 'image');
  assert.equal(over.length, 1);
  assert.equal(over[0].element_id, 'r4');
  assert.match(over[0].reason, /8 MiB/);
  assert.ok(report.images.bytes <= LIMITS.maxLessonBytes);
});

test('lưu, tải, xuất và nhập: byte ảnh còn nguyên; bản sửa tay ở khối ảnh bị từ chối trước mọi lần ghi', async () => {
  await saveLesson(v3([['i-png', PNG_URL, 'Ảnh PNG'], ['i-jpg', JPEG_URL, 'JPEG']]));
  const projectsBefore = JSON.stringify((await listProjects()).sort((a, b) => a.project_id.localeCompare(b.project_id)));
  const { saved, backup } = await saveConversion(await previewConversion({ projectId: 'p-img' }));
  assert.equal(JSON.stringify((await listProjects()).sort((a, b) => a.project_id.localeCompare(b.project_id))), projectsBefore);
  const loaded = await loadSelfStudyLesson(saved.lesson.lesson_id);
  const loadedImages = scenes(loaded)[0].blocks.filter(block => block.kind === 'user_image');
  assert.deepEqual(loadedImages.map(block => block.image.data_base64), [IMAGES.png, IMAGES.jpeg]);
  assert.deepEqual(JSON.parse(backup).lesson_versions[0].scenes[0].blocks.filter(block => block.kind === 'user_image').map(block => block.image.sha256), [sha(IMAGES.png), sha(IMAGES.jpeg)]);

  const tamper = change => { const bundle = JSON.parse(backup); bundle.lessons[0].lesson_id = 'imp-' + Math.random(); bundle.lesson_versions.forEach(version => { version.lesson_id = bundle.lessons[0].lesson_id; }); change(bundle); return JSON.stringify(bundle); };
  const count = (await listSelfStudyLessons()).length;
  const images = bundle => bundle.lesson_versions[0].scenes[0].blocks.filter(block => block.kind === 'user_image');
  for (const [name, change] of [
    ['hash sai', bundle => { images(bundle)[0].image.sha256 = '0'.repeat(64); }],
    ['byte đổi', bundle => { images(bundle)[0].image.data_base64 = IMAGES.webp; }],
    ['MIME sai', bundle => { images(bundle)[0].image.mime_type = 'image/jpeg'; }],
    ['kích thước nói dối', bundle => { images(bundle)[0].image.width = 13; }],
    ['alt dài', bundle => { images(bundle)[0].image.alt = 'a'.repeat(1001); }],
    ['URL mạng', bundle => { images(bundle)[0].image.data_base64 = 'https://example.com/a.png'; }],
    ['thiếu nguồn gốc', bundle => { delete images(bundle)[0].legacy_origin; }],
  ]) {
    await assert.rejects(importSelfStudyBackup(tamper(change)), /ảnh|Ảnh/, name);
    assert.equal((await listSelfStudyLessons()).length, count, `${name}: không ghi gì`);
  }
  const ok = await importSelfStudyBackup(tamper(() => {}));
  assert.equal(ok.imported, 1);
});

test('nhập: tổng ảnh qua mọi phiên bản vượt 8 MiB bị từ chối dù ảnh lặp lại; sao lưu cũ không có ảnh vẫn nhập được', async () => {
  const { saved, backup } = await saveConversion(await previewConversion({ projectId: 'p-img' }));
  const bundle = JSON.parse(backup);
  const lessonId = 'multi-' + saved.lesson.lesson_id;
  const big = craftedPng({ bytes: Math.floor(1.9 * 1024 * 1024) });
  const image = { mime_type: 'image/png', data_base64: big, sha256: sha(big), width: 12, height: 8, alt: '' };
  const origin = { schema_version: 3, project_id: 'p', slide_id: 's', element_id: null, source_path: '/x' };
  const version = (id, at) => ({ ...structuredClone(bundle.lesson_versions[0]), version_id: id, lesson_id: lessonId, scenes: [{ ...structuredClone(bundle.lesson_versions[0].scenes[0]), scene_id: `sc-${at}`, blocks: Array.from({ length: 3 }, () => ({ kind: 'user_image', image, legacy_origin: origin })) }] });
  bundle.lessons = [{ ...bundle.lessons[0], lesson_id: lessonId, active_version_id: 'va' }];
  bundle.lesson_versions = [version('va', 1), version('vb', 2)];
  const count = (await listSelfStudyLessons()).length;
  await assert.rejects(importSelfStudyBackup(JSON.stringify(bundle)), /8 MiB/);
  assert.equal((await listSelfStudyLessons()).length, count);

  const legacyPack = JSON.parse(backup);
  legacyPack.lessons[0].lesson_id = legacyPack.lesson_versions[0].lesson_id = 'old-pack';
  legacyPack.lesson_versions[0].scenes = [];
  assert.equal((await importSelfStudyBackup(JSON.stringify(legacyPack))).imported, 1);
});

test('hết dung lượng và hai tab: không ghi dở bản chuyển đổi có ảnh, bản xem trước dùng lại được, bản gốc không đổi', async () => {
  const snapshot = async () => JSON.stringify((await listProjects()).sort((a, b) => a.project_id.localeCompare(b.project_id)));
  const before = await snapshot();
  const count = (await listSelfStudyLessons()).length;
  const preview = await previewConversion({ projectId: 'p-img' });
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await assert.rejects(saveConversion(preview), error => error.reason === 'quota');
  assert.equal((await listSelfStudyLessons()).length, count);
  assert.equal(await snapshot(), before);
  const [a, b] = await Promise.all([saveConversion(preview), saveConversion(await previewConversion({ projectId: 'p-img' }))]);
  assert.notEqual(a.saved.lesson.lesson_id, b.saved.lesson.lesson_id);
  assert.equal((await listSelfStudyLessons()).length, count + 2);
  assert.equal(await snapshot(), before);
});

test('v2: ảnh raster ở các trường đã biết giữ thứ tự gốc, qua adapter không đổi bản ghi v2; trường lạ được báo, không đoán', async () => {
  const project = {
    schema_version: 2, project_id: 'ban-2-img', title: 'Dự án bản 2 có ảnh',
    deck: { slides: [
      { slide_number: 1, title: 'Mở đầu', content: ['Ý chính'], snapshot_3d_base64: PNG_URL },
      { slide_number: 2, title: 'Đồ thị', content: ['Hàm số'], chart_image_base64: JPEG_URL, formula_image_base64: WEBP_URL, mystery_picture: PNG_URL },
    ] },
    plan: null, outline: null, config: {}, annotations: {}, analytics: null,
  };
  await saveProject(project);
  const stored = JSON.stringify((await listProjects()).find(item => item.project_id === 'ban-2-img'));
  const preview = await previewConversion({ projectId: 'ban-2-img', legacy: true });
  const { saved: record } = await saveConversion(preview);
  assert.equal(JSON.stringify((await listProjects()).find(item => item.project_id === 'ban-2-img')), stored, 'bản ghi v2 không đổi một byte');
  const images = activeVersion(record).scenes.flatMap(scene => scene.blocks.filter(block => block.kind === 'user_image').map(block => ({ scene: scene.title, block })));
  assert.deepEqual(images.map(entry => entry.scene), ['Mở đầu', 'Đồ thị', 'Đồ thị']);
  assert.deepEqual(images.map(entry => entry.block.image.data_base64), [IMAGES.png, IMAGES.jpeg, IMAGES.webp]);
  assert.deepEqual(images.map(entry => entry.block.legacy_origin.source_path), ['/deck/slides/0/snapshot_3d_base64', '/deck/slides/1/chart_image_base64', '/deck/slides/1/formula_image_base64']);
  assert.ok(images.every(entry => entry.block.legacy_origin.schema_version === 2 && entry.block.legacy_origin.element_id === null && entry.block.legacy_origin.project_id === 'ban-2-img'));
  assert.ok(preview.report.unconverted.some(entry => entry.type === 'image' && entry.source_path === '/deck/slides/1/mystery_picture' && /chưa nhận diện/.test(entry.reason)));
});

test('giới hạn đã biết: validator chỉ đọc cấu trúc chunk/header, nên PNG đúng CRC, header và hash nhưng luồng điểm ảnh hỏng vẫn qua lưu/nhập (đã thử trên Chrome: ảnh vẫn báo load và decode() ok, nên Learn cũng không bắt được)', async () => {
  const hollow = craftedPng({ idatBytes: [0xde, 0xad, 0xbe, 0xef, 0xde, 0xad, 0xbe, 0xef] });
  await saveLesson(v3([['hollow', dataUrl('image/png', hollow), 'Rỗng']]));
  const { saved } = await saveConversion(await previewConversion({ projectId: 'p-img' }));
  const stored = scenes(await loadSelfStudyLesson(saved.lesson.lesson_id))[0].blocks.filter(block => block.kind === 'user_image');
  assert.equal(stored.length, 1);
  assert.equal(stored[0].image.data_base64, hollow);
});
