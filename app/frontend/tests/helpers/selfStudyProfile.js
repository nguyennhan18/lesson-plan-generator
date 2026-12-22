// One profile every backup test starts from (#83, #84): two lessons, a Khóa học with a prerequisite, learning history on one
// lesson version and, for the source slice, a lesson whose scene cites a synthetic source (figure and text).
// Shared on purpose: the Khóa học, history and source slices of the backup round-trip must describe the same data.
import { createHash } from 'node:crypto';
import { addLessonToCourse, addPrerequisite, newCourse } from '../../src/shared/storage/courseModel.js';
import { activeVersion, addOutlineItem, applyGeneratedScenes, confirmOutline, newSelfStudyLesson } from '../../src/shared/storage/selfStudy.js';
import { addSourceText, attachSourceFigure } from '../../src/shared/storage/sourceFigures.js';
import { saveCourse, saveSelfStudyLesson } from '../../src/shared/storage/selfStudyStore.js';
import { emptyHistory, moveTo, openHint, saveHistory, submitAttempt } from '../../src/shared/storage/selfStudyHistory.js';

export const question = {
  question_id: 'q1', question_fingerprint: 'fp-q1', kind: 'single_choice', prompt: 'p', conditions: [], hints: ['h1', 'h2'],
  solution_steps: ['s1'], options: ['a', 'b', 'c', 'd'].map(id => ({ option_id: id, text: id })), answer_option_id: 'b', evidence: [],
};

export async function lesson(title) {
  const record = newSelfStudyLesson();
  record.lesson.title = title;
  return saveSelfStudyLesson(record);
}
export const versionOf = record => record.lesson.active_version_id;

export async function studied(record) {
  let history = emptyHistory(record.lesson.lesson_id, versionOf(record));
  history = openHint(history, 'scene-1', question, 0);
  history = submitAttempt(history, 'scene-1', question, { option_id: 'c' });
  return saveHistory(moveTo(history, 'scene-1', 3));
}

export async function profile() {
  const [one, two] = [await lesson('Bài một'), await lesson('Bài hai')];
  const [x, y] = [one.lesson.lesson_id, two.lesson.lesson_id];
  const course = await saveCourse(addPrerequisite([y, x].reduce(addLessonToCourse, newCourse({ title: 'Khóa A', goals: ['G'] })), x, y));
  const history = await studied(one);
  return { one, two, x, y, course, history };
}

// ---- a synthetic source: bytes of our own, never a teacher's document ----

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const bytesOf = text => new TextEncoder().encode(text);

/** `source` as the server describes it, the `assets` the server would serve for it, and a resolved figure `reference`. */
export function syntheticSource(tag = 'a') {
  const bytes = {
    original: bytesOf(`PK-synthetic-pptx-${tag}`), snapshot: bytesOf(`%PDF-synthetic-${tag}`),
    page: bytesOf(`PNG-synthetic-page-${tag}`), crop: bytesOf(`PNG-synthetic-crop-${tag}`),
  };
  const ids = { original: `orig${tag}`, snapshot: `snap${tag}`, page: `page${tag}`, crop: `crop${tag}` };
  const media = {
    original: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', snapshot: 'application/pdf', page: 'image/png', crop: 'image/png',
  };
  const source = {
    source_id: `source-${tag}`, content_sha256: sha256(bytes.original), format: 'pptx', display_name: `nguon-${tag}.pptx`, original_asset_id: ids.original,
    render_snapshot: { asset_id: ids.snapshot, sha256: sha256(bytes.snapshot), renderer: 'LibreOffice', renderer_version: '1' },
  };
  const assets = Object.keys(bytes).map(name => ({ asset_id: ids[name], media_type: media[name], bytes: bytes[name] }));
  const reference = {
    ref_id: `ref-${tag}`, source_id: source.source_id, original_sha256: source.content_sha256, figure_kind: 'raster',
    locator: { kind: 'slide', index: 2, snapshot_sha256: source.render_snapshot.sha256 }, candidates: [], crop: { asset_id: ids.crop, x: 0.1, y: 0.1, width: 0.3, height: 0.3 },
    page_asset_id: ids.page, condition_locators: [], status: 'resolved', reason: null, nearby_text: 'Điều kiện: x > 0',
  };
  const unit = { unit_id: `unit-${tag}`, kind: 'paragraph', text: 'f(x) = x^2', locator: { kind: 'slide', index: 2 }, status: 'clear', reason: null };
  return { source, assets, reference, unit, bytes, ids };
}

/** A saved lesson whose only scene cites `fixture`: its figure and one clear paragraph. */
export async function citedLesson(fixture, title = 'Bài có nguồn') {
  let record = confirmOutline(addOutlineItem(newSelfStudyLesson(), { title: 'Đồ thị' }));
  record.lesson.title = title;
  const item = activeVersion(record).items[0].item_id;
  record = applyGeneratedScenes(record, item, [{
    scene_id: 'cited-scene', item_id: item, title: 'Cảnh có nguồn', stage: 'visual', status: 'ready', origin: 'ai', problems: [], source_refs: [], input_fingerprint: 'f',
    blocks: [{ kind: 'text', text: 'Quan sát hình.' }],
  }]);
  record = attachSourceFigure(record, 'cited-scene', fixture.reference, fixture.source);
  record = addSourceText(record, 'cited-scene', fixture.source, fixture.unit);
  return saveSelfStudyLesson(record);
}
