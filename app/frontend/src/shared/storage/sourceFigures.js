/**
 * Source figures and source text inside a Cảnh (T10.2 #72). Pure functions over a Bài học record.
 * A figure only enters a scene once the server confirmed its position and the person confirmed its conditions
 * (status "resolved"). It is a picture from the source: it never counts as maths-verified or teacher-approved,
 * and its fingerprint is part of the scene content, so adding one withdraws an earlier confirmation.
 */
import { SelfStudyDataError, findScene, sceneVersion, withdrawConfirmation } from './selfStudy.js';

const clone = value => structuredClone(value);
const fail = message => { throw new SelfStudyDataError(message); };

/** Why this reference cannot be placed in a scene yet, or null. */
export function figureProblem(ref) {
  if (ref.status === 'resolved' && ref.locator && ref.crop) return null;
  if (!ref.locator) return 'Vị trí hình trong nguồn chưa rõ. Mở nguồn gốc, chọn đúng trang rồi xác nhận.';
  if (!ref.crop) return 'Chưa có vùng cắt của hình nên chưa dùng được. Mở nguồn gốc để đối chiếu.';
  return 'Điều kiện của hình chưa được đối chiếu. Mở nguồn gốc, kiểm tra điều kiện đề bài rồi xác nhận.';
}

function touched(scene) {
  scene.origin = 'manual';
  withdrawConfirmation(scene, 'content_changed');
}

export function attachSourceFigure(record, sceneId, ref, source, { dependsOn = [] } = {}) {
  const problem = figureProblem(ref);
  if (problem) fail(problem);
  if (ref.source_id !== source.source_id) fail('Hình không thuộc nguồn đã chọn.');
  const next = clone(record);
  const scene = findScene(sceneVersion(next), sceneId);
  const blockId = crypto.randomUUID();
  for (const at of dependsOn) {
    if (!Number.isInteger(at) || !scene.blocks[at] || scene.blocks[at].kind === 'source_figure') fail('Phần phụ thuộc không hợp lệ.');
    scene.blocks[at].depends_on_figure = blockId;
  }
  scene.blocks.push({
    kind: 'source_figure', block_id: blockId, source_id: source.source_id, original_sha256: source.content_sha256, display_name: source.display_name,
    original_asset_id: source.original_asset_id, ref_id: ref.ref_id, figure_kind: ref.figure_kind, locator: ref.locator, crop: ref.crop,
    page_asset_id: ref.page_asset_id ?? null, nearby_text: ref.nearby_text ?? null, status: 'resolved', conditions_confirmed: true,
  });
  touched(scene);
  return next;
}

/** The person found the figure or its conditions no longer match the source: its dependent parts wait, the rest stays. */
export function flagFigureForReview(record, sceneId, blockId) {
  const next = clone(record);
  const scene = findScene(sceneVersion(next), sceneId);
  const block = scene.blocks.find(entry => entry.block_id === blockId && entry.kind === 'source_figure');
  if (!block) fail('Không tìm thấy hình nguồn.');
  block.status = 'needs_condition_review';
  touched(scene);
  return next;
}

/** After the server resolved the same reference again. */
export function confirmFigure(record, sceneId, blockId, ref) {
  const next = clone(record);
  const scene = findScene(sceneVersion(next), sceneId);
  const block = scene.blocks.find(entry => entry.block_id === blockId && entry.kind === 'source_figure');
  if (!block || block.ref_id !== ref.ref_id) fail('Không tìm thấy hình nguồn.');
  const problem = figureProblem(ref);
  if (problem) fail(problem);
  Object.assign(block, { status: 'resolved', locator: ref.locator, crop: ref.crop, page_asset_id: ref.page_asset_id ?? null, conditions_confirmed: true });
  touched(scene);
  return next;
}

export function removeSourceFigure(record, sceneId, blockId) {
  const next = clone(record);
  const scene = findScene(sceneVersion(next), sceneId);
  if (!scene.blocks.some(entry => entry.block_id === blockId)) fail('Không tìm thấy hình nguồn.');
  scene.blocks = scene.blocks.filter(entry => entry.block_id !== blockId);
  for (const block of scene.blocks) if (block.depends_on_figure === blockId) delete block.depends_on_figure;
  touched(scene);
  return next;
}

/** Why a unit cannot go into a scene as it stands, or null. A formula or table that could not be read clearly needs the person's corrected text first. */
export function unitProblem(unit, correctedText) {
  if (unit.status === 'clear') return null;
  if (!correctedText || !correctedText.trim()) return `Phần này chưa rõ${unit.reason ? ` (${unit.reason})` : ''}. Đối chiếu với nguồn, sửa nội dung rồi xác nhận.`;
  if (correctedText.trim() === unit.text.trim()) return 'Nội dung chưa rõ vẫn giữ nguyên. Hãy sửa đúng theo nguồn gốc trước khi dùng.';
  return null;
}

export function addSourceText(record, sceneId, source, unit, correctedText = null) {
  const problem = unitProblem(unit, correctedText);
  if (problem) fail(problem);
  const next = clone(record);
  const scene = findScene(sceneVersion(next), sceneId);
  scene.blocks.push({
    kind: 'text', text: unit.status === 'clear' ? unit.text : correctedText.trim(),
    source: { source_id: source.source_id, unit_id: unit.unit_id, locator: unit.locator, status: unit.status === 'clear' ? 'clear' : 'corrected_by_person' },
  });
  touched(scene);
  return next;
}
