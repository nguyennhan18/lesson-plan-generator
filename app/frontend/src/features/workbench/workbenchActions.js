import { postJson } from '../../shared/api/client.js';
import {
  ACTIVITIES,
  addItemVisual,
  addSlideElement,
  convertLegacyProjectToV3,
  measureElementTextFit,
  normalizeLesson,
  listLessons,
  loadLesson,
  placeVisualOnItemSlide,
  readLessonFile,
  removeSlideElement,
  saveLesson,
  storedCopy,
  updateItemVisual,
  updateSlideElement,
  updateSlidePoll,
  replaceItemSlides,
} from '../../shared/storage/lessonProject.js';
import { LEGACY_SCHEMA_VERSION, LESSON_SCHEMA_VERSION, UNSUPPORTED_VERSION, loadProject } from '../../shared/storage/projectStore.js';
import { isStorageFull } from '../../shared/storage/storageFull.js';

/**
 * Bàn làm việc: open, import, save and export a Bài giảng bản 3.
 * The session is App state (getSession/setSession); these actions never drop the Bản soạn on their own. When a
 * save fails, the lesson stays open and marked unsaved, and nothing replaces it until it is saved or the teacher
 * chooses to drop it.
 */
export const CLASS_LEVEL_LABELS = { basic: 'Cơ bản', standard: 'Trung bình', advanced: 'Khá' };
export const LEVEL_CODE_BY_LABEL = Object.fromEntries(
  Object.entries(CLASS_LEVEL_LABELS).map(([code, label]) => [label, code]),
);
const SETTINGS_KEY = 'lessonai-workbench-settings';

function readStoredSettings() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SETTINGS_KEY) : null;
    if (!raw) return { model_provider: '', model_id: '' };
    const parsed = JSON.parse(raw);
    return {
      model_provider: typeof parsed?.model_provider === 'string' ? parsed.model_provider : '',
      model_id: typeof parsed?.model_id === 'string' ? parsed.model_id : '',
    };
  } catch {
    return { model_provider: '', model_id: '' };
  }
}

/** The words of an element, part by part; a part is named as in the form that edits it, the main wording has no name of its own. */
const partsOf = ({ text, latex, question, items, headers, rows, options }) => new Map([
  ['', latex || text || question],
  ...(items || []).map((line, i) => [`Dòng ${i + 1}`, line]),
  ...(headers || []).map((cell, c) => [`Tiêu đề cột ${c + 1}`, cell]),
  ...(rows || []).flatMap((row, r) => row.map((cell, c) => [`Hàng ${r + 1}, cột ${c + 1}`, cell])),
  ...(options || []).map(option => [`Phương án ${option.label}`, option.text]),
  ['Đáp án đúng', (options || []).filter(option => option.correct).map(option => option.label).join(', ')],
  ...(options || []).map(option => [`Giải thích ${option.label}`, option.why]),
]);

/**
 * What applying a proposal of Trợ giảng AI would change on its slide, part by part (#45). Read against the slide as it stands now:
 * the teacher can rewrite a formula on the canvas while the proposal is open.
 */
export function proposedChanges(slide, diffs) {
  return slide.elements.flatMap(element => {
    const { element_id, type } = element;
    const now = partsOf(element), next = partsOf(Object.assign({}, element, ...diffs.filter(diff => diff.element_id === element_id).map(diff => diff.after)));
    return [...new Set([...now.keys(), ...next.keys()])]
      .map(part => ({ element_id, type, part, before: now.get(part) || '', after: next.get(part) || '' }))
      .filter(({ before, after }) => before !== after);
  });
}

export const emptyWorkbench = () => ({
  lesson: null,        // Bản soạn đang mở (Bài giảng bản 3 đã chuẩn hóa)
  lessons: null,       // Bài giảng đã lưu trên máy; null khi chưa đọc được lần nào
  listFailed: false,   // lần đọc danh sách gần nhất thất bại
  legacyCount: 0,      // số dự án bản 2 trên máy
  legacyProjects: [],  // danh sách dự án bản 2 có thể chuyển sang bản 3 (#58)
  saveState: 'saved',  // 'saved' | 'saving' | 'unsaved' (lần lưu gần nhất thất bại)
  notice: null,        // { kind: 'info' | 'error' | 'save-failed' | 'save-conflict' | 'unsaved-hold', message } | { kind: 'conflict', message, lesson }
  settings: readStoredSettings(),
  preferredLevel: 'standard',
  analyticsData: null,
});

const STORAGE_FULL = 'bộ nhớ trình duyệt đã hết dung lượng';

function storageProblem(error) {
  return isStorageFull(error) ? STORAGE_FULL : error?.message || String(error);
}

/** Why the Bản soạn is not stored and what the teacher can do about it; `kind` picks the buttons beside it. */
function saveRefusal(error) {
  if (error?.code === 'conflict') {
    return { kind: 'save-conflict', message: 'Chưa lưu: Bài giảng này đã được sửa ở tab khác. Bản soạn ở tab này vẫn đang mở; hãy chọn bản cần giữ. Muốn giữ cả hai thì xuất tệp JSON trước.' };
  }
  if (isStorageFull(error)) {
    return { kind: 'save-failed', message: `Chưa lưu: ${STORAGE_FULL}. Bản soạn vẫn đang mở: hãy giữ tab này, giải phóng dung lượng ổ đĩa của máy rồi bấm "Lưu lại", hoặc xuất tệp JSON dự phòng. Đừng xóa dữ liệu duyệt web, vì các Bài giảng đã lưu nằm trong đó.` };
  }
  return { kind: 'save-failed', message: `Chưa lưu: ${storageProblem(error).replace(/[.\s]+$/, '')}. Bản soạn vẫn đang mở; hãy bấm "Lưu lại" hoặc xuất tệp JSON dự phòng.` };
}

/** The title without accents, signs or formula marks, so the file name is valid on every machine. */
function titleForFile(title, separator) {
  const words = (title || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .split(/[^A-Za-z0-9]+/).filter(Boolean).join(separator);
  return words.slice(0, 60).replace(/[-_]+$/, '');
}

function lessonFileName(lesson) {
  return `bai-giang-${titleForFile(lesson.title, '-').toLowerCase() || lesson.project_id}.json`;
}

export function exportFileName(prefix, lesson, extension) {
  return `${prefix}_${titleForFile(lesson.title, '_') || 'Bai_Giang'}.${extension}`;
}

function downloadFile(fileName, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

const UNSAVED_HOLD = 'Bản soạn đang mở chưa được lưu. Hãy bấm "Lưu lại"; nếu vẫn chưa lưu được thì xuất tệp JSON dự phòng rồi chọn "Bỏ bản đang mở".';
const CONFLICT_HOLD = 'Bản soạn đang mở chưa được lưu vì Bài giảng này đã được sửa ở tab khác. Hãy chọn bản cần giữ trước khi mở bài khác; muốn giữ cả hai thì xuất tệp JSON trước.';
const SAVING_HOLD = 'Bản soạn đang được lưu. Hãy thử lại sau giây lát.';

export function createWorkbenchActions({ getSession, setSession, download = downloadFile }) {
  let busy = false;
  const exclusive = action => async (...args) => {
    if (busy) return;
    busy = true;
    try { return await action(...args); }
    finally { busy = false; }
  };
  const patch = changes => setSession(previous => ({ ...previous, ...changes }));
  const report = (kind, message) => patch({ notice: { kind, message } });
  let refusal = null;   // why the last save failed (saveRefusal), while the Bản soạn is unsaved
  let held = null;      // what the teacher asked for when the unsaved Bản soạn stopped it; it goes on if they drop that Bản soạn
  let afterSave = null; // what a conversion has to tell: told once its Bài giảng is stored, not before
  let newest = null;    // the last Bài giảng handed to the store
  let writing = Promise.resolve(); // saves run one after another: a second one on top of the first would look like a change made in another tab
  const holdUnsaved = (next = null) => {
    const { saveState } = getSession();
    if (saveState === 'saved') return false;
    if (saveState === 'saving') { report('error', SAVING_HOLD); return true; }
    held = next;
    if (refusal?.kind === 'save-conflict') report('save-conflict', CONFLICT_HOLD);
    else report('unsaved-hold', UNSAVED_HOLD);
    return true;
  };
  /** Runs the action, or keeps it for dropDraft() while the open Bản soạn is unsaved. */
  const guarded = action => async (...args) => {
    if (!holdUnsaved(() => action(...args))) await action(...args);
  };

  async function refreshLessons() {
    try {
      patch({ ...await listLessons(), listFailed: false });
    } catch (error) {
      patch({ listFailed: true });
      report('error', `Không đọc được danh sách Bài giảng: ${storageProblem(error)}${isStorageFull(error) ? '. Các Bài giảng đã lưu vẫn còn; hãy giải phóng dung lượng ổ đĩa của máy rồi tải lại trang.' : ''}`);
    }
  }

  async function persist(lesson, introducedId = null) {
    newest = lesson;
    patch({ lesson, introducedId, saveState: 'saving', notice: null });
    const turn = writing.then(async () => {
      if (newest === lesson) await saveLesson(lesson); // one that waited behind a newer state of the same lesson has nothing left to add
    });
    writing = turn.catch(() => {});
    let failure = null;
    try { await turn; } catch (error) { failure = error; }
    if (newest !== lesson) return; // the newer save speaks for both
    refusal = failure && saveRefusal(failure);
    patch({ saveState: refusal ? 'unsaved' : 'saved', ...(refusal && { notice: refusal }) });
    if (refusal) return;
    held = null;
    await refreshLessons();
    if (afterSave) { report('info', afterSave); afterSave = null; }
  }

  async function openLesson(projectId) {
    try {
      const record = await loadProject(projectId);
      if (record && record.schema_version === LEGACY_SCHEMA_VERSION) {
        const converted = convertLegacyProjectToV3(record);
        // Converted before: that Bài giảng is the one the teacher has been editing since, and converting again would write over it.
        if ((await storedCopy(converted.lesson)).version === LESSON_SCHEMA_VERSION) {
          patch({ lesson: await loadLesson(converted.lesson.project_id), introducedId: null });
          report('info', 'Dự án bản 2 này đã được chuyển từ trước. Đang mở Bài giảng bản 3 của nó, giữ nguyên những gì bạn đã sửa.');
          return;
        }
        afterSave = converted.noticeMessage;
        await persist(converted.lesson);
        return;
      }
      patch({ lesson: await loadLesson(projectId), introducedId: null, notice: null });
    } catch (error) {
      report('error', storageProblem(error));
    }
  }

  async function closeLesson() {
    patch({ lesson: null, introducedId: null, notice: null });
    await refreshLessons();
  }

  /** `source` is the File the teacher picked, or its text. */
  async function importFile(source) {
    let text, incoming, stored, migrationNotice = null;
    try {
      text = typeof source === 'string' ? source : await source.text();
    } catch (error) {
      report('error', `Không đọc được tệp: ${storageProblem(error)}`);
      return;
    }
    try {
      const rawParsed = JSON.parse(text);
      if (rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed) && rawParsed.schema_version === LEGACY_SCHEMA_VERSION) {
        const converted = convertLegacyProjectToV3(rawParsed);
        incoming = converted.lesson;
        migrationNotice = converted.noticeMessage;
      } else {
        incoming = readLessonFile(text);
      }
    } catch (error) {
      report('error', error instanceof SyntaxError ? 'Tệp không phải JSON hợp lệ.' : storageProblem(error));
      return;
    }
    try {
      stored = await storedCopy(incoming);
    } catch {
      // Unreadable storage: open the file as the Bản soạn; saving it reports why it cannot be stored.
      stored = { state: 'none' };
    }
    if (stored.state === 'same') {
      patch({ lesson: incoming, introducedId: null, saveState: 'saved', notice: migrationNotice ? { kind: 'info', message: migrationNotice } : null });
      return;
    }
    if (stored.state === 'different' && stored.version !== LESSON_SCHEMA_VERSION) {
      report('error', `${UNSUPPORTED_VERSION}: trên máy có dự án bản ${stored.version ?? 'cũ'} «${stored.title}» cùng mã với tệp này. Bàn làm việc không ghi đè dự án đó.`);
      return;
    }
    if (stored.state === 'different') {
      patch({ notice: { kind: 'conflict', lesson: incoming, migrationNotice,
        message: `Trên máy đã có Bài giảng «${stored.title}» cùng mã với tệp vừa nhập nhưng nội dung khác. Thay bản trên máy bằng bản trong tệp?` } });
      return;
    }
    afterSave = migrationNotice;
    await persist(incoming);
  }

  const pendingImport = () => {
    const { notice } = getSession();
    return notice?.kind === 'conflict' ? notice.lesson : null;
  };

  async function replaceStored() {
    const incoming = pendingImport();
    if (!incoming) return;
    afterSave = getSession().notice.migrationNotice;
    await persist(incoming);
  }

  async function keepStored() {
    const incoming = pendingImport();
    patch({ notice: null });
    if (incoming) await guarded(openLesson)(incoming.project_id);
  }

  async function retrySave() {
    const { lesson } = getSession();
    if (lesson) await persist(lesson);
  }

  /** The teacher lets the unsaved Bản soạn go: the lesson or file they asked for opens, otherwise the list. */
  async function dropDraft() {
    if (getSession().saveState !== 'unsaved') return;
    const next = held;
    held = refusal = afterSave = null;
    patch({ lesson: null, introducedId: null, saveState: 'saved', notice: null });
    if (next) await next(); else await refreshLessons();
  }

  /** Another tab changed this Bài giảng: keep the Bản soạn of this tab in its place. */
  async function overwriteStored() {
    const { lesson, saveState } = getSession();
    if (!lesson || saveState !== 'unsaved') return;
    try { await loadProject(lesson.project_id); } catch { /* unreadable storage: the save below says why */ } // from here the stored copy counts as seen
    await persist(lesson);
  }

  /** Another tab changed this Bài giảng: take what it stored. The Bản soạn goes only after that copy has been read. */
  async function takeStored() {
    const { lesson, saveState } = getSession();
    if (!lesson || saveState !== 'unsaved') return;
    let stored;
    try { stored = await loadLesson(lesson.project_id); } catch (error) {
      report('save-conflict', `Chưa lấy được bản đã lưu: ${storageProblem(error).replace(/[.\s]+$/, '')}. Bản soạn ở tab này vẫn đang mở.`);
      return;
    }
    held = refusal = afterSave = null;
    patch({ lesson: stored, introducedId: null, saveState: 'saved', notice: null });
    await refreshLessons();
  }

  function exportLesson() {
    const { lesson } = getSession();
    if (lesson) download(lessonFileName(lesson), JSON.stringify(lesson, null, 2));
  }

  function withModelSettings(payload) {
    const settings = getSession().settings || {};
    const extra = {};
    if (settings.model_provider) extra.model_provider = settings.model_provider;
    if (settings.model_id) extra.model_id = settings.model_id;
    return { ...payload, ...extra };
  }

  function updateSettings(nextSettings) {
    const clean = {
      model_provider: (nextSettings?.model_provider || '').trim(),
      model_id: (nextSettings?.model_id || '').trim(),
    };
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
      }
    } catch {
      // preference only
    }
    patch({ settings: clean });
  }

  function setAnalyticsResult(analyticsData) {
    patch({ analyticsData });
  }

  function applyClassLevel(level) {
    if (level && CLASS_LEVEL_LABELS[level]) {
      patch({ preferredLevel: level });
    }
  }

  async function generateLesson(payload) {
    if (holdUnsaved()) return false;
    const generated = await outlineRequest('/api/v1/workbench/outline', withModelSettings(payload));
    if (generated.schema_version !== LESSON_SCHEMA_VERSION) {
      throw new Error('[invalid_ai_output] Máy chủ không trả Dàn ý bản 3.');
    }
    const { warnings, ...draft } = generated; // The sheet derives time feedback from the current items.
    const lesson = normalizeLesson({
      ...draft,
      project_id: crypto.randomUUID(),
      level: CLASS_LEVEL_LABELS[payload.level]
    });
    await persist(lesson, lesson.project_id);
    return true;
  }

  async function buildSlides() {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson) return false;
    const levelCode = LEVEL_CODE_BY_LABEL[lesson.level] || 'standard';
    const response = await outlineRequest('/api/v1/workbench/slides', withModelSettings({
      title: lesson.title || 'Bài giảng Toán 12',
      sgk: lesson.sgk ?? null,
      lesson_id: lesson.lesson_id ?? null,
      level: levelCode,
      outline: lesson.outline,
    }));
    const clearedItems = lesson.outline.items.map(item => ({ ...item, needs_review: false }));
    const updated = normalizeLesson({
      ...lesson,
      outline: { ...lesson.outline, items: clearedItems },
      deck: {
        revision: (lesson.deck?.revision ?? 0) + 1,
        slides: response.slides,
      },
    });
    await persist(updated);
    return true;
  }

  async function regenerateItemSlides(itemId) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson?.deck) return false;
    const levelCode = LEVEL_CODE_BY_LABEL[lesson.level] || 'standard';
    const response = await outlineRequest('/api/v1/workbench/slides/item', withModelSettings({
      title: lesson.title || 'Bài giảng Toán 12',
      sgk: lesson.sgk ?? null,
      lesson_id: lesson.lesson_id ?? null,
      level: levelCode,
      outline: lesson.outline,
      item_id: itemId,
    }));
    const updated = replaceItemSlides(lesson, itemId, response.slides);
    await persist(updated);
    return true;
  }

  async function changeElement(slideId, elementId, changes) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson?.deck) return false;
    const updated = updateSlideElement(lesson, slideId, elementId, changes);
    if (updated === lesson) return false;
    await persist(updated);
    return true;
  }

  async function addElement(slideId, elementInput) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson?.deck) return false;
    const updated = addSlideElement(lesson, slideId, elementInput);
    await persist(updated);
    return true;
  }

  async function removeElement(slideId, elementId) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson?.deck) return false;
    const updated = removeSlideElement(lesson, slideId, elementId);
    if (updated === lesson) return false;
    await persist(updated);
    return true;
  }

  async function updatePoll(slideId, counts) {
    const { lesson } = getSession();
    if (!lesson) return false;
    const updated = updateSlidePoll(lesson, slideId, counts);
    await persist(updated);
    return true;
  }

  async function addVisualToItem(itemId, visualInput, targetSlideId = null) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson) return false;
    const updated = addItemVisual(lesson, itemId, visualInput, targetSlideId);
    await persist(updated);
    return true;
  }

  async function confirmVisual(itemId, visualId, nextData) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson) return false;
    const item = lesson.outline.items.find(it => it.item_id === itemId);
    const visual = item?.visuals.find(v => v.visual_id === visualId);
    if (!item || !visual) throw new Error('Không tìm thấy Yêu cầu trực quan cần xác nhận.');
    const response = await outlineRequest('/api/v1/visuals/confirm', {
      project_id: lesson.project_id,
      item_id: itemId,
      kind: visual.kind,
      data: nextData,
      source: { title: item.title, points: item.points },
    });
    const updated = updateItemVisual(lesson, itemId, visualId, {
      status: 'confirmed',
      requirement_token: response.requirement_token,
      source_fingerprint: response.requirement?.spec?.source_fingerprint,
      data: { ...nextData, ...(response.requirement?.spec || {}) },
    });
    await persist(updated);
    return true;
  }

  async function placeVisualOnSlide(visualId, targetSlideId) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson?.deck) return false;
    const updated = placeVisualOnItemSlide(lesson, visualId, targetSlideId);
    await persist(updated);
    return true;
  }

  function deckWithOverflowCheck(deck) {
    if (!deck || !Array.isArray(deck.slides)) return deck;
    return {
      ...deck,
      slides: deck.slides.map(slide => ({
        ...slide,
        elements: (slide.elements || []).map(el => {
          const fit = measureElementTextFit(el);
          return (el.overflow || fit.overflow) ? { ...el, overflow: true } : el;
        }),
      })),
    };
  }

  async function checkDeckQuality() {
    const { lesson } = getSession();
    if (!lesson?.deck) throw new Error('Bài giảng chưa có Bộ slide để kiểm tra.');
    return outlineRequest('/api/v1/quality/workbench/check', {
      project_id: lesson.project_id,
      title: lesson.title || 'Bài giảng Toán 12',
      outline: lesson.outline,
      deck: deckWithOverflowCheck(lesson.deck),
    });
  }

  async function approveDeckQuality(contentFingerprint, reviewedIssueIds) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson?.deck) return false;
    const result = await outlineRequest('/api/v1/quality/workbench/approve', {
      project_id: lesson.project_id,
      title: lesson.title || 'Bài giảng Toán 12',
      outline: lesson.outline,
      deck: deckWithOverflowCheck(lesson.deck),
      acknowledged: true,
      content_fingerprint: contentFingerprint,
      reviewed_issue_ids: reviewedIssueIds,
    });
    const updated = normalizeLesson({
      ...lesson,
      deck: {
        ...lesson.deck,
        review_token: result.review_token,
      },
    });
    await persist(updated);
    return result;
  }

  async function askAssistant(slideId, userMessage) {
    const { lesson } = getSession();
    if (!lesson?.deck) throw new Error('Bài giảng chưa có Bộ slide.');
    const slide = lesson.deck.slides.find(s => s.slide_id === slideId);
    if (!slide) throw new Error('Không tìm thấy slide đang chọn.');
    return outlineRequest('/api/v1/chat/workbench/assistant', withModelSettings({
      project_id: lesson.project_id,
      title: lesson.title || 'Bài giảng Toán 12',
      slide,
      user_message: userMessage,
    }));
  }

  /**
   * Applies an accepted proposal by the rules of an edit by hand (#45), writing only the words it changes: what the teacher moved meanwhile stays.
   * Returns true once the proposal has been dealt with; until then the panel keeps it.
   */
  async function applyAssistantPatch({ slide_id, diffs }) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson?.deck) return false;
    const updated = diffs.reduce((draft, { element_id, after }) => updateSlideElement(draft, slide_id, element_id, after), lesson);
    if (updated !== lesson) await persist(updated);
    return true;
  }

  async function generateLessonPlan() {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson) return false;
    const levelCode = LEVEL_CODE_BY_LABEL[lesson.level] || 'standard';
    const response = await outlineRequest('/api/v1/workbench/lesson-plan', withModelSettings({
      title: lesson.title || 'Bài giảng Toán 12',
      sgk: lesson.sgk ?? null,
      lesson_id: lesson.lesson_id ?? null,
      level: levelCode,
      outline: lesson.outline,
    }));
    const updated = normalizeLesson({
      ...lesson,
      plan: {
        ...response.plan,
        needs_review: false,
      },
    });
    await persist(updated);
    return true;
  }

  async function updateLessonPlan(nextPlan) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson || !nextPlan) return false;
    const { review_token, ...restPlan } = nextPlan;
    const updated = normalizeLesson({
      ...lesson,
      plan: restPlan,
    });
    await persist(updated);
    return true;
  }

  async function downloadBinaryExport(url, payload, fallbackName) {
    const response = await postJson(url, payload);
    if (!response.ok) {
      let detailMsg = 'Không thể xuất tệp.';
      try {
        const err = await response.json();
        detailMsg = err.detail?.message || err.detail || detailMsg;
      } catch {
        // ignore
      }
      throw new Error(detailMsg);
    }
    const blob = await response.blob();
    if (typeof window !== 'undefined' && window.URL?.createObjectURL) {
      const objUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fallbackName;
      a.click();
      window.URL.revokeObjectURL(objUrl);
    }
    return blob;
  }

  async function exportPptx() {
    const { lesson } = getSession();
    if (!lesson?.deck?.slides?.length) throw new Error('Bài giảng chưa có Bộ slide để xuất PowerPoint.');
    return downloadBinaryExport('/api/v1/workbench/export-pptx', {
      project_id: lesson.project_id,
      title: lesson.title || 'Bài giảng Toán 12',
      outline: lesson.outline,
      deck: lesson.deck,
    }, exportFileName('Slide', lesson, 'pptx'));
  }

  async function exportDocx() {
    const { lesson } = getSession();
    if (!lesson?.plan) throw new Error('Bài giảng chưa có Kế hoạch bài dạy để xuất Word.');
    return downloadBinaryExport('/api/v1/lesson-plan/export-docx', {
      plan: lesson.plan,
    }, exportFileName('Giao_An_5512', lesson, 'docx'));
  }

  async function exportZip() {
    const { lesson } = getSession();
    if (!lesson?.plan && !lesson?.deck?.slides?.length) {
      throw new Error('Cần có Bộ slide hoặc Kế hoạch bài dạy để xuất gói ZIP.');
    }
    return downloadBinaryExport('/api/v1/lesson-plan/export-dual-package', {
      plan: lesson.plan,
      slide_deck: lesson.deck ? {
        schema_version: 3,
        project_id: lesson.project_id,
        title: lesson.title || 'Bài giảng Toán 12',
        outline: lesson.outline,
        deck: lesson.deck,
      } : null,
    }, exportFileName('Tron_Bo', lesson, 'zip'));
  }

  async function changeItems(change) {
    if (holdUnsaved()) return false;
    const { lesson } = getSession();
    if (!lesson) return false;
    const items = change(lesson.outline.items);
    if (items.length === lesson.outline.items.length && items.every((item, index) => item === lesson.outline.items[index])) return false;

    const positions = new Map(items.map(({ item_id }, index) => [item_id, index]));
    const deck = lesson.deck && {
      ...lesson.deck,
      review_token: undefined,
      revision: lesson.deck.revision + 1,
      slides: lesson.deck.slides.filter(slide => positions.has(slide.item_id))
        .sort((a, b) => positions.get(a.item_id) - positions.get(b.item_id))
    };
    const removedSlides = new Set(lesson.deck?.slides.filter(slide => !positions.has(slide.item_id)).map(slide => slide.slide_id));
    const keepSlideData = data => Object.fromEntries(Object.entries(data).filter(([id]) => !removedSlides.has(id)));
    const plan = lesson.plan && { ...lesson.plan, review_token: undefined, needs_review: true };
    const revised = normalizeLesson({
      ...lesson,
      outline: { ...lesson.outline, items }, deck, plan,
      annotations: keepSlideData(lesson.annotations), polls: keepSlideData(lesson.polls)
    });
    await persist(revised);
    return true;
  }

  const editItem = (id, fields) => changeItems(items => items.map(item => {
    if (item.item_id !== id) return item;
    const sourceChanged = (fields.title !== undefined && fields.title !== item.title)
      || (fields.points !== undefined && JSON.stringify(fields.points) !== JSON.stringify(item.points));
    const contentChanged = sourceChanged || (fields.slide_count !== undefined && fields.slide_count !== item.slide_count);
    if (!contentChanged && (fields.minutes === undefined || fields.minutes === item.minutes)) return item;
    const hasSlides = getSession().lesson.deck?.slides.some(slide => slide.item_id === id);
    // #37 signs the Mục's title and points together with the visual data.
    const visuals = sourceChanged ? item.visuals.map(visual => {
      if (visual.status !== 'confirmed') return visual;
      const { requirement_token, source_fingerprint, ...proposal } = visual;
      return { ...proposal, status: 'proposed' };
    }) : item.visuals;
    return { ...item, ...fields, visuals, needs_review: item.needs_review || Boolean(contentChanged && hasSlides) };
  }));

  async function addItem(activity, kind) {
    const id = crypto.randomUUID();
    const created = await changeItems(items => {
      const index = items.findIndex(item => ACTIVITIES.indexOf(item.activity) > ACTIVITIES.indexOf(activity));
      const next = [...items];
      next.splice(index < 0 ? next.length : index, 0, {
        item_id: id, activity, kind, title: 'Mục mới', points: [], slide_count: 1, minutes: 1
      });
      return next;
    });
    if (created) return id;
  }

  const removeItem = id => changeItems(items => items.filter(item => item.item_id !== id));

  const moveItem = (id, direction) => changeItems(items => {
    const index = items.findIndex(item => item.item_id === id);
    const neighbor = index + direction;
    if (index < 0 || items[neighbor]?.activity !== items[index].activity) return items;
    const next = [...items];
    [next[index], next[neighbor]] = [next[neighbor], next[index]];
    return next;
  });

  const dismissNotice = () => patch({ notice: null });

  return {
    refreshLessons, exportLesson, dismissNotice, updateSettings, setAnalyticsResult, applyClassLevel,
    checkDeckQuality, askAssistant, exportPptx, exportDocx, exportZip, updatePoll,
    openLesson: exclusive(guarded(openLesson)), closeLesson: exclusive(guarded(closeLesson)), importFile: exclusive(guarded(importFile)),
    replaceStored: exclusive(replaceStored), keepStored: exclusive(keepStored), retrySave: exclusive(retrySave),
    dropDraft: exclusive(dropDraft), overwriteStored: exclusive(overwriteStored), takeStored: exclusive(takeStored),
    generateLesson: exclusive(generateLesson), buildSlides: exclusive(buildSlides),
    regenerateItemSlides: exclusive(regenerateItemSlides), changeElement: exclusive(changeElement),
    addElement: exclusive(addElement), removeElement: exclusive(removeElement),
    addVisualToItem: exclusive(addVisualToItem), confirmVisual: exclusive(confirmVisual),
    placeVisualOnSlide: exclusive(placeVisualOnSlide), approveDeckQuality: exclusive(approveDeckQuality),
    applyAssistantPatch: exclusive(applyAssistantPatch), generateLessonPlan: exclusive(generateLessonPlan),
    updateLessonPlan: exclusive(updateLessonPlan),
    editItem: exclusive(editItem), addItem: exclusive(addItem),
    moveItem: exclusive(moveItem), removeItem: exclusive(removeItem)
  };
}

export async function outlineRequest(url, payload, options) {
  try {
    const response = await postJson(url, payload, options);
    const result = await response.json();
    if (response.ok) return result;
    throw new Error(`[${result.detail?.code || 'request_failed'}] ${result.detail?.message || 'Yêu cầu Dàn ý thất bại.'}`);
  } catch (error) {
    if (error.name === 'AbortError' || error.message.startsWith('[')) throw error;
    throw new Error('[connection_error] Không nhận được phản hồi từ máy chủ. Hãy thử lại.', { cause: error });
  }
}
