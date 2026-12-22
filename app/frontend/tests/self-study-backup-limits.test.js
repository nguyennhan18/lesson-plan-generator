// W11 (R2): the backup file has a ceiling. A source over 24 MiB (real bytes, before base64) does not go in, the whole pack stays within
// 48 MiB, and everything left out is said through the `missing` channel with its reason, never dropped quietly. Real limits, real
// bytes: nothing here lowers a constant to make a test cheap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import { citedLesson, sha256, syntheticSource } from './helpers/selfStudyProfile.js';
import { SelfStudyDataError } from '../src/shared/storage/selfStudy.js';
import { buildSourcePack, describeMissingSources, loadSourceAsset, rememberSource, SelfStudyOversizedPackError } from '../src/shared/storage/selfStudySources.js';
import { buildBackup, buildBackupText, importSelfStudyBackup, listSelfStudyLessons, SelfStudySaveError } from '../src/shared/storage/selfStudyStore.js';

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

// ---- FF2 (F2): a pack an older app wrote with a source over the ceiling is no longer lost whole. The default import still refuses it (and says which
// sources are over); the same import with `leaveOutOversizedSources` takes everything else and reports each source it left out. The ceilings do not move. ----

/** A pack as an app from before W11 could write it: lessons citing a small real source `s` and a source `b` whose assets add up to `bytes` (the original's length is the claim; it is never decoded). */
async function packWithBig(bytes, { change = () => {}, on = 'origb' } = {}) {
  fakeDb.reset();
  const small = await keep(syntheticSource('s'));
  const big = await keep(syntheticSource('b'));
  const bundle = JSON.parse(await buildBackupText([small.lesson.lesson_id, big.lesson.lesson_id]));
  const original = bundle.assets.find(asset => asset.source_id === 'source-b' && asset.asset_id === on);
  const others = bundle.assets.filter(asset => asset.source_id === 'source-b' && asset !== original).reduce((sum, asset) => sum + Buffer.from(asset.data_base64, 'base64').length, 0);
  if (bytes !== null) original.data_base64 = Buffer.alloc(bytes - others).toString('base64');
  change(bundle);
  fakeDb.reset();
  return JSON.stringify(bundle);
}

test('FF2 AC1: nhập mặc định gói có nguồn vượt 24 MiB vẫn bị từ chối, không ghi gì, và lỗi nêu danh sách nguồn sẽ bị bỏ khi chủ động chọn nhập một phần', async () => {
  const text = await packWithBig(PER_SOURCE + 1);
  await assert.rejects(importSelfStudyBackup(text), error => {
    assert.ok(error instanceof SelfStudyOversizedPackError && error instanceof SelfStudyDataError, 'vẫn là SelfStudyDataError');
    assert.match(error.message, /nguon-b\.pptx.*24 MiB/);
    assert.deepEqual(error.leftOut, [{ source_id: 'source-b', display_name: 'nguon-b.pptx', bytes: PER_SOURCE + 1, reason: 'too_large' }]);
    return true;
  });
  assert.equal((await listSelfStudyLessons()).length, 0, 'không có Bài học nào được ghi');
  assert.equal(await loadSourceAsset('source-s', 'origs'), null, 'không có nguồn nào được ghi');
});

test('FF2 AC2/AC3: với leaveOutOversizedSources, Bài học của cả hai nguồn được nhập, nguồn trong trần vào, nguồn vượt trần không vào và được báo too_large; học liệu của nó không bị giải mã', async () => {
  const text = await packWithBig(PER_SOURCE + 1);
  const decoded = [];
  const realAtob = globalThis.atob;
  globalThis.atob = value => { decoded.push(value.length); return realAtob(value); };
  let result;
  try { result = await importSelfStudyBackup(text, { leaveOutOversizedSources: true }); } finally { globalThis.atob = realAtob; }
  assert.ok(decoded.every(length => length < 1024), 'chỉ học liệu nhỏ của nguồn trong trần được giải mã');
  assert.equal(result.imported, 2, 'cả hai Bài học vào');
  assert.deepEqual([result.sources.imported, result.sources.same, result.sources.conflicts], [1, 0, []]);
  assert.deepEqual(result.sources.left_out, [{ source_id: 'source-b', display_name: 'nguon-b.pptx', bytes: PER_SOURCE + 1, reason: 'too_large' }]);
  assert.deepEqual(result.sources.missing, [{ source_id: 'source-b', display_name: 'nguon-b.pptx', reason: 'too_large' }]);
  assert.ok(await loadSourceAsset('source-s', 'origs'), 'nguồn trong trần được lưu');
  assert.equal(await loadSourceAsset('source-b', 'origb'), null, 'nguồn vượt trần không được lưu');
  assert.equal((await listSelfStudyLessons()).length, 2);
});

const leaveOut = { leaveOutOversizedSources: true };
const leftOutOf = result => result.sources?.left_out?.map(entry => entry.source_id) ?? [];

test('FF2 AC4: biên theo từng byte khi nhập một phần: đúng 24 MiB không bị bỏ (và được kiểm hash như thường), hơn một hoặc hai byte (cả hai kiểu đệm base64) bị bỏ', async () => {
  for (const total of [PER_SOURCE + 1, PER_SOURCE + 2]) {
    assert.deepEqual(leftOutOf(await importSelfStudyBackup(await packWithBig(total), leaveOut)), ['source-b'], `${total} byte`);
  }
  fakeDb.reset();
  const exact = await keep(sizedSource('e', PER_SOURCE));
  const text = await buildBackupText([exact.lesson.lesson_id]);
  fakeDb.reset();
  const result = await importSelfStudyBackup(text, leaveOut);
  assert.deepEqual([result.imported, result.sources.imported, result.sources.left_out], [1, 1, undefined]);
  assert.ok(await loadSourceAsset('source-e', 'orige'));
});

test('FF2 AC4: quá 48 MiB toàn gói: loại tham lam theo source_id như khi xuất, nguồn nhỏ đứng sau vẫn ở lại; nguồn trong trần được đọc và kiểm hash như thường', async () => {
  fakeDb.reset();
  const ids = [];
  for (const [tag, size] of [['a', 24 * MiB], ['b', 23 * MiB], ['d', 1 * MiB]]) ids.push((await keep(sizedSource(tag, size))).lesson.lesson_id);
  const bundle = JSON.parse(await buildBackupText(ids));
  const extra = syntheticSource('c'); // 2 MiB claimed: a + b + c = 49 MiB, so c goes and d (1 MiB) still fits
  bundle.sources.push(extra.source);
  bundle.assets.push(...extra.assets.map(asset => ({ asset_id: asset.asset_id, source_id: 'source-c', media_type: asset.media_type, sha256: sha256(asset.bytes), data_base64: asset.asset_id === extra.ids.original ? Buffer.alloc(2 * MiB).toString('base64') : Buffer.from(asset.bytes).toString('base64') })));
  fakeDb.reset();
  const result = await importSelfStudyBackup(JSON.stringify(bundle), leaveOut);
  assert.deepEqual(leftOutOf(result), ['source-c']);
  assert.deepEqual([result.imported, result.sources.imported], [3, 3]);
  for (const [id, asset] of [['source-a', 'origa'], ['source-b', 'origb'], ['source-d', 'origd']]) assert.ok(await loadSourceAsset(id, asset), `${id} đã vào`);
  assert.equal(await loadSourceAsset('source-c', 'origc'), null);
});

test('FF2 AC3: nguồn bị bỏ vẫn bị kiểm những gì ghi trong tệp (hình dạng, liên kết, hash Bài học trích dẫn), còn byte của nó không được đọc; lỗi thì từ chối cả gói, không ghi gì', async () => {
  const refusedWhole = async (text, pattern) => {
    await assert.rejects(importSelfStudyBackup(text), SelfStudyOversizedPackError, 'precondition: the pack is over the ceilings, so this is the leave-out path');
    await assert.rejects(importSelfStudyBackup(text, leaveOut), error => !(error instanceof SelfStudyOversizedPackError) && error instanceof SelfStudyDataError && pattern.test(error.message), String(pattern));
    assert.equal((await listSelfStudyLessons()).length, 0, 'không có Bài học nào được ghi');
    assert.equal(await loadSourceAsset('source-s', 'origs'), null, 'không có nguồn nào được ghi');
  };
  const big = PER_SOURCE + 1000; // margin: the changes below take a few bytes out of the source, and it must stay over the ceiling for these to be the leave-out path
  await refusedWhole(await packWithBig(big, { change: bundle => { bundle.sources.find(entry => entry.source_id === 'source-b').content_sha256 = 'e'.repeat(64); } }), /hash|khác tệp/i);
  await refusedWhole(await packWithBig(big, { on: 'pageb', change: bundle => { bundle.assets = bundle.assets.filter(asset => asset.asset_id !== 'origb'); } }), /liên kết hỏng.*tệp gốc|tệp gốc/);
  await refusedWhole(await packWithBig(big, { on: 'pageb', change: bundle => { bundle.assets = bundle.assets.filter(asset => asset.asset_id !== 'snapb'); } }), /liên kết hỏng.*snapshot|snapshot/);
  await refusedWhole(await packWithBig(big, { change: bundle => { bundle.assets.find(asset => asset.asset_id === 'pageb').media_type = 'image/svg+xml'; } }), /loại/i);
  await refusedWhole(await packWithBig(big, { change: bundle => { bundle.assets.find(asset => asset.asset_id === 'pageb').sha256 = 'oops'; } }), /hash/i);
  await refusedWhole(await packWithBig(big, { change: bundle => { bundle.assets.push({ ...bundle.assets.find(asset => asset.asset_id === 'pageb') }); } }), /trùng/);
  await refusedWhole(await packWithBig(big, { change: bundle => { bundle.assets.find(asset => asset.asset_id === 'pageb').data_base64 = 7; } }), /base64/i);
  // the sources that DO fit are read and hashed as always: one whose bytes were changed refuses the pack even when another source is left out
  const flip = data => `${data.slice(0, 2)}${data[2] === 'A' ? 'B' : 'A'}${data.slice(3)}`;
  await refusedWhole(await packWithBig(big, { change: bundle => { const asset = bundle.assets.find(entry => entry.asset_id === 'origs'); asset.data_base64 = flip(asset.data_base64); } }), /hash/i);
});

test('FF2 AC2: nguồn bị bỏ mà máy này đã có bản sao thì bản sao giữ nguyên từng byte, không báo thiếu; nhập lại cùng tệp không đổi gì', async () => {
  const text = await packWithBig(PER_SOURCE + 1);
  const mine = syntheticSource('b');
  await rememberSource({ source: mine.source, assets: mine.assets });
  const result = await importSelfStudyBackup(text, leaveOut);
  assert.deepEqual(leftOutOf(result), ['source-b']);
  assert.deepEqual(result.sources.missing, [], 'đã có đủ bản sao trên máy nên không thiếu');
  for (const asset of mine.assets) {
    const kept = await loadSourceAsset('source-b', asset.asset_id);
    assert.deepEqual([...kept.bytes], [...asset.bytes], `${asset.asset_id} giữ nguyên`);
  }
  const again = await importSelfStudyBackup(text, leaveOut);
  assert.deepEqual([again.imported, again.same, again.sources.imported, again.sources.same], [0, 2, 0, 1]);
  assert.deepEqual(leftOutOf(again), ['source-b']);
});

test('FF2 AC6: ghi lỗi khi nhập một phần (hết dung lượng) thì chưa có Bài học hay nguồn nào được ghi; nhập lại cùng tệp hoàn tất', async () => {
  const text = await packWithBig(PER_SOURCE + 1);
  fakeDb.failNextCommit(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }));
  await assert.rejects(importSelfStudyBackup(text, leaveOut), error => error instanceof SelfStudySaveError && error.reason === 'quota');
  assert.equal((await listSelfStudyLessons()).length, 0);
  assert.equal(await loadSourceAsset('source-s', 'origs'), null);
  const retry = await importSelfStudyBackup(text, leaveOut);
  assert.deepEqual([retry.imported, retry.sources.imported, leftOutOf(retry)], [2, 1, ['source-b']]);
});

test('FF2 AC1: gói trong trần không có left_out; nhập một phần trên gói trong trần cho kết quả như nhập thường', async () => {
  fakeDb.reset();
  const record = await keep(syntheticSource('s'));
  const text = await buildBackupText([record.lesson.lesson_id]);
  fakeDb.reset();
  const result = await importSelfStudyBackup(text, leaveOut);
  assert.deepEqual([result.imported, result.sources.imported, result.sources.left_out], [1, 1, undefined]);
});

test('FF2: dung lượng vượt trần nằm ở học liệu không thuộc nguồn nào trong tệp là gói hỏng, không phải nguồn để bỏ: bị từ chối thường, kể cả khi chọn nhập một phần', async () => {
  const text = await packWithBig(null, { change: bundle => bundle.assets.push({ ...bundle.assets[0], source_id: 'nguon-la', asset_id: 'laa', data_base64: Buffer.alloc(PER_SOURCE + 1).toString('base64') }) });
  for (const options of [undefined, leaveOut]) {
    await assert.rejects(importSelfStudyBackup(text, options), error => error instanceof SelfStudyDataError && !(error instanceof SelfStudyOversizedPackError) && /vượt trần 24 MiB/.test(error.message));
  }
  assert.equal((await listSelfStudyLessons()).length, 0);
});
