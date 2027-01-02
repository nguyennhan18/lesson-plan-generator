/**
 * The one IndexedDB database of the self-study content (`lessonai-self-study`) and the error a write reports.
 * Stores: `lessons`, `courses` (#81, database version 2) and `source_assets` (#84, version 3). Every upgrade only adds a
 * store, so rows already there are never touched. The history lives in its own database (`selfStudyHistory.js`).
 */
import { isStorageFull } from './storageFull.js';

export const DB_NAME = 'lessonai-self-study';
export const LESSONS = 'lessons';
export const COURSES = 'courses';
export const SOURCE_ASSETS = 'source_assets'; // one row per source: the Source record and the bytes of the assets kept for it (#84)

/** reason: 'quota' | 'conflict' | 'invalid' | 'unavailable'. The caller keeps its in-memory record. */
export class SelfStudySaveError extends Error {
  constructor(reason, message) {
    super(message);
    this.name = 'SelfStudySaveError';
    this.reason = reason;
  }
}

export function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 3);
    request.onupgradeneeded = () => { // additive: an existing store and its rows stay as they are
      const db = request.result;
      if (!db.objectStoreNames.contains(LESSONS)) db.createObjectStore(LESSONS, { keyPath: 'lesson_id' });
      if (!db.objectStoreNames.contains(COURSES)) db.createObjectStore(COURSES, { keyPath: 'course_id' });
      if (!db.objectStoreNames.contains(SOURCE_ASSETS)) db.createObjectStore(SOURCE_ASSETS, { keyPath: 'source_id' });
    };
    request.onsuccess = () => resolve(request.result);
    // A full disk also stops Chrome from opening the database; what was stored before is still in it.
    request.onerror = () => reject(isStorageFull(request.error)
      ? new SelfStudySaveError('quota', 'ổ đĩa của máy đã đầy nên trình duyệt chưa mở được kho lưu trữ. Những gì đã lưu vẫn còn; hãy giải phóng dung lượng ổ đĩa rồi tải lại trang.')
      : request.error || new Error('Không mở được kho lưu trữ của trình duyệt.'));
  });
}
