/**
 * IndexedDB store for Bài học tự học (T04 #66). Its own database, so the old `lessonai-projects` store
 * (schema_version 2/3) is never opened, upgraded or written by this module.
 * A write never reports success unless the transaction committed (zero-fallback, ADR 0001).
 */
import { normalizeCourse } from './courseModel.js';
import { COURSES, LESSONS, openDatabase, SelfStudySaveError } from './selfStudyDb.js';
import { buildBackupBundle, parseBackupBundle } from './selfStudyBackup.js';
import { importHistory, loadHistory } from './selfStudyHistory.js';
import { buildSourcePack, importSources, missingSources, verifySourcePack } from './selfStudySources.js';
import { isStorageFull, settle } from './storageFull.js';
import {
  assertFingerprints, assertUserImages, normalizeSelfStudyLesson, sameContent, sealFingerprints, SelfStudyDataError,
} from './selfStudy.js';

const STORE = LESSONS;

export { SelfStudySaveError };

const toStored = record => ({ lesson_id: record.lesson.lesson_id, lesson: record.lesson, versions: record.versions });
const fromStored = ({ lesson, versions }) => ({ lesson, versions });

/** Clearing the browsing data would free space too, but it deletes every saved lesson: the texts below say so. */
const FREE_DISK = 'giải phóng dung lượng ổ đĩa của máy';

// The editor, the conversion of an old Bài giảng and the multi-lesson run all show this refusal, so it promises only what holds on all three.
const lessonNotSaved = cause => (isStorageFull(cause)
  ? new SelfStudySaveError('quota', `Bộ nhớ trình duyệt đã đầy nên Bài học chưa được lưu. Hãy giữ tab này, ${FREE_DISK} rồi thử lại. Đừng xóa dữ liệu duyệt web khi chưa tải bản sao lưu, vì các Bài học đã lưu nằm trong đó.`)
  : new SelfStudySaveError('unavailable', 'Trình duyệt không ghi được vào kho lưu trữ nên Bài học chưa được lưu. Hãy giữ tab này rồi thử lại.'));
const courseNotSaved = cause => (isStorageFull(cause)
  ? new SelfStudySaveError('quota', `Bộ nhớ trình duyệt đã đầy nên thay đổi vừa rồi của Khóa học chưa được lưu. Hãy ${FREE_DISK} rồi làm lại thay đổi đó.`)
  : new SelfStudySaveError('unavailable', 'Trình duyệt không ghi được vào kho lưu trữ nên thay đổi vừa rồi của Khóa học chưa được lưu. Hãy thử lại.'));

/**
 * Compare-and-write on `lesson.revision`: the stored revision must equal the record's, then the stored
 * one becomes revision + 1. Returns the saved record (fingerprints written, revision advanced).
 */
export async function saveSelfStudyLesson(record) {
  let sealed;
  try {
    sealed = normalizeSelfStudyLesson(await sealFingerprints(record));
    await assertUserImages(sealed);
  } catch (error) {
    if (error instanceof SelfStudyDataError) throw new SelfStudySaveError('invalid', error.message);
    throw error;
  }
  const expected = sealed.lesson.revision;
  const next = { lesson: { ...sealed.lesson, revision: expected + 1 }, versions: sealed.versions };
  let db;
  try { db = await openDatabase(); } catch (error) { throw lessonNotSaved(error); }
  return new Promise((resolve, reject) => {
    let failure;
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const read = store.get(next.lesson.lesson_id);
    read.onsuccess = () => {
      const stored = read.result;
      if ((stored?.lesson?.revision ?? 0) !== expected) {
        failure = new SelfStudySaveError('conflict', 'Bài học đã được sửa ở tab khác nên bản ở tab này chưa được lưu.');
        tx.abort();
        return;
      }
      try {
        store.put(toStored(next));
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    settle(tx, () => { db.close(); resolve(next); }, cause => {
      db.close();
      reject(failure instanceof SelfStudySaveError ? failure : lessonNotSaved(failure || cause));
    });
  });
}

/**
 * The open lesson as a new one with its own IDs, for a write refused because another tab stored a newer copy: both stay on this browser, and one
 * backup can carry both (a version ID is unique in a file). Content, sources and signed confirmations are the same (a signature covers the content,
 * not the lesson's ID); the learning history stays with the lesson the copy was made from.
 */
export function separateCopy(record) {
  const copy = structuredClone(record);
  const lessonId = crypto.randomUUID();
  const ids = new Map(copy.versions.map(version => [version.version_id, crypto.randomUUID()]));
  return {
    lesson: {
      ...copy.lesson, lesson_id: lessonId, revision: 0, active_version_id: ids.get(copy.lesson.active_version_id),
      title: `${copy.lesson.title.trim() || 'Bài học chưa đặt tên'} (bản riêng)`,
    },
    versions: copy.versions.map(version => ({ ...version, version_id: ids.get(version.version_id), lesson_id: lessonId })),
  };
}

async function readAll(storeName = STORE) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const request = tx.objectStore(storeName).getAll();
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('Không đọc được các Bài học đã lưu.')); };
  });
}

async function readOne(lessonId, storeName = STORE) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const request = tx.objectStore(storeName).get(lessonId);
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('Không đọc được Bài học đã lưu.')); };
  });
}

export async function loadSelfStudyLesson(lessonId) {
  const stored = await readOne(lessonId);
  if (!stored) throw new SelfStudyDataError('Không tìm thấy Bài học trên máy này.');
  return assertFingerprints(normalizeSelfStudyLesson(fromStored(stored)));
}

/** Summaries only; one damaged record is listed as damaged instead of hiding the others. */
export async function listSelfStudyLessons() {
  const rows = await readAll();
  return rows.map(row => {
    const lesson = row?.lesson ?? {};
    const active = row?.versions?.find?.(version => version.version_id === lesson.active_version_id);
    return {
      lesson_id: row?.lesson_id,
      title: typeof lesson.title === 'string' ? lesson.title : '',
      items: Array.isArray(active?.items) ? active.items.length : 0,
      outline_status: active?.outline_status === 'confirmed' ? 'confirmed' : 'draft',
    };
  }).sort((a, b) => a.title.localeCompare(b.title, 'vi') || String(a.lesson_id).localeCompare(String(b.lesson_id)));
}

/**
 * Writes a parsed backup. Nothing already on this browser is replaced: identical content counts as `same`, different
 * content is reported in `conflicts` and kept as it is. Order: lessons, then Khóa học, then learning history. Every
 * check (formats, IDs, links, versions, cycles) runs first, so a bad file writes nothing. Each step is idempotent: if a
 * later step fails, nothing is lost and importing the same file again completes it (#83).
 */
export async function importSelfStudyBackup(text, { leaveOutOversizedSources = false } = {}) {
  const { records, courses, histories, sources, leftOut } = parseBackupBundle(text, { leaveOutOversizedSources });
  for (const record of records) await assertFingerprints(record);
  await verifySourcePack(sources);
  const known = new Set([...(await readAll()).map(row => row.lesson_id), ...records.map(record => record.lesson.lesson_id)]);
  for (const course of courses) {
    if (course.lesson_ids.some(id => !known.has(id))) {
      throw new SelfStudyDataError(`Dữ liệu sao lưu không hợp lệ: liên kết hỏng, Khóa học "${course.title || course.course_id}" trỏ tới Bài học không có trong tệp và không có trên máy này.`);
    }
  }
  // Sources first, in one transaction: if the browser is full nothing else is written, and a later failure leaves only copies that importing again completes.
  const sourceResult = await importSources(sources);
  const result = await importLessons(records); // a pack from before #83 has no courses or history: its result keeps the old shape
  if (courses.length) {
    try {
      result.courses = await importCourses(courses);
    } catch (error) {
      throw isStorageFull(error)
        ? new SelfStudySaveError('quota', `Bài học đã nhập nhưng bộ nhớ trình duyệt đã đầy nên chưa ghi được Khóa học. Hãy ${FREE_DISK} rồi nhập lại cùng tệp để hoàn tất.`)
        : new SelfStudySaveError('unavailable', 'Bài học đã nhập nhưng chưa ghi được Khóa học vào trình duyệt. Nhập lại cùng tệp để hoàn tất.');
    }
  }
  const tooLarge = new Set(leftOut.map(entry => entry.source_id));
  const lacking = (await missingSources(records)).map(entry => (tooLarge.has(entry.source_id) ? { ...entry, reason: 'too_large' } : entry));
  if (sources.length || lacking.length || leftOut.length) result.sources = { ...sourceResult, missing: lacking, ...(leftOut.length ? { left_out: leftOut } : {}) };
  const versionsOf = new Map((await readAll()).map(row => [row.lesson_id, new Set((row.versions ?? []).map(version => version.version_id))]));
  if (histories.length) result.history = { imported: 0, same: 0, skipped: 0 };
  for (const history of histories) {
    if (!versionsOf.get(history.lesson_id)?.has(history.version_id)) { result.history.skipped += 1; continue; }
    try {
      result.history[await importHistory(history) === 'imported' ? 'imported' : 'same'] += 1;
    } catch (error) {
      throw new SelfStudySaveError('unavailable', `Bài học và Khóa học đã nhập nhưng lịch sử học chưa nhập hết (${error.message}) Nhập lại cùng tệp để hoàn tất.`);
    }
  }
  return result;
}

async function importLessons(records) {
  if (!records.length) return { imported: 0, same: 0, conflicts: [] };
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const result = { imported: 0, same: 0, conflicts: [] };
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const record of records) {
      const read = store.get(record.lesson.lesson_id);
      read.onsuccess = () => {
        const stored = read.result;
        if (!stored) {
          store.put(toStored(record));
          result.imported += 1;
        } else if (sameContent(fromStored(stored), record)) {
          result.same += 1;
        } else {
          result.conflicts.push({ lesson_id: record.lesson.lesson_id, title: record.lesson.title });
        }
      };
    }
    settle(tx, () => { db.close(); resolve(result); }, cause => {
      db.close();
      reject(isStorageFull(cause)
        ? new SelfStudySaveError('quota', `Bộ nhớ trình duyệt đã đầy nên chưa có Bài học nào được nhập. Hãy ${FREE_DISK} rồi nhập lại cùng tệp.`)
        : new SelfStudySaveError('unavailable', 'Không ghi được bản sao lưu vào trình duyệt. Chưa có Bài học nào được nhập.'));
    });
  });
}

async function importCourses(courses) {
  if (!courses.length) return { imported: 0, same: 0, conflicts: [] };
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const result = { imported: 0, same: 0, conflicts: [] };
    const tx = db.transaction(COURSES, 'readwrite');
    const store = tx.objectStore(COURSES);
    for (const course of courses) {
      const read = store.get(course.course_id);
      read.onsuccess = () => {
        if (!read.result) { store.put(course); result.imported += 1; }
        else if (sameContent(normalizeCourse(read.result), course)) result.same += 1;
        else result.conflicts.push({ course_id: course.course_id, title: course.title });
      };
    }
    settle(tx, () => { db.close(); resolve(result); }, cause => { db.close(); reject(cause || new Error('Không ghi được Khóa học.')); });
  });
}

/**
 * A backup of these lessons: the lessons, the learning history of every version, the Khóa học whose lessons are all in the
 * file (`withCourses: false` for a single-lesson file) and the sources they cite that this browser keeps (#84).
 * `missingSources` lists cited sources the file does not carry wholly, so the caller can say so.
 */
export async function buildBackup(lessonIds, { withCourses = true } = {}) {
  const records = [];
  for (const id of lessonIds) records.push(await loadSelfStudyLesson(id));
  const histories = [];
  for (const record of records) {
    for (const version of record.versions) {
      const history = await loadHistory(record.lesson.lesson_id, version.version_id);
      if (history.events.length || history.attempts.length || history.position) histories.push(history);
    }
  }
  const inFile = new Set(lessonIds);
  const courses = withCourses
    ? (await readAll(COURSES)).map(normalizeCourse).filter(course => course.lesson_ids.length && course.lesson_ids.every(id => inFile.has(id)))
    : [];
  const { missing, ...pack } = await buildSourcePack(records);
  return { text: JSON.stringify(buildBackupBundle(records, courses, histories, pack), null, 2), missingSources: missing };
}

export const buildBackupText = async (lessonIds, options) => (await buildBackup(lessonIds, options)).text;

// ---- Khóa học (#81) -----------------------------------------------------------------------------------------------

/**
 * Compare-and-write on `revision`, like a Bài học. A Course may only refer to Bài học that exist on this browser
 * (a broken link is refused), and saving it never writes a lesson or its learning history.
 */
export async function saveCourse(course) {
  let clean;
  try { clean = normalizeCourse(course); } catch (error) {
    if (error instanceof SelfStudyDataError) throw new SelfStudySaveError('invalid', error.message);
    throw error;
  }
  let known;
  try { known = new Set((await readAll()).map(row => row.lesson_id)); } catch (error) { throw courseNotSaved(error); }
  if (clean.lesson_ids.some(id => !known.has(id))) {
    throw new SelfStudySaveError('invalid', 'Khóa học trỏ tới Bài học không có trên máy này nên chưa được lưu. Mở hoặc nhập lại Bài học đó trước.');
  }
  const expected = clean.revision;
  const next = { ...clean, revision: expected + 1 };
  let db;
  try { db = await openDatabase(); } catch (error) { throw courseNotSaved(error); }
  return new Promise((resolve, reject) => {
    let failure;
    const tx = db.transaction(COURSES, 'readwrite');
    const store = tx.objectStore(COURSES);
    const read = store.get(next.course_id);
    read.onsuccess = () => {
      if ((read.result?.revision ?? 0) !== expected) {
        failure = new SelfStudySaveError('conflict', 'Khóa học đã được sửa ở tab khác nên thay đổi vừa rồi chưa được lưu. Hãy làm lại thay đổi đó trên bản mới nhất.');
        tx.abort();
        return;
      }
      try { store.put(next); } catch (error) { failure = error; tx.abort(); }
    };
    settle(tx, () => { db.close(); resolve(next); }, cause => {
      db.close();
      reject(failure instanceof SelfStudySaveError ? failure : courseNotSaved(failure || cause));
    });
  });
}

export async function loadCourse(courseId) {
  const stored = await readOne(courseId, COURSES);
  if (!stored) throw new SelfStudyDataError('Không tìm thấy Khóa học trên máy này.');
  return normalizeCourse(stored);
}

/** Summaries; one damaged Course is listed as damaged instead of hiding the others. */
export async function listCourses() {
  const rows = await readAll(COURSES);
  return rows.map(row => ({
    course_id: row?.course_id, title: typeof row?.title === 'string' ? row.title : '', revision: Number.isInteger(row?.revision) ? row.revision : 0,
    lessons: Array.isArray(row?.lesson_ids) ? row.lesson_ids.length : 0,
  })).sort((a, b) => a.title.localeCompare(b.title, 'vi') || String(a.course_id).localeCompare(String(b.course_id)));
}
