import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeVersion, addOutlineItem, applyGeneratedScenes, confirmOutline, newSelfStudyLesson, sealFingerprints, confirmScene, reviewState } from '../src/shared/storage/selfStudy.js';
import { addSourceText, attachSourceFigure, confirmFigure, figureProblem, flagFigureForReview, removeSourceFigure, unitProblem } from '../src/shared/storage/sourceFigures.js';
import { emptyHistory, visibleBlocks } from '../src/shared/storage/selfStudyHistory.js';

const source = { source_id: 's1', content_sha256: 'a'.repeat(64), display_name: 'bai.pptx', original_asset_id: 'orig', format: 'pptx' };
const ref = (extra = {}) => ({
  ref_id: 'r1', source_id: 's1', original_sha256: source.content_sha256, figure_kind: 'raster', locator: { kind: 'slide', index: 2, snapshot_sha256: null },
  candidates: [], crop: { asset_id: 'c1', x: 0.1, y: 0.1, width: 0.3, height: 0.3 }, page_asset_id: 'p1', condition_locators: [], status: 'resolved', reason: null, nearby_text: 'Điều kiện: x > 0', ...extra,
});

function lessonWithScene() {
  let record = confirmOutline(addOutlineItem(newSelfStudyLesson(), { title: 'Đồ thị' }));
  const item = activeVersion(record).items[0].item_id;
  record = applyGeneratedScenes(record, item, [{
    scene_id: 'c1', item_id: item, title: 'Cảnh 1', stage: 'visual', status: 'ready', origin: 'ai', problems: [], source_refs: [], input_fingerprint: 'f',
    blocks: [{ kind: 'text', text: 'Quan sát hình.' }, { kind: 'text', text: 'Từ hình, đọc nghiệm.' }],
  }]);
  return record;
}
const blocksOf = record => activeVersion(record).scenes[0].blocks;

test('chỉ hình đã đối chiếu (có vị trí, vùng cắt, điều kiện) mới gắn được vào Cảnh', () => {
  const record = lessonWithScene();
  for (const bad of [ref({ status: 'needs_condition_review' }), ref({ locator: null, status: 'needs_location_review', candidates: [{ kind: 'page', index: 1 }] }), ref({ crop: null })]) {
    assert.ok(figureProblem(bad));
    assert.throws(() => attachSourceFigure(record, 'c1', bad, source), /chưa|không/i);
  }
  assert.throws(() => attachSourceFigure(record, 'c1', ref({ source_id: 'khac' }), source), /không thuộc nguồn/);
  const next = attachSourceFigure(record, 'c1', ref(), source);
  const figure = blocksOf(next).at(-1);
  assert.equal(figure.kind, 'source_figure');
  assert.deepEqual([figure.source_id, figure.original_sha256, figure.locator.index, figure.crop.asset_id, figure.status], ['s1', source.content_sha256, 2, 'c1', 'resolved']);
  assert.equal(figure.evidence, undefined); // hình nguồn không mang bằng chứng Toán hay duyệt giáo viên
});

test('gắn hình làm Cảnh thành bản sửa tay và thu hồi xác nhận chuyên môn cũ', async () => {
  let record = await sealFingerprints(lessonWithScene());
  const scene = activeVersion(record).scenes[0];
  record = confirmScene(record, 'c1', { evidence_id: 'e', token: 't', signer_key_id: 'k', confirmed_at: 1780000000, content_fingerprint: scene.content_fingerprint });
  assert.equal(reviewState(activeVersion(record).scenes[0]).state, 'confirmed');
  const next = attachSourceFigure(record, 'c1', ref(), source);
  assert.equal(activeVersion(next).scenes[0].origin, 'manual');
  assert.equal(reviewState(activeVersion(next).scenes[0]).state, 'revoked');
});

test('phần phụ thuộc hình chờ khi hình chưa đối chiếu, phần độc lập vẫn học được, đối chiếu xong thì mở lại', () => {
  let record = attachSourceFigure(lessonWithScene(), 'c1', ref(), source, { dependsOn: [1] });
  const scene = () => activeVersion(record).scenes[0];
  const kinds = () => visibleBlocks(scene(), emptyHistory('l', 'v')).map(block => block.kind);
  assert.deepEqual(kinds(), ['text', 'text', 'source_figure']);
  record = flagFigureForReview(record, 'c1', blocksOf(record).at(-1).block_id);
  assert.deepEqual(kinds(), ['text', 'pending_source', 'source_figure']); // khối 1 độc lập vẫn còn
  assert.equal(visibleBlocks(scene(), emptyHistory('l', 'v'))[1].figure_name, 'bai.pptx');
  assert.throws(() => confirmFigure(record, 'c1', blocksOf(record).at(-1).block_id, ref({ status: 'needs_condition_review' })), /chưa/);
  record = confirmFigure(record, 'c1', blocksOf(record).at(-1).block_id, ref());
  assert.deepEqual(kinds(), ['text', 'text', 'source_figure']);
  record = removeSourceFigure(record, 'c1', blocksOf(record).at(-1).block_id);
  assert.equal(blocksOf(record).length, 2);
  assert.equal(blocksOf(record)[1].depends_on_figure, undefined);
});

test('phần phụ thuộc không được trỏ vào chính khối hình hay khối không tồn tại', () => {
  assert.throws(() => attachSourceFigure(lessonWithScene(), 'c1', ref(), source, { dependsOn: [7] }), /không hợp lệ/);
});

test('chữ, công thức, bảng chưa rõ chỉ vào Cảnh khi người dùng đã sửa theo nguồn; phần rõ vào thẳng', () => {
  const clear = { unit_id: 'u1', kind: 'paragraph', text: "f'(x) = 2x", locator: { kind: 'slide', index: 1 }, status: 'clear', reason: null };
  const unclear = { unit_id: 'u2', kind: 'paragraph', text: ' x = -1', locator: { kind: 'slide', index: 1 }, status: 'unclear', reason: 'ký tự Symbol' };
  const record = lessonWithScene();
  assert.equal(unitProblem(clear, null), null);
  assert.match(unitProblem(unclear, null), /chưa rõ/);
  assert.match(unitProblem(unclear, unclear.text), /giữ nguyên/);
  assert.throws(() => addSourceText(record, 'c1', source, unclear, null), /chưa rõ/);
  assert.equal(blocksOf(addSourceText(record, 'c1', source, clear)).at(-1).source.status, 'clear');
  const fixed = blocksOf(addSourceText(record, 'c1', source, unclear, '≥ x = -1')).at(-1);
  assert.deepEqual([fixed.text, fixed.source.status, fixed.source.unit_id], ['≥ x = -1', 'corrected_by_person', 'u2']);
});
