// W11 (R2): the backup file has a ceiling. A source over 24 MiB (real bytes, before base64) does not go in, the whole pack stays within
// 48 MiB, and everything left out is said through the `missing` channel with its reason, never dropped quietly. Real limits, real
// bytes: nothing here lowers a constant to make a test cheap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import { citedLesson, sha256, syntheticSource } from './helpers/selfStudyProfile.js';
import { SelfStudyDataError } from '../src/shared/storage/selfStudy.js';
import { buildSourcePack, describeMissingSources, loadSourceAsset, rememberSource } from '../src/shared/storage/selfStudySources.js';
import { buildBackup, buildBackupText, importSelfStudyBackup, listSelfStudyLessons } from '../src/shared/storage/selfStudyStore.js';

const fakeDb = installFakeIndexedDB();
const MiB = 1024 * 1024;
const PER_SOURCE = 24 * MiB;
const WHOLE_PACK = 48 * MiB;

/** A synthetic source whose assets add up to exactly `totalBytes` (the original is padded; the other three stay as they are). */
function sizedSource(tag, totalBytes) {
  const fixture = syntheticSource(tag);
  const others = fixture.assets.filter(asset => asset.asset_id !== fixture.ids.original).reduce((sum, asset) => sum + asset.bytes.length, 0);
  const original = new Uint8Array(totalBytes - others);
  original.fill(tag.charCodeAt(0) % 251);
  fixture.assets.find(asset => asset.asset_id === fixture.ids.original).bytes = original;
  fixture.source.content_sha256 = sha256(original);
  return fixture;
}

async function keep(fixture) {
  await rememberSource({ source: fixture.source, assets: fixture.assets });
  return citedLesson(fixture, `Bài ${fixture.source.source_id}`);
}

async function packWith(change) {
  fakeDb.reset();
  const base = await keep(syntheticSource('a'));
  const bundle = JSON.parse(await buildBackupText([base.lesson.lesson_id]));
  change(bundle);
  fakeDb.reset();
  return JSON.stringify(bundle);
}

const gone = (pack, id) => !pack.sources.some(entry => entry.source_id === id) && !pack.assets.some(asset => asset.source_id === id);

test('AC1: nguồn có tổng byte thật vượt 24 MiB không vào gói và được báo too_large; đúng 24 MiB thì vào', async () => {
  fakeDb.reset();
  const over = await keep(sizedSource('o', PER_SOURCE + 1));
  const exact = await keep(sizedSource('e', PER_SOURCE));
  const pack = await buildSourcePack([over, exact]);
  assert.deepEqual(pack.missing, [{ source_id: 'source-o', display_name: 'nguon-o.pptx', reason: 'too_large' }]);
  assert.ok(gone(pack, 'source-o'), 'không còn nguồn hay học liệu nào của nguồn quá lớn');
  assert.deepEqual(pack.sources.map(entry => entry.source_id), ['source-e']);
});

const packBytes = pack => pack.assets.reduce((sum, asset) => sum + Buffer.from(asset.data_base64, 'base64').length, 0);

test('AC2: tổng byte thật của các nguồn trong gói không vượt 48 MiB; nguồn không vừa được báo too_large, nguồn nhỏ hơn đứng sau vẫn vào nếu còn chỗ', async () => {
  fakeDb.reset();
  const records = [];
  for (const [tag, size] of [['a', 24 * MiB], ['b', 23 * MiB], ['c', 2 * MiB], ['d', 1 * MiB]]) records.push(await keep(sizedSource(tag, size)));
  const pack = await buildSourcePack(records);
  assert.deepEqual(pack.sources.map(entry => entry.source_id), ['source-a', 'source-b', 'source-d']);
  assert.deepEqual(pack.missing, [{ source_id: 'source-c', display_name: 'nguon-c.pptx', reason: 'too_large' }]);
  assert.equal(packBytes(pack), 48 * MiB, 'a + b + d = 48 MiB đúng bằng trần, vẫn vào');
  assert.ok(packBytes(pack) <= WHOLE_PACK);
  assert.ok(gone(pack, 'source-c'));
});

test('xuất qua buildBackup: nguồn quá lớn không nằm trong tệp, Bài học vẫn có, và nguồn được báo ở missingSources', async () => {
  fakeDb.reset();
  const small = await keep(syntheticSource('s'));
  const big = await keep(sizedSource('b', PER_SOURCE + 1));
  const { text, missingSources } = await buildBackup([small.lesson.lesson_id, big.lesson.lesson_id]);
  const bundle = JSON.parse(text);
  assert.equal(bundle.lessons.length, 2, 'cả hai Bài học vẫn có trong tệp');
  assert.deepEqual(bundle.sources.map(entry => entry.source_id), ['source-s']);
  assert.deepEqual(missingSources, [{ source_id: 'source-b', display_name: 'nguon-b.pptx', reason: 'too_large' }]);
});

// ---- the importing side (AC4): the length of the base64 says the size, so a pack over the ceiling is refused before anything is decoded ----

/** A pack as the app writes it, with each given source's original replaced by `bytes` zero bytes' worth of valid base64 (the length is the claim). */
async function packClaiming(...sizes) {
  fakeDb.reset();
  const base = await keep(syntheticSource('a'));
  const bundle = JSON.parse(await buildBackupText([base.lesson.lesson_id]));
  const [first] = bundle.sources;
  bundle.sources = sizes.map((_, at) => ({ ...first, source_id: `claim-${at}`, display_name: `lon-${at}.pptx` }));
  bundle.assets = sizes.map((bytes, at) => ({
    asset_id: first.original_asset_id, source_id: `claim-${at}`, media_type: bundle.assets[0].media_type, sha256: 'f'.repeat(64),
    data_base64: Buffer.alloc(bytes).toString('base64'), // the exact base64 of that many bytes, padding included
  }));
  fakeDb.reset();
  return JSON.stringify(bundle);
}

async function refusedForSize(text, pattern) {
  const decoded = [];
  const realAtob = globalThis.atob;
  globalThis.atob = value => { decoded.push(value.length); return realAtob(value); };
  try {
    await assert.rejects(importSelfStudyBackup(text), error => error instanceof SelfStudyDataError && pattern.test(error.message), String(pattern));
  } finally { globalThis.atob = realAtob; }
  assert.deepEqual(decoded, [], 'chưa giải mã base64 nào khi đã vượt trần');
  assert.equal((await listSelfStudyLessons()).length, 0, 'không có Bài học nào được ghi');
  assert.equal(await loadSourceAsset('claim-0', 'origa'), null, 'không có nguồn nào được ghi');
}

test('AC4: nhập gói có một nguồn vượt 24 MiB bị từ chối trước khi giải mã, nêu tên nguồn và trần, không ghi gì', async () => {
  await refusedForSize(await packClaiming(PER_SOURCE + 1), /lon-0\.pptx.*24 MiB|24 MiB.*lon-0\.pptx/);
});

test('AC4: nhập gói có tổng các nguồn vượt 48 MiB (mỗi nguồn đều dưới 24 MiB) bị từ chối trước khi giải mã, nêu trần toàn gói, không ghi gì', async () => {
  await refusedForSize(await packClaiming(20 * MiB, 20 * MiB, 20 * MiB), /48 MiB/);
});

test('AC4: biên theo từng byte, kể cả phần đệm base64: vượt 24 MiB một hoặc hai byte bị từ chối; đúng 24 MiB hoặc thiếu một hoặc hai byte thì xuất rồi nhập lại được', async () => {
  await refusedForSize(await packClaiming(PER_SOURCE + 1), /24 MiB/); // "==" padding
  await refusedForSize(await packClaiming(PER_SOURCE + 2), /24 MiB/); // "=" padding
  for (const total of [PER_SOURCE - 2, PER_SOURCE - 1, PER_SOURCE]) {
    fakeDb.reset();
    const record = await keep(sizedSource('p', total));
    const { text, missingSources } = await buildBackup([record.lesson.lesson_id]);
    assert.deepEqual(missingSources, [], `${total} byte vào gói`);
    fakeDb.reset();
    const result = await importSelfStudyBackup(text);
    assert.deepEqual([result.imported, result.sources.imported], [1, 1], `${total} byte nhập lại được`);
  }
});

test('mô tả nguồn thiếu cho hộp thoại xác nhận: mỗi nguồn một dòng, nêu tên và lý do bằng tiếng Việt, too_large nói rõ cả hai trần', () => {
  const lines = describeMissingSources([
    { source_id: 'x', display_name: 'a.pptx', reason: 'not_stored' },
    { source_id: 'y', display_name: 'b.docx', reason: 'incomplete' },
    { source_id: 'z', display_name: 'c.pdf', reason: 'too_large' },
  ]);
  assert.equal(lines.length, 3);
  assert.match(lines[0], /a\.pptx.*chưa có bản sao/);
  assert.match(lines[1], /b\.docx.*một phần/);
  assert.match(lines[2], /c\.pdf.*24 MiB.*48 MiB/);
  assert.match(describeMissingSources([{ source_id: 'q', display_name: 'q', reason: 'lạ' }])[0], /q/, 'lý do lạ vẫn nêu tên nguồn, không im lặng');
});

test('base64 hợp lệ chỉ khi dài bội số của bốn, ký tự đúng bảng và tối đa hai dấu "=" ở cuối: các dạng sai bị từ chối khi nhập, không ghi gì', async () => {
  for (const bad of ['AAA', 'A===', 'AB=C', '=AAA', 'AA A=', 'AAAA=', 'AAAA===', '****']) {
    const text = await packWith(bundle => { bundle.assets[0].data_base64 = bad; });
    await assert.rejects(importSelfStudyBackup(text), error => error instanceof SelfStudyDataError && /base64/i.test(error.message), JSON.stringify(bad));
    assert.equal((await listSelfStudyLessons()).length, 0);
  }
});

test('AC4: đúng 48 MiB toàn gói (hai nguồn 24 MiB) xuất rồi nhập lại được; thêm một nguồn nữa thì chỉ phần vừa trần vào tệp', async () => {
  fakeDb.reset();
  const ids = [];
  for (const tag of ['a', 'b']) ids.push((await keep(sizedSource(tag, PER_SOURCE))).lesson.lesson_id);
  const { text, missingSources } = await buildBackup(ids);
  assert.deepEqual(missingSources, []);
  assert.equal(JSON.parse(text).sources.length, 2);
  fakeDb.reset();
  const result = await importSelfStudyBackup(text);
  assert.deepEqual([result.imported, result.sources.imported, result.sources.missing], [2, 2, []]);

  const over = await packClaiming(PER_SOURCE, PER_SOURCE, 1);
  await refusedForSize(over, /48 MiB/);
});

test('AC4: trần 24 MiB tính trên tổng các học liệu của một nguồn, không phải từng học liệu: ba học liệu 9 MiB của một nguồn bị từ chối', async () => {
  const bundle = JSON.parse(await packClaiming(9 * MiB));
  const [first] = bundle.assets;
  bundle.assets = ['x', 'y', 'z'].map(tag => ({ ...first, asset_id: `${first.asset_id}${tag}` }));
  await refusedForSize(JSON.stringify(bundle), /lon-0\.pptx.*24 MiB/);
});
