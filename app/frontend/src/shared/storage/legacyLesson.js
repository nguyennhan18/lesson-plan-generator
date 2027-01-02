/**
 * Bài giảng bản 3 -> Bài học tự học (T13 #75). Pure: it only reads the v3 lesson and returns a new record plus a
 * report; the original is never changed and nothing is verified or confirmed here. Whatever cannot be carried is
 * named in `report.unconverted` and marks its scene "cần xem lại"; nothing is invented and nothing is dropped silently.
 * A v2 project is converted with `convertLegacyProjectToV3` first (that function keeps the v2 record untouched).
 */
import { newSelfStudyLesson } from './selfStudy.js';
import { buildUserImage, LEGACY_IMAGE_LABEL, legacyOrigin, LIMITS, UserImageError } from './userImage.js';

const newId = () => crypto.randomUUID();
const STAGE_BY_KIND = {
  'Mở đầu': 'visual', 'Tình huống khởi động': 'visual', 'Kiến thức trọng tâm': 'definition', 'Ví dụ': 'example',
  'Bài luyện tập': 'practice', 'Câu hỏi trắc nghiệm': 'practice', 'Tổng kết': 'application',
};
export const LEGACY_NOTE = 'Chuyển từ Bài giảng cũ: nội dung chưa được kiểm chứng và chưa có giáo viên duyệt trong luồng tự học.';
const FIGURES = new Set(['graph', 'bbt', 'oxyz', 'solid']);
const text = value => (typeof value === 'string' ? value.trim() : '');

function questionFrom(element) {
  const options = Array.isArray(element.options) ? element.options : [];
  const correct = options.filter(option => option?.correct === true);
  if (!text(element.question) || options.length !== 4 || correct.length !== 1) return null;
  const ids = options.map(() => newId());
  const answer = options.findIndex(option => option.correct === true);
  return {
    kind: 'question',
    question: {
      question_id: newId(), kind: 'single_choice', prompt: text(element.question), conditions: [], hints: [],
      options: options.map((option, at) => ({ option_id: ids[at], text: text(option.text) })), answer_option_id: ids[answer],
      solution_steps: text(options[answer].why) ? [text(options[answer].why)] : [], evidence: [], // unverified: practice only until the common flow checks it
    },
  };
}

/** One slide element -> one scene block, or { problem } when it cannot be carried. */
function convertElement(element, visuals) {
  const type = element?.type;
  if (type === 'title') return { skip: true };
  if (type === 'paragraph' || type === 'caption') return text(element.text) ? { block: { kind: 'text', text: text(element.text) } } : { skip: true };
  if (type === 'text' || type === 'steps') {
    const lines = (Array.isArray(element.items) ? element.items : []).map(text).filter(Boolean);
    return lines.length ? { block: { kind: 'text', text: lines.join('\n') } } : { skip: true };
  }
  if (type === 'formula') return text(element.latex || element.text) ? { block: { kind: 'formula', latex: text(element.latex || element.text), conditions: [] } } : { skip: true };
  if (type === 'table') {
    const header = (element.headers ?? []).map(text);
    const rows = (element.rows ?? []).map(row => row.map(text));
    return header.length && rows.length ? { block: { kind: 'table', header, rows } } : { problem: 'Bảng thiếu tiêu đề hoặc dòng nên chưa chuyển được.' };
  }
  if (type === 'quiz') {
    const block = questionFrom(element);
    return block ? { block, review: 'Đáp án câu trắc nghiệm đến từ Bài giảng cũ, chưa được máy kiểm chứng.' } : { problem: 'Câu trắc nghiệm không đủ 4 phương án và đúng một đáp án nên chưa chuyển được.' };
  }
  if (FIGURES.has(type)) {
    const visual = visuals.get(element.visual_id);
    if (!visual) return { problem: 'Hình toán không còn yêu cầu trực quan tương ứng nên chưa chuyển được.' };
    return {
      block: { kind: 'visual', visual: { kind: visual.kind, data: structuredClone(visual.data ?? {}) } },
      review: 'Hình toán cần được kiểm chứng và xác nhận lại trong luồng tự học (xác nhận cũ gắn với Bài giảng cũ).',
      droppedToken: visual.requirement_token ? { visual_id: visual.visual_id, kind: visual.kind } : null,
    };
  }
  return { problem: `Phần tử loại "${type}" chưa chuyển được.` };
}

const IMAGE_RECORDED = 'Ảnh nằm nguyên trong Bài giảng gốc; hãy lấy ảnh từ bản gốc.';

/**
 * A picture of the old lesson -> a `user_image` block, byte for byte (no recompression), or { problem, reason } with the
 * reason it was refused. `budget.bytes` counts every occurrence against the 8 MiB lesson limit.
 */
async function convertImage({ src, alt, origin }, budget) {
  const label = text(alt) ? ` "${text(alt)}"` : '';
  try {
    const image = await buildUserImage({ src, alt: typeof alt === 'string' ? alt : '' });
    const bytes = (image.data_base64.length / 4) * 3 - (image.data_base64.endsWith('==') ? 2 : image.data_base64.endsWith('=') ? 1 : 0);
    if (budget.bytes + bytes > LIMITS.maxLessonBytes) throw new UserImageError('Thêm ảnh này sẽ vượt giới hạn 8 MiB ảnh cho một Bài học (tính từng lần xuất hiện).');
    budget.bytes += bytes;
    budget.converted += 1;
    return { block: { kind: 'user_image', image, legacy_origin: origin }, review: `${LEGACY_IMAGE_LABEL}.` };
  } catch (error) {
    if (!(error instanceof UserImageError)) throw error;
    const reason = `Ảnh${label} chưa chuyển được: ${error.message} ${IMAGE_RECORDED}`;
    return { problem: reason, imageProblem: { source_path: origin.source_path, reason } };
  }
}

const V2_RASTER_FIELDS = ['snapshot_3d_base64', 'chart_image_base64', 'formula_image_base64']; // slide fields of the v2 SlideSchema that hold a data URL

/** v2 raster fields of the deck slides, keyed by the slide_id given to `convertLegacyProjectToV3` (see legacyConvertStore). */
export function collectV2Images(record, slideIds) {
  const found = new Map();
  (Array.isArray(record.deck?.slides) ? record.deck.slides : []).forEach((slide, at) => {
    const known = V2_RASTER_FIELDS.filter(field => typeof slide?.[field] === 'string' && slide[field]).map(field => ({ src: slide[field], alt: '', source_path: `/deck/slides/${at}/${field}` }));
    const unknown = Object.entries(slide ?? {}).filter(([key, value]) => !V2_RASTER_FIELDS.includes(key) && value
      && (/^data:image\//i.test(typeof value === 'string' ? value : '') || (/image|base64/i.test(key) && typeof value === 'string' && key !== 'image_prompt')))
      .map(([key]) => ({ source_path: `/deck/slides/${at}/${key}`, reason: `Trường ảnh "${key}" của Bài giảng bản 2 chưa nhận diện nên chưa chuyển; không đoán nghĩa của trường. ${IMAGE_RECORDED}` }));
    if (known.length || unknown.length) found.set(slideIds[at], { known, unknown });
  });
  return found;
}

/** Hard ceiling of a Cảnh (same as AI scenes and the render API). */
export const MAX_SCENE_BLOCKS = 12;

/**
 * Cuts one slide's blocks into consecutive parts of at most MAX_SCENE_BLOCKS, never inside a dependent group
 * (`glued` holds the indexes of blocks that belong with the block before them, e.g. a caption with its figure).
 * Order is kept and no block is dropped. A group larger than the ceiling cannot stay whole: it is cut at the ceiling and `forced`.
 */
export function splitBlocks(blocks, glued = new Set()) {
  const groups = [];
  blocks.forEach((block, at) => { if (at > 0 && glued.has(at)) groups.at(-1).push(block); else groups.push([block]); });
  const parts = [];
  let forced = false;
  let current = [];
  const flush = () => { if (current.length) parts.push(current); current = []; };
  for (const group of groups) {
    if (group.length > MAX_SCENE_BLOCKS) {
      forced = true;
      flush();
      for (let at = 0; at < group.length; at += MAX_SCENE_BLOCKS) parts.push(group.slice(at, at + MAX_SCENE_BLOCKS));
    } else if (current.length + group.length > MAX_SCENE_BLOCKS) {
      flush();
      current = [...group];
    } else current.push(...group);
  }
  flush();
  return { parts, forced };
}

/** Returns { record, report }. `lesson` is a normalized schema_version 3 Bài giảng; `v2Images` comes from collectV2Images. */
export async function convertLessonToSelfStudy(lesson, { v2Images = new Map(), v2ProjectId = null } = {}) {
  const record = newSelfStudyLesson();
  const version = record.versions[0];
  record.lesson.title = text(lesson.title);
  record.lesson.language = 'vi';
  record.lesson.converted_from = { schema_version: lesson.schema_version, project_id: lesson.project_id, converted_at: new Date().toISOString() };
  const items = lesson.outline?.items ?? [];
  const idOf = new Map(items.map(item => [item.item_id, newId()]));
  version.items = items.map(item => ({ item_id: idOf.get(item.item_id), title: text(item.title), points: (item.points ?? []).map(text).filter(Boolean), source_refs: [], input_fingerprint: '' }));
  const visuals = new Map(items.flatMap(item => (item.visuals ?? []).map(visual => [visual.visual_id, visual])));
  const itemByOld = new Map(items.map(item => [item.item_id, item]));
  const budget = { bytes: 0, converted: 0 };
  const report = { source: record.lesson.converted_from, items: version.items.length, scenes: 0, blocks: 0, needs_review: [], unconverted: [], split: [], dropped_confirmations: [], images: { converted: 0, bytes: 0 } };
  const note = (problems, reason) => { if (!problems.includes(reason)) problems.push(reason); };
  const absorb = (result, { problems, blocks, slide, slide_id, element_id }) => {
    if (result.block) blocks.push(result.block);
    if (result.review) note(problems, result.review);
    if (result.problem) {
      problems.push(result.problem);
      report.unconverted.push({ slide, slide_id, element_id, type: 'image', ...(result.imageProblem ?? {}), reason: result.problem });
    }
  };

  for (const [slideAt, slide] of (lesson.deck?.slides ?? []).entries()) {
    const item = itemByOld.get(slide.item_id);
    const heading = (slide.elements ?? []).find(element => element.type === 'title' && text(element.text));
    const title = text(heading?.text) || text(item?.title) || 'Slide';
    const problems = [LEGACY_NOTE];
    const blocks = [];
    const glued = new Set(); // blocks that stay with the block before them when a long slide is split
    for (const [elementAt, element] of (slide.elements ?? []).entries()) {
      if (element?.type === 'image') {
        const origin = legacyOrigin(v2ProjectId // then `lesson` is a copy of the v2 project in memory: only the v2 record can be looked up
          ? { schema_version: 2, project_id: v2ProjectId, slide_id: slide.slide_id, source_path: element.source_path }
          : { schema_version: 3, project_id: lesson.project_id, slide_id: slide.slide_id, element_id: element.element_id, source_path: `/deck/slides/${slideAt}/elements/${elementAt}` });
        const image = await convertImage({ src: element.src, alt: element.alt, origin }, budget);
        absorb(image, { problems, blocks, slide: title, slide_id: slide.slide_id, element_id: element.element_id });
        continue;
      }
      const result = convertElement(element, visuals);
      if (result.block) {
        if (element.type === 'caption' && blocks.length) glued.add(blocks.length);
        blocks.push(result.block);
      }
      if (result.review) problems.push(result.review);
      if (result.droppedToken) report.dropped_confirmations.push({ slide: title, ...result.droppedToken, reason: 'Xác nhận hình gắn với Bài giảng cũ nên không áp dụng cho Bài học tự học.' });
      if (result.problem) {
        problems.push(result.problem);
        report.unconverted.push({ slide: title, slide_id: slide.slide_id, element_id: element.element_id, type: element.type, reason: result.problem });
      }
    }
    const fromV2 = v2Images.get(slide.slide_id);
    for (const entry of fromV2?.known ?? []) {
      const origin = legacyOrigin({ schema_version: 2, project_id: v2ProjectId ?? lesson.project_id, slide_id: slide.slide_id, element_id: null, source_path: entry.source_path });
      absorb(await convertImage({ src: entry.src, alt: entry.alt, origin }, budget), { problems, blocks, slide: title, slide_id: slide.slide_id, element_id: null });
    }
    for (const entry of fromV2?.unknown ?? []) {
      problems.push(entry.reason);
      report.unconverted.push({ slide: title, slide_id: slide.slide_id, element_id: null, type: 'image', source_path: entry.source_path, reason: entry.reason });
    }
    if (text(slide.notes)) {
      const reason = 'Ghi chú của giáo viên trên slide chưa có chỗ trong Cảnh tự học nên chưa chuyển.';
      problems.push(reason);
      report.unconverted.push({ slide: title, slide_id: slide.slide_id, element_id: null, type: 'notes', reason });
    }
    if (!blocks.length) {
      const reason = 'Slide không có nội dung nào chuyển được.';
      problems.push(reason);
      report.unconverted.push({ slide: title, slide_id: slide.slide_id, element_id: null, type: 'slide', reason });
      blocks.push({ kind: 'text', text: `(Slide "${title}" chưa có nội dung chuyển được. Hãy xem lại Bài giảng gốc.)` });
    }
    const { parts, forced } = splitBlocks(blocks, glued);
    if (parts.length > 1) report.split.push({ slide: title, slide_id: slide.slide_id, parts: parts.length, blocks: blocks.length, forced });
    for (const [partAt, part] of parts.entries()) {
      const partProblems = parts.length > 1
        ? [...problems, `Phần ${partAt + 1}/${parts.length} của slide «${title}»: Cảnh dài được tách theo thứ tự gốc, không bỏ nội dung.${forced ? ' Một nhóm nội dung phụ thuộc nhau dài hơn 12 khối nên buộc phải cắt giữa nhóm; hãy đối chiếu Bài giảng gốc.' : ''}`]
        : problems;
      version.scenes.push({
        scene_id: newId(), item_id: idOf.get(slide.item_id), title: parts.length > 1 ? `${title} (${partAt + 1}/${parts.length})` : title,
        stage: STAGE_BY_KIND[item?.kind] ?? 'definition', blocks: part, source_refs: [],
        input_fingerprint: '', status: 'needs_review', origin: 'legacy', problems: [...partProblems], confirmation: null, confirmation_history: [],
      });
      report.needs_review.push({ scene: parts.length > 1 ? `${title} (${partAt + 1}/${parts.length})` : title, reasons: partProblems.slice(1) });
      report.blocks += part.length;
    }
  }
  report.scenes = version.scenes.length;
  report.images = { converted: budget.converted, bytes: budget.bytes };
  if (lesson.deck?.review_token) {
    report.dropped_confirmations.push({ slide: null, visual_id: null, kind: 'deck', reason: 'Xác nhận chuyên môn của cả bộ slide thuộc Bài giảng cũ; Bài học tự học cần xác nhận lại từng Cảnh.' });
  }
  if (lesson.plan) report.unconverted.push({ slide: null, slide_id: null, element_id: null, type: 'plan', reason: 'Kế hoạch bài dạy (KHBD 5512) không thuộc Bài học tự học nên không chuyển.' });
  return { record, report };
}

/** The conversion report as a JSON file the teacher can keep next to the backup. */
export const reportFile = (report, title) => ({ filename: `bao-cao-chuyen-doi-${(title || 'bai-giang').replace(/[^\p{L}\p{N}]+/gu, '-')}.json`, text: JSON.stringify(report, null, 2) });
