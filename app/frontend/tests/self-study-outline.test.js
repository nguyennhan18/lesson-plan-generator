import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activeVersion,
  buildSelfStudyBackup,
  parseSelfStudyBackup,
  addOutlineItem,
  confirmOutline,
  moveOutlineItem,
  newSelfStudyLesson,
  removeOutlineItem,
  reopenOutline,
  updateLessonInfo,
  updateOutlineItem,
  withLateEdits,
} from '../src/shared/storage/selfStudy.js';
import { importSelfStudyBackup, listSelfStudyLessons, loadSelfStudyLesson, saveSelfStudyLesson } from '../src/shared/storage/selfStudyStore.js';
import { convertLegacyProjectToV3, listLessons, loadLesson, readLessonFile, saveLesson } from '../src/shared/storage/lessonProject.js';
import { listProjects, loadProject, saveProject } from '../src/shared/storage/projectStore.js';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';

const fakeDb = installFakeIndexedDB();

const titles = record => activeVersion(record).items.map(item => item.title);

// A Bài học with three Mục, written the way the editor calls the public operations.
function draftWithThreeItems() {
  let record = newSelfStudyLesson();
  record = updateLessonInfo(record, { title: 'Đạo hàm của hàm hợp', goals: ['Tính được đạo hàm hàm hợp'] });
  record = addOutlineItem(record, { title: 'Khái niệm hàm hợp', points: ['Ví dụ $f(g(x))$'] });
  record = addOutlineItem(record, { title: 'Quy tắc dây chuyền' });
  record = addOutlineItem(record, { title: 'Luyện tập' });
  return record;
}

test('Dàn ý đã xác nhận được lưu rồi mở lại đúng thứ tự, ID và trạng thái', async () => {
  let record = draftWithThreeItems();
  record = moveOutlineItem(record, activeVersion(record).items[2].item_id, 0);
  const idsBefore = activeVersion(record).items.map(item => item.item_id);
  record = confirmOutline(record);

  const saved = await saveSelfStudyLesson(record);
  const reopened = await loadSelfStudyLesson(saved.lesson.lesson_id);

  assert.deepEqual(titles(reopened), ['Luyện tập', 'Khái niệm hàm hợp', 'Quy tắc dây chuyền']);
  assert.deepEqual(activeVersion(reopened).items.map(item => item.item_id), idsBefore);
  assert.equal(activeVersion(reopened).outline_status, 'confirmed');
  assert.equal(reopened.lesson.title, 'Đạo hàm của hàm hợp');
  assert.deepEqual(reopened.lesson.goals, ['Tính được đạo hàm hàm hợp']);
  assert.equal(reopened.lesson.revision, 1);
});

const backupOf = async records => JSON.stringify(buildSelfStudyBackup(await Promise.all(records.map(saveSelfStudyLesson))));

test('bản sao lưu nhập vào trình duyệt khác giữ đúng Bài học, Dàn ý và ID', async () => {
  const original = await saveSelfStudyLesson(confirmOutline(draftWithThreeItems()));
  const text = JSON.stringify(buildSelfStudyBackup([original]));
  const bundle = JSON.parse(text);
  assert.equal(bundle.format, 'lessonai-self-study');
  assert.equal(bundle.schema_version, 1);
  assert.equal(bundle.lessons.length, 1);
  assert.equal(bundle.lesson_versions.length, 1);

  installFakeIndexedDB(); // another browser profile: empty storage
  const result = await importSelfStudyBackup(text);
  assert.deepEqual(result, { imported: 1, same: 0, conflicts: [] });
  const restored = await loadSelfStudyLesson(original.lesson.lesson_id);
  assert.deepEqual(restored, original);
});

test('bản sao lưu sai định dạng, phiên bản lạ hoặc liên kết hỏng bị từ chối trước khi ghi', async () => {
  const good = JSON.parse(await backupOf([confirmOutline(draftWithThreeItems())]));
  const reject = (mutate, pattern) => {
    const bundle = structuredClone(good);
    mutate(bundle);
    assert.throws(() => parseSelfStudyBackup(JSON.stringify(bundle)), pattern);
  };
  assert.throws(() => parseSelfStudyBackup('không phải json'), /JSON/);
  reject(bundle => { bundle.format = 'lessonai-khac'; }, /định dạng/);
  reject(bundle => { bundle.schema_version = 2; }, /[Pp]hiên bản/);
  reject(bundle => { bundle.lesson_versions[0].lesson_id = 'khong-ton-tai'; }, /không tồn tại|liên kết/);
  reject(bundle => { bundle.lessons.push(structuredClone(bundle.lessons[0])); }, /trùng/);
  reject(bundle => { bundle.lesson_versions.push(structuredClone(bundle.lesson_versions[0])); }, /trùng/);

  installFakeIndexedDB();
  await assert.rejects(importSelfStudyBackup('{"format":"lessonai-khac"}'), /định dạng/);
  assert.deepEqual(await listSelfStudyLessons(), []);
});

test('nhập cùng ID nhưng khác nội dung thì giữ bản trên máy và báo xung đột', async () => {
  const onDisk = await saveSelfStudyLesson(updateLessonInfo(draftWithThreeItems(), { title: 'Bản trên máy' }));
  const other = structuredClone(onDisk);
  other.lesson.title = 'Bản trong tệp';
  const text = JSON.stringify(buildSelfStudyBackup([other]));

  const result = await importSelfStudyBackup(text);
  assert.equal(result.imported, 0);
  assert.deepEqual(result.conflicts.map(entry => entry.lesson_id), [onDisk.lesson.lesson_id]);
  assert.equal((await loadSelfStudyLesson(onDisk.lesson.lesson_id)).lesson.title, 'Bản trên máy');

  const again = await importSelfStudyBackup(JSON.stringify(buildSelfStudyBackup([onDisk])));
  assert.deepEqual(again, { imported: 0, same: 1, conflicts: [] });
});

test('Dàn ý đã xác nhận chỉ sửa tiếp qua bản nháp mới, bản đã xác nhận giữ nguyên', async () => {
  let record = confirmOutline(draftWithThreeItems());
  assert.throws(() => addOutlineItem(record, { title: 'Mục thêm' }), /Dàn ý đã xác nhận/);
  const confirmedVersion = activeVersion(record).version_id;

  record = reopenOutline(record);
  record = addOutlineItem(record, { title: 'Mục thêm' });
  const saved = await saveSelfStudyLesson(record);
  const reopened = await loadSelfStudyLesson(saved.lesson.lesson_id);

  assert.equal(reopened.versions.length, 2);
  assert.equal(activeVersion(reopened).outline_status, 'draft');
  assert.equal(activeVersion(reopened).items.length, 4);
  const kept = reopened.versions.find(version => version.version_id === confirmedVersion);
  assert.equal(kept.outline_status, 'confirmed');
  assert.equal(kept.items.length, 3);
});

test('thông tin tùy chọn để trống vẫn lưu được, không ép 45 phút, bốn Hoạt động hay số slide', async () => {
  let record = addOutlineItem(newSelfStudyLesson(), { title: 'Một Mục duy nhất' });
  record = updateLessonInfo(record, { title: 'Bài ngắn', duration_minutes: '', language: '' });
  const saved = await saveSelfStudyLesson(confirmOutline(record));
  const reopened = await loadSelfStudyLesson(saved.lesson.lesson_id);
  assert.equal('duration_minutes' in reopened.lesson, false);
  assert.equal('language' in reopened.lesson, false);
  assert.deepEqual(reopened.lesson.goals, []);
  assert.deepEqual(reopened.lesson.prerequisite_notes, []);
  assert.deepEqual(Object.keys(activeVersion(reopened).items[0]).sort(), ['input_fingerprint', 'item_id', 'points', 'source_refs', 'title']);

  const timed = updateLessonInfo(record, { duration_minutes: 20, language: 'vi', prerequisite_notes: ['Biết đạo hàm cơ bản'] });
  assert.equal(timed.lesson.duration_minutes, 20);
  assert.throws(() => updateLessonInfo(record, { duration_minutes: -5 }), /số phút nguyên dương/);
});

test('không xác nhận được Dàn ý rỗng hoặc có Mục chưa đặt tên', () => {
  assert.throws(() => confirmOutline(newSelfStudyLesson()), /ít nhất một Mục/);
  assert.throws(() => confirmOutline(addOutlineItem(draftWithThreeItems(), { title: '  ' })), /Mục 4 chưa có tiêu đề/);
});

test('dữ liệu có ID trùng hoặc liên kết hỏng bị từ chối khi lưu và không được ghi', async () => {
  const base = draftWithThreeItems();
  const duplicated = structuredClone(base);
  const items = activeVersion(duplicated).items;
  items[1].item_id = items[0].item_id;
  await assert.rejects(saveSelfStudyLesson(duplicated), error => error.reason === 'invalid' && /item_id .* bị trùng/.test(error.message));

  const brokenScene = structuredClone(base);
  activeVersion(brokenScene).scenes.push({ scene_id: 's1', item_id: 'khong-co-muc-nay' });
  await assert.rejects(saveSelfStudyLesson(brokenScene), error => error.reason === 'invalid' && /Mục không tồn tại/.test(error.message));

  const brokenActive = structuredClone(base);
  brokenActive.lesson.active_version_id = 'khong-co-phien-ban';
  await assert.rejects(saveSelfStudyLesson(brokenActive), error => error.reason === 'invalid' && /active_version_id/.test(error.message));

  const ids = (await listSelfStudyLessons()).map(entry => entry.lesson_id);
  assert.equal(ids.includes(base.lesson.lesson_id), false);
});

test('Dàn ý đã xác nhận bị sửa ngoài ứng dụng thì mở lại báo lỗi, không đọc như thật', async () => {
  const saved = await saveSelfStudyLesson(confirmOutline(draftWithThreeItems()));
  const tampered = structuredClone(saved);
  activeVersion(tampered).items[0].title = 'Tiêu đề bị đổi';
  const bundle = buildSelfStudyBackup([tampered]);
  installFakeIndexedDB();
  await assert.rejects(importSelfStudyBackup(JSON.stringify(bundle)), /dấu vân tay/);
  assert.deepEqual(await listSelfStudyLessons(), []);
});

test('hết dung lượng khi lưu thì báo rõ, giữ bản đã lưu trước đó và Bản soạn trong bộ nhớ', async () => {
  const database = installFakeIndexedDB();
  const first = await saveSelfStudyLesson(draftWithThreeItems());
  const edited = updateOutlineItem(first, activeVersion(first).items[0].item_id, { title: 'Sửa khi bộ nhớ đầy' });
  database.failNextCommit(new DOMException('đầy', 'QuotaExceededError'));

  await assert.rejects(saveSelfStudyLesson(edited), error => error.reason === 'quota' && /đã đầy/.test(error.message) && /sao lưu/.test(error.message));
  assert.equal(activeVersion(edited).items[0].title, 'Sửa khi bộ nhớ đầy');
  const stored = await loadSelfStudyLesson(first.lesson.lesson_id);
  assert.equal(activeVersion(stored).items[0].title, 'Khái niệm hàm hợp');
  assert.equal(stored.lesson.revision, 1);

  const retried = await saveSelfStudyLesson(edited);
  assert.equal(retried.lesson.revision, 2);
});

test('hai tab cùng sửa một Bài học: tab lưu sau bị báo xung đột và không ghi đè', async () => {
  installFakeIndexedDB();
  const saved = await saveSelfStudyLesson(draftWithThreeItems());
  const tabA = await loadSelfStudyLesson(saved.lesson.lesson_id);
  const tabB = await loadSelfStudyLesson(saved.lesson.lesson_id);
  const itemId = activeVersion(tabA).items[0].item_id;

  await saveSelfStudyLesson(updateOutlineItem(tabA, itemId, { title: 'Tab A sửa' }));
  const late = updateOutlineItem(tabB, itemId, { title: 'Tab B sửa' });
  await assert.rejects(saveSelfStudyLesson(late), error => error.reason === 'conflict' && /tab khác/.test(error.message));

  assert.equal(activeVersion(late).items[0].title, 'Tab B sửa');
  const stored = await loadSelfStudyLesson(saved.lesson.lesson_id);
  assert.equal(activeVersion(stored).items[0].title, 'Tab A sửa');
});

test('sửa lúc đang lưu: thay đổi nằm trên bản vừa lưu, kể cả Mục vừa thêm, và lưu tiếp không bị báo xung đột', async () => {
  const stored = await saveSelfStudyLesson(draftWithThreeItems());
  const { record, refused } = withLateEdits(stored, [
    current => updateLessonInfo(current, { title: 'Tên gõ lúc đang lưu' }),
    current => addOutlineItem(current, { item_id: 'muc-moi' }), // the Mục keeps the ID it already has on screen, so the next edit finds it
    current => updateOutlineItem(current, 'muc-moi', { title: 'Mục thêm lúc đang lưu' }),
  ]);
  assert.equal(refused, '');
  await saveSelfStudyLesson(record);
  const reopened = await loadSelfStudyLesson(stored.lesson.lesson_id);
  assert.equal(reopened.lesson.title, 'Tên gõ lúc đang lưu');
  assert.deepEqual(titles(reopened), ['Khái niệm hàm hợp', 'Quy tắc dây chuyền', 'Luyện tập', 'Mục thêm lúc đang lưu']);
});

test('sửa lúc đang lưu vào một Mục mà kết quả vừa lưu đã thay: nói rõ thay đổi đó không giữ được, các thay đổi khác vẫn còn', () => {
  const { record, refused } = withLateEdits(draftWithThreeItems(), [
    current => updateOutlineItem(current, 'muc-da-bi-thay', { title: 'Không còn chỗ' }),
    current => updateLessonInfo(current, { title: 'Vẫn giữ' }),
  ]);
  assert.match(refused, /lúc đang lưu không giữ được: Không tìm thấy Mục cần sửa/);
  assert.equal(record.lesson.title, 'Vẫn giữ');
  assert.equal(titles(record).length, 3);
});

test('danh sách chỉ gồm Bài học tự học, mở lại theo tiêu đề và trạng thái Dàn ý', async () => {
  installFakeIndexedDB();
  await saveSelfStudyLesson(updateLessonInfo(draftWithThreeItems(), { title: 'Bài B' }));
  await saveSelfStudyLesson(confirmOutline(updateLessonInfo(draftWithThreeItems(), { title: 'Bài A' })));
  const list = await listSelfStudyLessons();
  assert.deepEqual(list.map(entry => [entry.title, entry.items, entry.outline_status]), [['Bài A', 3, 'confirmed'], ['Bài B', 3, 'draft']]);
});

test('đường cũ không đổi: Bài giảng bản 2 và 3 mở, xuất lại giống bản gốc dù có lưu Bài học tự học', async () => {
  installFakeIndexedDB();
  const v3 = readLessonFile(JSON.stringify({
    schema_version: 3, project_id: 'ban-3-cu', title: 'Bài giảng cũ', outline: { items: [
      { item_id: 'm1', activity: 'Khởi động', kind: 'Mở đầu', title: 'Mở đầu', points: ['Ý một'], slide_count: 1, minutes: 5 }] }, deck: null,
  }));
  const v2 = { schema_version: 2, project_id: 'ban-2-cu', title: 'Dự án bản 2', deck: null, plan: null, outline: null, config: {}, annotations: {}, analytics: null };
  await saveLesson(v3);
  await saveProject(v2);
  const before = JSON.stringify((await listProjects()).sort((a, b) => a.project_id.localeCompare(b.project_id)));

  await saveSelfStudyLesson(confirmOutline(draftWithThreeItems()));
  await loadSelfStudyLesson((await listSelfStudyLessons())[0].lesson_id);
  const opened = await loadLesson('ban-3-cu');
  const converted = convertLegacyProjectToV3(await loadProject('ban-2-cu'));

  const after = JSON.stringify((await listProjects()).sort((a, b) => a.project_id.localeCompare(b.project_id)));
  assert.equal(after, before, 'kho lessonai-projects không bị chạm tới');
  assert.deepEqual(readLessonFile(JSON.stringify(opened)), v3, 'xuất bản 3 rồi đọc lại giống bản gốc');
  assert.equal(converted.lesson.schema_version, 3);
  assert.deepEqual(await loadProject('ban-2-cu'), { ...v2, _storage_revision: 1 }, 'bản 2 gốc còn nguyên sau khi chuyển');
  const { lessons, legacyCount } = await listLessons();
  assert.deepEqual([lessons.length, legacyCount], [1, 1], 'Bài học tự học không lẫn vào danh sách Bài giảng cũ');
});
