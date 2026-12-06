// #84: the backup carries the source files and the pictures a lesson cites, so the original, the page and the cut region open
// again on a profile that never saw the server's old source folder. A bad pack writes nothing; a source that is not there is
// reported, never invented. The same profile as the Khóa học and history slices (helpers/selfStudyProfile.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import { bytesOf, citedLesson, profile, sha256, syntheticSource, versionOf } from './helpers/selfStudyProfile.js';
import { SelfStudyDataError } from '../src/shared/storage/selfStudy.js';
import { buildSourcePack, cacheSourceFromServer, loadSourceAsset, rememberSource } from '../src/shared/storage/selfStudySources.js';
import { buildBackup, buildBackupText, importSelfStudyBackup, listCourses, listSelfStudyLessons, loadCourse, SelfStudySaveError } from '../src/shared/storage/selfStudyStore.js';
import { loadHistory } from '../src/shared/storage/selfStudyHistory.js';

const fakeDb = installFakeIndexedDB();
const same = (found, bytes, media) => assert.deepEqual([found && [...found.bytes], found?.media_type], [[...bytes], media]);

async function stored(tag = 'a') {
  const fixture = syntheticSource(tag);
  await rememberSource({ source: fixture.source, assets: fixture.assets });
  const record = await citedLesson(fixture);
  return { ...fixture, record };
}
const asBundle = async ids => JSON.parse(await buildBackupText(ids));
async function packWith(change) {
  fakeDb.reset();
  const base = await stored();
  const bundle = JSON.parse(await buildBackupText([base.record.lesson.lesson_id]));
  change(bundle, base);
  fakeDb.reset();
  return JSON.stringify(bundle);
}
const refused = async (text, pattern) => {
  await assert.rejects(importSelfStudyBackup(text), error => error instanceof SelfStudyDataError && pattern.test(error.message), String(pattern));
  assert.equal((await listSelfStudyLessons()).length, 0, 'không có Bài học nào được ghi');
  assert.equal(await loadSourceAsset('source-a', 'origa'), null, 'không có nguồn nào được ghi');
};

test('kho nguồn cục bộ: lưu byte đúng loại nội dung, đọc lại đúng; không có thì trả null', async () => {
  fakeDb.reset();
  const fixture = syntheticSource();
  assert.equal(await loadSourceAsset('source-a', 'origa'), null);
  await rememberSource({ source: fixture.source, assets: fixture.assets });
  same(await loadSourceAsset('source-a', 'origa'), fixture.bytes.original, fixture.assets[0].media_type);
  same(await loadSourceAsset('source-a', 'cropa'), fixture.bytes.crop, 'image/png');
  assert.equal(await loadSourceAsset('source-a', 'khong-co'), null);
  assert.equal(await loadSourceAsset('nguon-khac', 'origa'), null, 'asset_id chỉ có nghĩa trong đúng nguồn của nó');
});

test('không lưu byte lệch hash: tệp gốc khác content_sha256, snapshot khác sha256 đã khai; không ghi gì', async () => {
  fakeDb.reset();
  const fixture = syntheticSource();
  const tampered = name => fixture.assets.map(asset => (asset.asset_id === fixture.ids[name] ? { ...asset, bytes: bytesOf('đã bị sửa') } : asset));
  await assert.rejects(rememberSource({ source: fixture.source, assets: tampered('original') }), /hash|content_sha256/i);
  await assert.rejects(rememberSource({ source: fixture.source, assets: tampered('snapshot') }), /hash|snapshot/i);
  await assert.rejects(rememberSource({ source: fixture.source, assets: [{ ...fixture.assets[0], media_type: 'image/svg+xml' }] }), /loại/i);
  assert.equal(await loadSourceAsset('source-a', 'origa'), null);
});

test('bản sao từ máy chủ: lấy tệp gốc, snapshot và các tài sản được trích dẫn; cái đã có thì không tải lại; cái lỗi được báo, không dừng cả lượt', async () => {
  fakeDb.reset();
  const fixture = syntheticSource();
  const served = new Map(fixture.assets.map(asset => [asset.asset_id, asset]));
  const asked = [];
  const fetchAsset = async (sourceId, assetId) => {
    asked.push(assetId);
    if (assetId === 'mat') throw Object.assign(new Error('Không có'), { status: 404 });
    return { bytes: served.get(assetId).bytes, media_type: served.get(assetId).media_type };
  };
  const first = await cacheSourceFromServer({ source: fixture.source, assetIds: [fixture.ids.crop, fixture.ids.page, 'mat'] }, fetchAsset);
  assert.deepEqual(first.failed, ['mat']);
  same(await loadSourceAsset('source-a', 'pagea'), fixture.bytes.page, 'image/png');
  asked.length = 0;
  const again = await cacheSourceFromServer({ source: fixture.source, assetIds: [fixture.ids.crop, fixture.ids.page] }, fetchAsset);
  assert.deepEqual([asked, again.failed], [[], []], 'đã có trên máy thì không hỏi máy chủ nữa');
});

test('gói sao lưu mang nguồn được trích dẫn: tệp gốc, snapshot, trang, vùng cắt kèm sha256; nguồn không ai trích dẫn không vào gói', async () => {
  fakeDb.reset();
  const cited = await stored('a');
  const unused = syntheticSource('z');
  await rememberSource({ source: unused.source, assets: unused.assets });
  const bundle = await asBundle([cited.record.lesson.lesson_id]);
  assert.deepEqual(bundle.sources.map(entry => entry.source_id), ['source-a']);
  assert.deepEqual(bundle.sources[0], cited.source);
  assert.deepEqual(bundle.assets.map(entry => entry.asset_id).sort(), ['cropa', 'origa', 'pagea', 'snapa']);
  for (const entry of bundle.assets) {
    assert.equal(entry.source_id, 'source-a');
    assert.equal(entry.sha256, sha256(Buffer.from(entry.data_base64, 'base64')));
  }
  assert.equal(bundle.format, 'lessonai-self-study');
  assert.equal(bundle.schema_version, 1, 'thêm trường tùy chọn, không đổi phiên bản gói');
});

test('xuất rồi nhập ở hồ sơ mới, cùng hồ sơ với Khóa học và lịch sử: nguồn, byte và mọi thứ khác về đúng chỗ', async () => {
  fakeDb.reset();
  const before = await profile();
  const cited = await stored();
  const ids = (await listSelfStudyLessons()).map(entry => entry.lesson_id);
  const text = await buildBackupText(ids);
  fakeDb.reset();
  const result = await importSelfStudyBackup(text);
  assert.deepEqual([result.imported, result.courses.imported, result.history.imported], [3, 1, 1]);
  assert.deepEqual([result.sources.imported, result.sources.same, result.sources.conflicts, result.sources.missing], [1, 0, [], []]);
  same(await loadSourceAsset('source-a', 'origa'), cited.bytes.original, cited.assets[0].media_type);
  same(await loadSourceAsset('source-a', 'snapa'), cited.bytes.snapshot, 'application/pdf');
  same(await loadSourceAsset('source-a', 'pagea'), cited.bytes.page, 'image/png');
  same(await loadSourceAsset('source-a', 'cropa'), cited.bytes.crop, 'image/png');
  assert.deepEqual((await loadCourse(before.course.course_id)).lesson_ids, before.course.lesson_ids);
  assert.equal((await loadHistory(before.x, versionOf(before.one))).attempts.length, 1);
  const again = await importSelfStudyBackup(text);
  assert.deepEqual([again.sources.imported, again.sources.same], [0, 1], 'nhập lần hai không nhân đôi, không đổi');
});

test('gói cũ không có nguồn vẫn nhập được và giữ nguyên dạng kết quả; gói cũ mà Bài học trích nguồn thì báo nguồn thiếu', async () => {
  fakeDb.reset();
  await profile();
  const plain = await buildBackupText((await listSelfStudyLessons()).map(entry => entry.lesson_id));
  for (const key of ['sources', 'assets']) assert.deepEqual(JSON.parse(plain)[key], []);
  const old = JSON.parse(plain);
  delete old.sources; delete old.assets;
  fakeDb.reset();
  const result = await importSelfStudyBackup(JSON.stringify(old));
  assert.equal(result.sources, undefined, 'không trích nguồn nào thì kết quả không có phần nguồn');

  fakeDb.reset();
  const cited = await citedLesson(syntheticSource()); // the source was never kept on this profile
  const text = await buildBackupText([cited.lesson.lesson_id]);
  assert.deepEqual(JSON.parse(text).sources, []);
  fakeDb.reset();
  const noSource = await importSelfStudyBackup(text);
  assert.equal(noSource.imported, 1, 'Bài học vẫn được nhập');
  assert.deepEqual(noSource.sources.missing, [{ source_id: 'source-a', display_name: 'nguon-a.pptx', reason: 'not_stored' }]);
});

test('xuất khi thiếu bản sao nguồn: gói vẫn có Bài học, báo rõ nguồn nào thiếu và nguồn nào mới có một phần', async () => {
  fakeDb.reset();
  const whole = syntheticSource('a');
  const partial = syntheticSource('b');
  await rememberSource({ source: whole.source, assets: whole.assets });
  await rememberSource({ source: partial.source, assets: partial.assets.filter(asset => asset.asset_id !== partial.ids.page) });
  const lone = syntheticSource('c');
  const ids = [];
  for (const fixture of [whole, partial, lone]) ids.push((await citedLesson(fixture, `Bài ${fixture.source.source_id}`)).lesson.lesson_id);
  const { text, missingSources } = await buildBackup(ids);
  assert.deepEqual(missingSources, [
    { source_id: 'source-b', display_name: 'nguon-b.pptx', reason: 'incomplete' },
    { source_id: 'source-c', display_name: 'nguon-c.pptx', reason: 'not_stored' },
  ]);
  assert.equal(JSON.parse(text).lessons.length, 3);
  assert.deepEqual(JSON.parse(text).sources.map(entry => entry.source_id).sort(), ['source-a', 'source-b']);
});

test('gói hỏng bị từ chối trước khi ghi: hash sai, byte bị sửa, liên kết thiếu, trùng ID, loại nội dung và base64 lạ', async () => {
  const flip = data => `${data.slice(0, 2)}${data[2] === 'A' ? 'B' : 'A'}${data.slice(3)}`;
  await refused(await packWith(bundle => { bundle.assets[0].data_base64 = flip(bundle.assets[0].data_base64); }), /hash/i);
  await refused(await packWith(bundle => { bundle.assets[0].sha256 = 'f'.repeat(64); }), /hash/i);
  await refused(await packWith((bundle, base) => { // bytes and their own hash both rewritten: it no longer is the file the source names
    const original = bundle.assets.find(asset => asset.asset_id === base.ids.original);
    original.data_base64 = Buffer.from('tệp khác').toString('base64');
    original.sha256 = sha256(Buffer.from('tệp khác'));
  }), /content_sha256|tệp gốc/i);
  await refused(await packWith((bundle, base) => { bundle.assets = bundle.assets.filter(asset => asset.asset_id !== base.ids.original); }), /liên kết hỏng/);
  await refused(await packWith((bundle, base) => { bundle.assets = bundle.assets.filter(asset => asset.asset_id !== base.ids.snapshot); }), /liên kết hỏng/);
  await refused(await packWith(bundle => { bundle.assets[0].source_id = 'nguon-la'; }), /liên kết hỏng|không thuộc/);
  await refused(await packWith(bundle => bundle.sources.push({ ...bundle.sources[0] })), /trùng/);
  await refused(await packWith(bundle => bundle.assets.push({ ...bundle.assets[0] })), /trùng/);
  await refused(await packWith(bundle => { bundle.assets[1].media_type = 'image/svg+xml'; }), /loại/i);
  await refused(await packWith(bundle => { bundle.assets[0].data_base64 = '***'; }), /base64/i);
  await refused(await packWith(bundle => { bundle.assets[0].asset_id = '../x'; }), /asset_id/);
  await refused(await packWith(bundle => { bundle.sources = 'nope'; }), /danh sách/);
  await refused(await packWith((bundle, base) => { // the lesson says it cites another file than the pack carries under that id
    bundle.lesson_versions[0].scenes[0].blocks.find(block => block.kind === 'source_figure').original_sha256 = 'e'.repeat(64);
  }), /hash|khác tệp/i);
});

test('nhập lỗi giữ nguyên dữ liệu đang có: Bài học, nguồn và byte trên máy không đổi', async () => {
  fakeDb.reset();
  const mine = await stored('a');
  const bad = JSON.parse(await buildBackupText([mine.record.lesson.lesson_id]));
  bad.assets[0].sha256 = 'f'.repeat(64);
  await assert.rejects(importSelfStudyBackup(JSON.stringify(bad)), /hash/i);
  assert.equal((await listSelfStudyLessons()).length, 1);
  same(await loadSourceAsset('source-a', 'origa'), mine.bytes.original, mine.assets[0].media_type);
});

test('xung đột: cùng source_id khác tệp, hoặc cùng asset_id khác byte → giữ bản trên máy và báo; tài sản còn thiếu thì được bổ sung', async () => {
  fakeDb.reset();
  const base = await stored('a');
  const text = await buildBackupText([base.record.lesson.lesson_id]);

  fakeDb.reset();
  const other = syntheticSource('a');
  const rewritten = { ...other.source, content_sha256: sha256(bytesOf('khác')) };
  await rememberSource({ source: rewritten, assets: [{ ...other.assets[0], bytes: bytesOf('khác') }] });
  const clash = await importSelfStudyBackup(text);
  assert.deepEqual(clash.sources.conflicts.map(entry => [entry.source_id, entry.reason]), [['source-a', 'different_source']]);
  same(await loadSourceAsset('source-a', 'origa'), bytesOf('khác'), other.assets[0].media_type);
  assert.equal(await loadSourceAsset('source-a', 'cropa'), null, 'bản trên máy không bị trộn vào');

  fakeDb.reset(); // same file, but this profile only kept the original
  await rememberSource({ source: other.source, assets: other.assets.filter(asset => asset.asset_id === other.ids.original || asset.asset_id === other.ids.snapshot) });
  const fill = await importSelfStudyBackup(text);
  assert.deepEqual([fill.sources.imported, fill.sources.conflicts.length], [1, 0]);
  same(await loadSourceAsset('source-a', 'cropa'), base.bytes.crop, 'image/png');
});

test('cùng asset_id nhưng khác byte: giữ bản trên máy, báo xung đột, các tài sản khác vẫn được bổ sung', async () => {
  fakeDb.reset();
  const base = await stored('a');
  const text = await buildBackupText([base.record.lesson.lesson_id]);
  fakeDb.reset();
  await rememberSource({ source: base.source, assets: [base.assets[0], { ...base.assets[3], bytes: bytesOf('vùng cắt khác') }] });
  const result = await importSelfStudyBackup(text);
  assert.deepEqual(result.sources.conflicts, [{ source_id: 'source-a', display_name: 'nguon-a.pptx', reason: 'different_asset', asset_id: 'cropa' }]);
  same(await loadSourceAsset('source-a', 'cropa'), bytesOf('vùng cắt khác'), 'image/png');
  same(await loadSourceAsset('source-a', 'pagea'), base.bytes.page, 'image/png');
});

test('một nguồn phải có tệp gốc mới được lưu; không lấy được tệp gốc thì không lưu mảnh nào', async () => {
  fakeDb.reset();
  const fixture = syntheticSource();
  await assert.rejects(rememberSource({ source: fixture.source, assets: fixture.assets.filter(asset => asset.asset_id !== fixture.ids.original) }), /tệp gốc/);
  assert.equal(await loadSourceAsset('source-a', 'cropa'), null);
  const served = new Map(fixture.assets.map(asset => [asset.asset_id, asset]));
  const noOriginal = async (sourceId, assetId) => {
    if (assetId === fixture.ids.original) throw new Error('mất');
    return served.get(assetId);
  };
  const result = await cacheSourceFromServer({ source: fixture.source, assetIds: [fixture.ids.crop] }, noOriginal);
  assert.equal(result.stored, 0);
  assert.ok(result.failed.includes(fixture.ids.original));
  assert.equal(await loadSourceAsset('source-a', 'cropa'), null);
});

test('hết dung lượng khi nhập: báo lỗi quota, chưa có Bài học hay nguồn nào được ghi; nhập lại là hoàn tất', async () => {
  const text = await packWith(() => {});
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await assert.rejects(importSelfStudyBackup(text), error => error instanceof SelfStudySaveError && error.reason === 'quota');
  assert.equal((await listSelfStudyLessons()).length, 0);
  assert.equal(await loadSourceAsset('source-a', 'origa'), null);
  assert.equal((await listCourses()).length, 0);
  const retry = await importSelfStudyBackup(text);
  assert.deepEqual([retry.imported, retry.sources.imported], [1, 1]);
});

// W5 (B8): reading the row and writing it back are one transaction, so two overlapping saves never undo each other.
const extraAsset = (fixture, name) => ({ asset_id: `extra${name}`, media_type: 'image/png', bytes: bytesOf(`PNG-extra-${name}`) });

test('hai lần lưu chồng nhau của cùng một nguồn giữ đủ học liệu của cả hai, không mất lặng lẽ', async () => {
  fakeDb.reset();
  const fixture = syntheticSource();
  const base = fixture.assets.filter(asset => asset.asset_id === fixture.ids.original || asset.asset_id === fixture.ids.snapshot);
  const first = [...base, extraAsset(fixture, 'one')], second = [...base, extraAsset(fixture, 'two')];
  await Promise.all([rememberSource({ source: fixture.source, assets: first }), rememberSource({ source: fixture.source, assets: second })]);
  same(await loadSourceAsset('source-a', 'extraone'), bytesOf('PNG-extra-one'), 'image/png');
  same(await loadSourceAsset('source-a', 'extratwo'), bytesOf('PNG-extra-two'), 'image/png');
  same(await loadSourceAsset('source-a', 'origa'), fixture.bytes.original, fixture.assets[0].media_type);
});

test('tám lần lưu chồng nhau: mọi học liệu đều còn, mỗi nguồn chỉ một dòng', async () => {
  fakeDb.reset();
  const fixture = syntheticSource();
  const base = fixture.assets.filter(asset => asset.asset_id === fixture.ids.original);
  const names = Array.from({ length: 8 }, (_, at) => `n${at}`);
  await Promise.all(names.map(name => rememberSource({ source: fixture.source, assets: [...base, extraAsset(fixture, name)] })));
  for (const name of names) same(await loadSourceAsset('source-a', `extra${name}`), bytesOf(`PNG-extra-${name}`), 'image/png');
});

test('hai lần lưu chồng nhau cùng source_id nhưng khác nội dung: một bên thắng, bên kia bị từ chối rõ và không trộn', async () => {
  fakeDb.reset();
  const one = syntheticSource('a');
  const other = syntheticSource('a');
  const rewritten = { ...other.source, content_sha256: sha256(bytesOf('khác')) };
  const rewrittenAssets = other.assets.map(asset => (asset.asset_id === other.ids.original ? { ...asset, bytes: bytesOf('khác') } : { ...asset, bytes: bytesOf(`bản khác ${asset.asset_id}`), sha256: undefined }));
  rewritten.render_snapshot = { ...rewritten.render_snapshot, sha256: sha256(bytesOf(`bản khác ${other.ids.snapshot}`)) };
  const settled = await Promise.allSettled([
    rememberSource({ source: one.source, assets: one.assets }),
    rememberSource({ source: rewritten, assets: rewrittenAssets }),
  ]);
  assert.deepEqual(settled.map(entry => entry.status).sort(), ['fulfilled', 'rejected']);
  const refusal = settled.find(entry => entry.status === 'rejected').reason;
  assert.ok(refusal instanceof SelfStudyDataError && /nội dung khác/.test(refusal.message), String(refusal));
  const winnerWasFirst = settled[0].status === 'fulfilled';
  const [winner, expectedBytes] = winnerWasFirst ? [one, (name) => one.bytes[name]] : [other, name => (name === 'original' ? bytesOf('khác') : bytesOf(`bản khác ${other.ids[name]}`))];
  for (const name of ['original', 'snapshot', 'page', 'crop']) {
    same(await loadSourceAsset('source-a', winner.ids[name]), expectedBytes(name), winner.assets.find(asset => asset.asset_id === winner.ids[name]).media_type);
  }
});

test('lưu một nguồn không ghi gì khi lỗi kiểm tra nằm trong giao dịch: tệp gốc khác, byte khác cùng asset_id, thiếu tệp gốc', async () => {
  fakeDb.reset();
  const fixture = syntheticSource();
  await rememberSource({ source: fixture.source, assets: fixture.assets });
  const before = JSON.stringify(await loadSourceAsset('source-a', 'cropa') && [...(await loadSourceAsset('source-a', 'cropa')).bytes]);
  await assert.rejects(rememberSource({ source: { ...fixture.source, content_sha256: sha256(bytesOf('khác')) }, assets: [{ ...fixture.assets[0], bytes: bytesOf('khác') }] }), /nội dung khác/);
  await assert.rejects(rememberSource({ source: fixture.source, assets: [fixture.assets[0], { ...fixture.assets[3], bytes: bytesOf('vùng cắt khác') }] }), /nội dung khác nên không ghi đè/);
  assert.equal(JSON.stringify([...(await loadSourceAsset('source-a', 'cropa')).bytes]), before, 'học liệu đã có không bị đổi');
});

test('lưu thêm học liệu cho một nguồn đã có giữ nguyên bản ghi nguồn đã lưu lần đầu, chỉ thêm học liệu', async () => {
  fakeDb.reset();
  const fixture = syntheticSource();
  await rememberSource({ source: fixture.source, assets: fixture.assets.filter(asset => asset.asset_id !== fixture.ids.crop) });
  await rememberSource({ source: { ...fixture.source, display_name: 'đổi tên.pptx' }, assets: [fixture.assets[0], fixture.assets.find(asset => asset.asset_id === fixture.ids.crop)] });
  const record = await citedLesson(fixture);
  const pack = await buildSourcePack([record]);
  assert.deepEqual(pack.sources.map(source => source.display_name), ['nguon-a.pptx']);
  assert.ok(pack.assets.some(asset => asset.asset_id === fixture.ids.crop), 'học liệu thêm sau vẫn được thêm vào');
});
