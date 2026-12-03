import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activeVersion, addOutlineItem, applyGeneratedScenes, confirmOutline, moveScene, newSelfStudyLesson, removeScene, reopenOutline, updateScene,
} from '../src/shared/storage/selfStudy.js';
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
