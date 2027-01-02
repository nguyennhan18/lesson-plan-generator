// M2: a full browser storage, a full disk and a second tab never lose what the teacher made, and the screen says what really happened.
// Chrome reports a full DISK differently from a reached limit, so this file adds that behaviour to the fake database (measured on Chrome 159
// with the profile on a full disk image, 2027-01-02). The same situations run in a real browser in e2e/bo-nho-day.spec.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorkbenchActions, emptyWorkbench } from '../src/features/workbench/workbenchActions.js';
import { loadLesson, normalizeLesson, updateSlideElement } from '../src/shared/storage/lessonProject.js';
import { saveProject } from '../src/shared/storage/projectStore.js';
import { addLessonToCourse, newCourse } from '../src/shared/storage/courseModel.js';
import { activeVersion, addOutlineItem, confirmOutline, newSelfStudyLesson, updateLessonInfo } from '../src/shared/storage/selfStudy.js';
import { emptyHistory, loadHistory, moveTo, saveHistory } from '../src/shared/storage/selfStudyHistory.js';
import { rememberSource } from '../src/shared/storage/selfStudySources.js';
import {
  buildBackupText, importSelfStudyBackup, listSelfStudyLessons, loadSelfStudyLesson, saveCourse, saveSelfStudyLesson, separateCopy,
} from '../src/shared/storage/selfStudyStore.js';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import { syntheticSource } from './helpers/selfStudyProfile.js';

const quotaExceeded = () => new DOMException('Quota exceeded', 'QuotaExceededError');
const NO_SPACE = 'Connection is closing because of: IO error: .../http_127.0.0.1_8000.indexeddb.leveldb/000003.log: FILE_ERROR_NO_SPACE (ChromeMethodBFE: 3::WritableFileAppend::8)';

/**
 * The fake database on a full disk. `disk.full` makes every write fail the way Chrome does it: the request fails first, with an AbortError that
 * says nothing and no error on the transaction yet, and only the abort after it carries the cause. `disk.closed` refuses to open a database.
 */
function installDisk() {
  const database = installFakeIndexedDB();
  const disk = { ...database, full: false, closed: false };
  const { open } = indexedDB;
  const onDisk = tx => ({
    ...tx.objectStore(),
    put() {
      const request = { error: new DOMException('', 'AbortError') };
      setImmediate(() => {
        request.onerror?.({ target: request });
        tx.onerror?.({ target: request });
        tx.error = new DOMException(NO_SPACE, 'UnknownError');
        tx.abort();
      });
      return request;
    },
  });
  indexedDB.open = (...args) => {
    if (disk.closed) {
      const request = { error: new DOMException('Encountered full disk while opening backing store for indexedDB.open.', 'QuotaExceededError') };
      setImmediate(() => request.onerror?.({ target: request }));
      return request;
    }
    const opening = open(...args);
    let result;
    Object.defineProperty(opening, 'result', {
      get: () => result,
      set(db) {
        result = { ...db, transaction(name, mode) {
          const tx = db.transaction(name, mode);
          if (!disk.full || mode !== 'readwrite') return tx;
          const objectStore = onDisk(tx);
          tx.objectStore = () => objectStore;
          return tx;
        } };
      },
    });
    return opening;
  };
  return disk;
}

function workbench() {
  let session = emptyWorkbench();
  const downloads = [];
  const actions = createWorkbenchActions({
    getSession: () => session,
    setSession: update => { session = typeof update === 'function' ? update(session) : update; },
    download: (name, text) => downloads.push({ name, text }),
  });
  return { actions, downloads, get session() { return session; } };
}

let count = 0; // projectStore remembers the versions this tab has seen, so every Bài giảng here has its own ID
const deckLesson = (overrides = {}) => normalizeLesson({
  schema_version: 3, project_id: `m2-${++count}`, title: 'Khảo sát hàm số bậc ba', level: 'Trung bình',
  outline: { items: [{ item_id: 'm1', activity: 'Khởi động', kind: 'Mở đầu', title: 'Mở đầu', points: [], slide_count: 1, minutes: 2 }] },
  deck: { slides: [{ slide_id: 's1', item_id: 'm1', layout: 'Mở đầu', elements: [{ element_id: 'e1', type: 'title', x: 120, y: 280, w: 1360, h: 220, text: 'Tiêu đề gốc' }] }] },
  ...overrides,
});
const oldProject = id => ({
  schema_version: 2, project_id: id, title: 'Bài cũ bản 2',
  deck: { presentation_title: 'Bài cũ bản 2', slides: [{ slide_id: 'v1', type: 'TITLE_SLIDE', title: 'Mở đầu bản 2', bullet_points: ['Giới thiệu'] }] },
});
const titleOf = lesson => lesson.deck.slides[0].elements[0].text;
const edit = (desk, text) => desk.actions.changeElement(desk.session.lesson.deck.slides[0].slide_id, desk.session.lesson.deck.slides[0].elements[0].element_id, { text });

/** A change made by another tab: projectStore keeps what it has seen per page, so the record is written straight into the database. */
async function otherTabWrites(lesson) {
  await new Promise((resolve, reject) => {
    const opening = indexedDB.open('lessonai-projects', 1);
    opening.onsuccess = () => {
      const tx = opening.result.transaction('projects', 'readwrite');
      const store = tx.objectStore('projects');
      const read = store.get(lesson.project_id);
      read.onsuccess = () => store.put({ ...lesson, _storage_revision: read.result._storage_revision + 1 });
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    };
  });
}

// ---- Bàn làm việc ----

test('ổ đĩa đầy thật: báo hết dung lượng bằng lời, không hiện chữ kỹ thuật của Chrome, và lưu lại được khi có chỗ', async () => {
  const disk = installDisk();
  const desk = workbench(), lesson = deckLesson();
  await desk.actions.importFile(JSON.stringify(lesson));
  disk.full = true;
  await edit(desk, 'Sửa lúc ổ đầy');
  assert.equal(desk.session.saveState, 'unsaved');
  assert.match(desk.session.notice.message, /^Chưa lưu: bộ nhớ trình duyệt đã hết dung lượng\. Bản soạn vẫn đang mở/);
  assert.match(desk.session.notice.message, /Đừng xóa dữ liệu duyệt web/);
  assert.doesNotMatch(desk.session.notice.message, /IO error|FILE_ERROR|Chrome/);
  disk.full = false;
  await desk.actions.retrySave();
  assert.equal(titleOf(await loadLesson(lesson.project_id)), 'Sửa lúc ổ đầy');
});

test('ổ đầy tới mức không mở được kho: nói các Bài giảng đã lưu vẫn còn', async () => {
  const disk = installDisk();
  const desk = workbench();
  disk.closed = true;
  await desk.actions.refreshLessons();
  assert.match(desk.session.notice.message, /^Không đọc được danh sách Bài giảng: bộ nhớ trình duyệt đã hết dung lượng\. Các Bài giảng đã lưu vẫn còn/);
  assert.deepEqual([desk.session.lessons, desk.session.listFailed], [null, true], 'cột trái biết là đọc hỏng, không phải đang đọc');
  disk.closed = false;
  await desk.actions.refreshLessons();
  assert.deepEqual([desk.session.lessons, desk.session.listFailed], [[], false]);
});

test('chuyển dự án bản 2 khi bộ nhớ đầy: báo chưa lưu chứ không báo đã chuyển; lưu được rồi mới báo', async () => {
  const database = installFakeIndexedDB();
  const stored = `ban-2-${++count}`;
  await saveProject(oldProject(stored));
  for (const convert of [desk => desk.actions.importFile(JSON.stringify(oldProject(`ban-2-${++count}`))), desk => desk.actions.openLesson(stored)]) {
    const desk = workbench();
    database.failNextCommit(quotaExceeded());
    await convert(desk);
    assert.equal(desk.session.saveState, 'unsaved');
    assert.match(desk.session.notice.message, /^Chưa lưu: /);
    await desk.actions.retrySave();
    assert.equal(desk.session.saveState, 'saved');
    assert.match(desk.session.notice.message, /^Đã chuyển dự án bản 2 sang Bài giảng bản 3/);
  }
});

test('bấm lại dự án bản 2 đã chuyển: mở Bài giảng bản 3 đang soạn, không chuyển đè lên phần đã sửa', async () => {
  installFakeIndexedDB();
  const id = `ban-2-${++count}`;
  await saveProject(oldProject(id));
  const desk = workbench();
  await desk.actions.openLesson(id);
  await edit(desk, 'Giáo viên đã sửa');
  await desk.actions.closeLesson();
  await desk.actions.openLesson(id);
  assert.equal(titleOf(desk.session.lesson), 'Giáo viên đã sửa');
  assert.match(desk.session.notice.message, /đã được chuyển từ trước/);
  assert.equal(titleOf(await loadLesson(`${id}-v3`)), 'Giáo viên đã sửa');
});

test('không lưu được thì vẫn rời đi được, nhưng chỉ khi giáo viên chọn bỏ bản đang mở', async () => {
  const database = installFakeIndexedDB();
  const desk = workbench(), other = deckLesson({ title: 'Bài khác' }), lesson = deckLesson();
  await desk.actions.importFile(JSON.stringify(other));
  database.failNextCommit(quotaExceeded());
  await desk.actions.importFile(JSON.stringify(lesson));
  desk.actions.exportLesson();
  await desk.actions.openLesson(other.project_id);
  assert.equal(desk.session.lesson.project_id, lesson.project_id, 'tải bản dự phòng chưa phải là bỏ bài');
  assert.equal(desk.session.notice.kind, 'unsaved-hold');
  await desk.actions.dropDraft();
  assert.equal(desk.session.lesson.title, 'Bài khác', 'đi tiếp tới đúng bài vừa chọn');
  assert.equal(desk.session.saveState, 'saved');
  await desk.actions.importFile(desk.downloads[0].text);
  assert.equal((await loadLesson(lesson.project_id)).title, lesson.title, 'bản dự phòng nhập lại được');
});

test('Bài giảng bị tab khác sửa: báo đúng việc đó và cho chọn bản cần giữ, không kẹt', async () => {
  const disk = installDisk();
  const desk = workbench(), lesson = deckLesson();
  await desk.actions.importFile(JSON.stringify(lesson));
  const fromOtherTab = text => otherTabWrites(updateSlideElement(lesson, 's1', 'e1', { text }));

  await fromOtherTab('Tab kia, lần một');
  await edit(desk, 'Tab này');
  assert.equal(desk.session.notice.kind, 'save-conflict');
  assert.match(desk.session.notice.message, /đã được sửa ở tab khác/);
  await desk.actions.closeLesson();
  assert.equal(titleOf(desk.session.lesson), 'Tab này', 'chưa chọn thì bài vẫn mở');
  assert.equal(desk.session.notice.kind, 'save-conflict', 'nút chọn bản vẫn còn khi bị giữ lại');
  disk.full = true;
  await desk.actions.overwriteStored();
  assert.deepEqual([desk.session.saveState, desk.session.notice.kind, titleOf(desk.session.lesson)], ['unsaved', 'save-failed', 'Tab này'], 'ghi đè lúc đầy: chưa lưu, chưa mất');
  disk.full = false;
  await desk.actions.retrySave();
  assert.equal(desk.session.saveState, 'saved');
  assert.equal(titleOf(await loadLesson(lesson.project_id)), 'Tab này');

  await fromOtherTab('Tab kia, lần hai');
  await edit(desk, 'Tab này sửa tiếp');
  disk.closed = true;
  await desk.actions.takeStored();
  assert.deepEqual([desk.session.saveState, desk.session.notice.kind, titleOf(desk.session.lesson)], ['unsaved', 'save-conflict', 'Tab này sửa tiếp'], 'chưa đọc được bản kia thì bản này ở lại');
  disk.closed = false;
  await desk.actions.takeStored();
  assert.equal(titleOf(desk.session.lesson), 'Tab kia, lần hai');
  assert.equal(desk.session.saveState, 'saved');
  await edit(desk, 'Soạn tiếp bình thường');
  assert.equal(titleOf(await loadLesson(lesson.project_id)), 'Soạn tiếp bình thường');
});

test('bấm phiếu liền tay: mọi phiếu đều được lưu, một tab không bị báo là hai', async () => {
  const database = installFakeIndexedDB();
  const desk = workbench(), lesson = deckLesson(), notices = [], votes = [];
  const aMoment = () => new Promise(setImmediate); // long enough for a save to start, too short for it to finish
  await desk.actions.importFile(JSON.stringify(lesson));
  for (const A of [1, 2, 3, 4, 5]) {
    votes.push(desk.actions.updatePoll('s1', { A }).then(() => notices.push(desk.session.notice)));
    if (A > 2) await aMoment(); // the first ones at once, the others while a save is running
  }
  await Promise.all(votes);
  assert.deepEqual(notices.filter(Boolean), []);
  assert.equal(desk.session.saveState, 'saved');
  assert.equal((await loadLesson(lesson.project_id)).polls.s1.A, 5);

  database.failNextCommit(quotaExceeded()); // the save of the sixth vote; the one behind it stores both
  const sixth = desk.actions.updatePoll('s1', { A: 6 });
  await aMoment();
  await Promise.all([sixth, desk.actions.updatePoll('s1', { A: 7 })]);
  assert.deepEqual([desk.session.saveState, desk.session.notice], ['saved', null]);
  assert.equal((await loadLesson(lesson.project_id)).polls.s1.A, 7);
});

// ---- Bài học tự học ----

const named = title => updateLessonInfo(newSelfStudyLesson(), { title });
const full = error => error.reason === 'quota' && /đầy/.test(error.message) && !/IO error|backing store/.test(error.message);

test('ổ đĩa đầy thật: Bài học, Khóa học, lịch sử học và nguồn đều báo đúng là đầy', async () => {
  const disk = installDisk();
  const saved = await saveSelfStudyLesson(named('Đạo hàm'));
  const course = newCourse({ title: 'Khóa' });
  const { source, assets } = syntheticSource();
  const writes = {
    'Bài học': () => saveSelfStudyLesson(updateLessonInfo(saved, { title: 'Đạo hàm của hàm hợp' })),
    'Khóa học': () => saveCourse(addLessonToCourse(course, saved.lesson.lesson_id)),
    'lịch sử học': () => saveHistory(emptyHistory(saved.lesson.lesson_id, saved.lesson.active_version_id)),
    'nguồn': () => rememberSource({ source, assets }),
  };
  for (const way of ['full', 'closed']) {
    disk[way] = true;
    for (const [what, write] of Object.entries(writes)) await assert.rejects(write(), full, `${what} (${way})`);
    disk[way] = false;
  }
  for (const [what, write] of Object.entries(writes)) await assert.doesNotReject(write(), what);
});

test('ổ đầy tới mức không mở được kho: đọc danh sách và lịch sử học báo bằng lời, những gì đã lưu vẫn còn', async () => {
  const disk = installDisk();
  await saveSelfStudyLesson(named('Còn nguyên'));
  disk.closed = true;
  await assert.rejects(listSelfStudyLessons(), error => full(error) && /vẫn còn/.test(error.message));
  await assert.rejects(loadHistory('bai', 'ban'), full);
  disk.closed = false;
  assert.deepEqual((await listSelfStudyLessons()).map(entry => entry.title), ['Còn nguyên']);
});

test('nhập sao lưu khi đầy: nói rõ là đầy, ở bước Bài học và cả ở bước Khóa học', async () => {
  const database = installFakeIndexedDB();
  const saved = await saveSelfStudyLesson(named('Giới hạn'));
  await saveCourse(addLessonToCourse(newCourse({ title: 'Khóa' }), saved.lesson.lesson_id));
  const text = await buildBackupText([saved.lesson.lesson_id]);

  database.reset();
  database.failNextCommit(quotaExceeded());
  await assert.rejects(importSelfStudyBackup(text), error => full(error) && /chưa có Bài học nào được nhập/.test(error.message));

  database.reset();
  const { open } = indexedDB;
  let writes = 0;
  indexedDB.open = (...args) => { // the lessons are stored, then the disk fills up before the Khóa học
    const opening = open(...args);
    let result;
    Object.defineProperty(opening, 'result', { get: () => result, set(db) {
      result = { ...db, transaction(name, mode) { if (mode === 'readwrite' && ++writes === 2) database.failNextCommit(quotaExceeded()); return db.transaction(name, mode); } };
    } });
    return opening;
  };
  await assert.rejects(importSelfStudyBackup(text), error => full(error) && /^Bài học đã nhập nhưng .*Khóa học/.test(error.message));
  indexedDB.open = open;
  assert.deepEqual([(await importSelfStudyBackup(text)).courses.imported], [1], 'nhập lại cùng tệp là đủ');
});

test('Bài học bị tab khác sửa: lưu thành Bài học riêng thì cả hai bản còn, và một tệp sao lưu chở được cả hai', async () => {
  const database = installFakeIndexedDB();
  const opened = await saveSelfStudyLesson(confirmOutline(addOutlineItem(named('Hàm số'), { title: 'Mục 1' })));
  await saveSelfStudyLesson(updateLessonInfo(opened, { title: 'Hàm số, tab kia' }));
  const mine = updateLessonInfo(opened, { title: 'Hàm số, tab này' });
  await assert.rejects(saveSelfStudyLesson(mine), error => error.reason === 'conflict');

  const copy = await saveSelfStudyLesson(separateCopy(mine));
  assert.deepEqual((await listSelfStudyLessons()).map(entry => entry.title), ['Hàm số, tab kia', 'Hàm số, tab này (bản riêng)']);
  assert.equal(mine.lesson.title, 'Hàm số, tab này', 'bản đang mở không bị đổi');
  assert.deepEqual(activeVersion(copy).items, activeVersion(opened).items);
  assert.equal(activeVersion(copy).outline_status, 'confirmed');

  const text = await buildBackupText((await listSelfStudyLessons()).map(entry => entry.lesson_id));
  database.reset();
  assert.equal((await importSelfStudyBackup(text)).imported, 2);
  assert.equal((await loadSelfStudyLesson(copy.lesson.lesson_id)).lesson.title, 'Hàm số, tab này (bản riêng)');
});

test('lịch sử học không đọc được lúc mở: phần học mới ghép vào, vị trí đã lưu không bị xóa', async () => {
  installFakeIndexedDB();
  const [lessonId, versionId] = ['bai', 'ban'];
  await saveHistory(moveTo(emptyHistory(lessonId, versionId), 'canh-3', 2));
  await saveHistory(emptyHistory(lessonId, versionId)); // the Learn screen starts from an empty history when the stored one cannot be read
  assert.deepEqual((await loadHistory(lessonId, versionId)).position, { scene_id: 'canh-3', step_index: 2 });
});
