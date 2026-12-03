/**
 * IndexedDB store for Bài học tự học (T04 #66). Its own database, so the old `lessonai-projects` store
 * (schema_version 2/3) is never opened, upgraded or written by this module.
 * A write never reports success unless the transaction committed (zero-fallback, ADR 0001).
 */
import {
  assertFingerprints, normalizeSelfStudyLesson, parseSelfStudyBackup, sameContent, sealFingerprints, SelfStudyDataError,
} from './selfStudy.js';

const DB_NAME = 'lessonai-self-study';
const STORE = 'lessons';

/** reason: 'quota' | 'conflict' | 'invalid' | 'unavailable'. The caller keeps its in-memory record. */
export class SelfStudySaveError extends Error {
  constructor(reason, message) {
    super(message);
    this.name = 'SelfStudySaveError';
    this.reason = reason;
  }
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'lesson_id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Không mở được kho lưu trữ của trình duyệt.'));
  });
}

const isQuota = error => error?.name === 'QuotaExceededError' || /quota/i.test(error?.message ?? '');

const toStored = record => ({ lesson_id: record.lesson.lesson_id, lesson: record.lesson, versions: record.versions });
const fromStored = ({ lesson, versions }) => ({ lesson, versions });

/**
 * Compare-and-write on `lesson.revision`: the stored revision must equal the record's, then the stored
 * one becomes revision + 1. Returns the saved record (fingerprints written, revision advanced).
 */
export async function saveSelfStudyLesson(record) {
  let sealed;
  try {
    sealed = normalizeSelfStudyLesson(await sealFingerprints(record));
  } catch (error) {
    if (error instanceof SelfStudyDataError) throw new SelfStudySaveError('invalid', error.message);
    throw error;
  }
  const expected = sealed.lesson.revision;
  const next = { lesson: { ...sealed.lesson, revision: expected + 1 }, versions: sealed.versions };
  let db;
  try {
    db = await openDatabase();
  } catch {
    throw new SelfStudySaveError('unavailable', 'Không mở được kho lưu trữ của trình duyệt. Dàn ý chưa được lưu; hãy tải bản sao lưu.');
  }
  return new Promise((resolve, reject) => {
    let failure;
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const read = store.get(next.lesson.lesson_id);
    read.onsuccess = () => {
      const stored = read.result;
      if ((stored?.lesson?.revision ?? 0) !== expected) {
        failure = new SelfStudySaveError('conflict', 'Bài học đã được sửa ở tab khác. Dàn ý của bạn chưa được lưu; hãy tải bản sao lưu rồi mở lại Bài học.');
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
    tx.oncomplete = () => { db.close(); resolve(next); };
    tx.onabort = tx.onerror = () => {
      db.close();
      const cause = failure || tx.error;
      if (cause instanceof SelfStudySaveError) reject(cause);
      else if (isQuota(cause)) reject(new SelfStudySaveError('quota', 'Bộ nhớ trình duyệt đã đầy nên chưa lưu được. Dàn ý vẫn còn trên màn hình; hãy tải bản sao lưu rồi giải phóng dung lượng.'));
      else reject(new SelfStudySaveError('unavailable', 'Không lưu được Dàn ý. Dàn ý vẫn còn trên màn hình; hãy tải bản sao lưu.'));
    };
  });
}

async function readAll() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).getAll();
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('Không đọc được các Bài học đã lưu.')); };
  });
}

async function readOne(lessonId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(lessonId);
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
 * Writes a parsed backup in one transaction. A Bài học already on this browser is never replaced:
 * identical content counts as `same`, different content is reported in `conflicts` and kept as it is.
 */
export async function importSelfStudyBackup(text) {
  const records = parseSelfStudyBackup(text);
  for (const record of records) await assertFingerprints(record);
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
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(new SelfStudySaveError('unavailable', 'Không ghi được bản sao lưu vào trình duyệt. Chưa có Bài học nào được nhập.')); };
  });
}
