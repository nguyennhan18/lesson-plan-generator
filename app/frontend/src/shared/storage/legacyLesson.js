/**
 * Bài giảng bản 3 -> Bài học tự học (T13 #75). Pure: it only reads the v3 lesson and returns a new record plus a
 * report; the original is never changed and nothing is verified or confirmed here. Whatever cannot be carried is
 * named in `report.unconverted` and marks its scene "cần xem lại"; nothing is invented and nothing is dropped silently.
 * A v2 project is converted with `convertLegacyProjectToV3` first (that function keeps the v2 record untouched).
 */
import { newSelfStudyLesson } from './selfStudy.js';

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
  if (type === 'image') return { problem: `Ảnh${text(element.alt) ? ` "${text(element.alt)}"` : ''} chưa chuyển được: Cảnh tự học chỉ nhận ảnh từ nguồn tài liệu đã đối chiếu. Hãy nhập lại nguồn gốc của ảnh.` };
  return { problem: `Phần tử loại "${type}" chưa chuyển được.` };
}

/** Returns { record, report }. `lesson` is a normalized schema_version 3 Bài giảng. */
export function convertLessonToSelfStudy(lesson) {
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
  const report = { source: record.lesson.converted_from, items: version.items.length, scenes: 0, blocks: 0, needs_review: [], unconverted: [], dropped_confirmations: [] };

  for (const slide of lesson.deck?.slides ?? []) {
    const item = itemByOld.get(slide.item_id);
    const heading = (slide.elements ?? []).find(element => element.type === 'title' && text(element.text));
    const title = text(heading?.text) || text(item?.title) || 'Slide';
    const problems = [LEGACY_NOTE];
    const blocks = [];
    for (const element of slide.elements ?? []) {
      const result = convertElement(element, visuals);
      if (result.block) blocks.push(result.block);
      if (result.review) problems.push(result.review);
      if (result.droppedToken) report.dropped_confirmations.push({ slide: title, ...result.droppedToken, reason: 'Xác nhận hình gắn với Bài giảng cũ nên không áp dụng cho Bài học tự học.' });
      if (result.problem) {
        problems.push(result.problem);
        report.unconverted.push({ slide: title, slide_id: slide.slide_id, element_id: element.element_id, type: element.type, reason: result.problem });
      }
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
    version.scenes.push({
      scene_id: newId(), item_id: idOf.get(slide.item_id), title, stage: STAGE_BY_KIND[item?.kind] ?? 'definition', blocks, source_refs: [],
      input_fingerprint: '', status: 'needs_review', origin: 'legacy', problems, confirmation: null, confirmation_history: [],
    });
    report.needs_review.push({ scene: title, reasons: problems.slice(1) });
    report.blocks += blocks.length;
  }
  report.scenes = version.scenes.length;
  if (lesson.deck?.review_token) {
    report.dropped_confirmations.push({ slide: null, visual_id: null, kind: 'deck', reason: 'Xác nhận chuyên môn của cả bộ slide thuộc Bài giảng cũ; Bài học tự học cần xác nhận lại từng Cảnh.' });
  }
  if (lesson.plan) report.unconverted.push({ slide: null, slide_id: null, element_id: null, type: 'plan', reason: 'Kế hoạch bài dạy (KHBD 5512) không thuộc Bài học tự học nên không chuyển.' });
  return { record, report };
}

/** The conversion report as a JSON file the teacher can keep next to the backup. */
export const reportFile = (report, title) => ({ filename: `bao-cao-chuyen-doi-${(title || 'bai-giang').replace(/[^\p{L}\p{N}]+/gu, '-')}.json`, text: JSON.stringify(report, null, 2) });
