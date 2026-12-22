import { test, expect } from '@playwright/test';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { allowRecovery } from './recovery.js';
import { docxWithRepeatedPicture, docxWithScripts, docxWithStyledScripts } from './sourceFiles.js';

// W9 (B3): a Mục whose source facts the server no longer takes. Real browser + real backend, test provider (no model call), synthetic DOCX.
// The server's stored source is changed on disk the way a re-extraction or an older store would leave it (like #95's test); the browser does the rest.
test.describe.configure({ timeout: 150000 });

const FILE = 'nguon-hinh-lap.docx';
const SECOND = 'Hình minh họa số 2';
const GOAL_SCENE = 'Cảnh Cảnh: Mục: Đọc hình minh họa';
const configDir = () => {
  const dir = process.env.LESSONAI_CONFIG_DIR;
  if (!dir) throw new Error('Chạy E2E với LESSONAI_CONFIG_DIR="$(mktemp -d)" (AGENTS.md mục 6): ca này sửa nguồn trên đĩa và đăng ký khóa giáo viên thử nghiệm trong thư mục cấu hình của lượt chạy.');
  return dir;
};

// The same key handling as self-study-learn.spec.js: only a key the owner listed signs; the list lives in this run's throwaway config dir.
function teacherKey() {
  const dir = configDir();
  const signing = path.join(dir, 'self_study_teacher_signing');
  const pem = path.join(signing, 'e2e-recovery-teacher.pem');
  if (!fs.existsSync(pem)) {
    fs.mkdirSync(signing, { recursive: true, mode: 0o700 });
    fs.writeFileSync(pem, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  }
  const raw = createPublicKey(createPrivateKey(fs.readFileSync(pem))).export({ type: 'spki', format: 'der' }).subarray(-32);
  const entry = { public_key: raw.toString('base64'), label: 'GV thử nghiệm E2E', scopes: ['scene', 'question'], added_at: '2026-12-03T00:00:00+00:00' };
  fs.writeFileSync(path.join(dir, 'self_study_teacher_keys.json'), JSON.stringify({ version: 1, keys: [entry] }));
}

// The id a file has for everyone (W8): uuid5(NAMESPACE_URL, "lessonai-source:" + sha256), and the one an owner-bound older store used.
function uuid5(name) {
  const bytes = createHash('sha1').update(Buffer.concat([Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex'), Buffer.from(name)])).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Every case of a run shares one config dir and owners differ per case: the folder is found by the id AND by the original-file asset id of the import.
function storedFolder(sourceId, originalAssetId) {
  const found = [];
  const walk = folder => { for (const entry of fs.readdirSync(folder, { withFileTypes: true })) { const full = path.join(folder, entry.name); if (entry.isDirectory()) walk(full); else if (entry.name === 'meta.json') found.push(full); } };
  walk(path.join(configDir(), 'self_study_sources'));
  const [file, ...others] = found.filter(entry => path.basename(path.dirname(entry)) === sourceId && JSON.parse(fs.readFileSync(entry, 'utf8')).response.source.original_asset_id === originalAssetId);
  expect(file, `meta.json của nguồn ${sourceId}`).toBeTruthy();
  expect(others).toEqual([]);
  return path.dirname(file);
}

/** The extraction changed the text of one paragraph (same id): what a newer extractor does to a source stored earlier. */
function changeStoredText(source, was, now) {
  const file = path.join(storedFolder(source.source_id, source.original_asset_id), 'meta.json');
  const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
  const unit = meta.response.units.find(entry => entry.text === was);
  expect(unit, `đoạn "${was}" trong nguồn đã lưu`).toBeTruthy();
  unit.text = now;
  fs.writeFileSync(file, JSON.stringify(meta));
}

/** The folder of a store from before W8: the id bound to the owner and random (version 4) ids for the paragraphs. */
function asOlderStore(source) {
  const folder = storedFolder(source.source_id, source.original_asset_id);
  expect(uuid5(`lessonai-source:${source.content_sha256}`)).toBe(source.source_id); // this helper names a file exactly as the server does
  const owners = path.dirname(folder);
  const legacy = uuid5(`lessonai-source:${path.basename(owners)}:${source.content_sha256}`);
  const meta = JSON.parse(fs.readFileSync(path.join(folder, 'meta.json'), 'utf8'));
  const older = JSON.parse(JSON.stringify(meta).replaceAll(source.source_id, legacy));
  for (const unit of older.response.units) unit.unit_id = randomUUID();
  fs.renameSync(folder, path.join(owners, legacy));
  fs.writeFileSync(path.join(owners, legacy, 'meta.json'), JSON.stringify(older));
  return { legacy, unitIds: older.response.units.map(unit => unit.unit_id) };
}

const importedSource = page => page.waitForResponse(response => /\/api\/v1\/self-study\/sources$/.test(response.url()) && response.request().method() === 'POST');
const createdTask = page => page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/self-study/tasks' && response.request().method() === 'POST');
const saved = page => expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

// Dàn ý from the source: Mục 1 is the goal, Mục 2 and 3 each cite one paragraph of the file. Outline confirmed and saved.
async function confirmedLessonFromSource(page, title, file = docxWithRepeatedPicture()) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill(title);
  await page.getByLabel('Mục tiêu (mỗi dòng một mục tiêu)').fill('Đọc hình minh họa');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await saved(page);
  const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
  await allowRecovery(page);
  const imported = importedSource(page);
  await panel.getByLabel('Chọn tài liệu nguồn cho Dàn ý').setInputFiles(file);
  const { source } = await (await imported).json();
  await expect(panel.getByLabel(`Dữ kiện từ ${file.name}`)).toBeVisible();
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' }).click({ timeout: 15000 });
  await expect(page.getByLabel('Nguồn của Mục 3')).toContainText(file.name);
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
  await saved(page);
  return source;
}

const TITLES = ['Mục: Đọc hình minh họa', 'Mục từ nguồn: Hình minh họa số 1', 'Mục từ nguồn: Hình minh họa số 2'];

/** Scenes for the Mục whose titles are listed (all when none), then the task as the server answered it and the request the browser sent. */
async function requestScenes(page, only) {
  const scenes = page.getByRole('region', { name: 'Cảnh học' });
  for (const title of only ? TITLES : []) {
    const box = scenes.getByRole('checkbox', { name: title, exact: true });
    if (only.includes(title) !== await box.isChecked()) await (only.includes(title) ? box.check() : box.uncheck());
  }
  await scenes.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  const created = createdTask(page);
  await scenes.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  const response = await created;
  return { scenes, task: await response.json(), request: JSON.parse(response.request().postData()).targets[0] };
}

// What the browser stored for the lesson: the draft's items as IndexedDB holds them (the same rows the app reloads).
const storedItems = page => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('lessonai-self-study');
  open.onsuccess = () => {
    const all = open.result.transaction('lessons').objectStore('lessons').getAll();
    all.onsuccess = () => {
      const [row] = all.result;
      const version = row.versions.find(entry => entry.version_id === row.lesson.active_version_id);
      open.result.close();
      resolve({ revision: row.lesson.revision, versions: row.versions.length, items: version.items.map(item => ({ title: item.title, refs: item.source_refs.map(ref => ({ id: ref.fact_id, source_id: ref.source_id, text: ref.text })), fingerprint: item.input_fingerprint })), scenes: version.scenes.map(scene => scene.title) });
    };
  };
  open.onerror = () => reject(open.error);
}));

test('chữ nguồn đổi sau khi trích xuất lại: Mục bị từ chối nêu rõ lý do, Mục khác vẫn dựng; xem chữ cũ cạnh chữ mới, chỉ ghi khi chấp nhận; Cảnh và xác nhận cũ giữ nguyên', async ({ page }) => {
  teacherKey();
  const source = await confirmedLessonFromSource(page, 'Chữ nguồn đổi');
  changeStoredText(source, SECOND, `${SECOND} (đã sửa trong nguồn)`);

  const { scenes, task, request } = await requestScenes(page);
  expect(task.targets[0].rejected_items).toEqual([expect.objectContaining({ code: 'fact_changed', fact_id: expect.any(String), replacement_fact_id: expect.any(String) })]);
  expect(task.targets[0].item_ids).toHaveLength(2); // the Mục with a fact the server no longer takes is left out; the other two run
  expect(request.item_ids).toHaveLength(3);
  const group = scenes.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' });
  await expect(group).toContainText('Mục từ nguồn: Hình minh họa số 2');
  await expect(group).toContainText('fact_changed');
  await expect(group).toContainText('Chữ hoặc vị trí đã đổi sau khi nguồn được trích xuất lại');
  await expect(group).not.toContainText('Mục từ nguồn: Hình minh họa số 1');
  await scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(scenes.getByText('Đã áp dụng 2 kết quả Cảnh do AI tạo')).toBeVisible();
  await expect(group).toBeVisible(); // still said after the others were applied: nothing is silently dropped
  await saved(page);

  const card = page.getByRole('listitem', { name: GOAL_SCENE });
  await card.getByRole('button', { name: `Xác nhận chuyên môn ${GOAL_SCENE}` }).click();
  await expect(card.getByText(/Chữ ký khớp danh sách khóa giáo viên/)).toBeVisible();
  await saved(page);

  await group.getByRole('button', { name: 'Sửa tiếp để xử lý nguồn' }).click();
  const region = page.getByRole('region', { name: 'Dữ kiện đã gắn vào Mục 3' });
  await expect(region.getByRole('alert')).toContainText('Máy chủ không nhận dữ kiện nguồn của Mục này');
  await expect(region.getByRole('alert')).toContainText('Dữ kiện không khớp nguồn đã lưu');
  const before = await storedItems(page);
  await region.getByLabel(/^Cập nhật dữ kiện từ nguồn/).setInputFiles(docxWithRepeatedPicture());
  const row = region.getByRole('listitem', { name: `Dữ kiện: ${SECOND}` });
  await expect(row).toContainText(`Chữ cũ: ${SECOND}`);
  await expect(row).toContainText(`Chữ mới: ${SECOND} (đã sửa trong nguồn)`);
  await expect(region.getByRole('button', { name: 'Áp dụng lựa chọn cho Mục 3' })).toBeDisabled(); // nothing is accepted for the person
  expect(await storedItems(page)).toEqual(before); // looking at the new text wrote nothing

  await row.getByLabel('Chấp nhận chữ mới').check();
  await region.getByRole('button', { name: 'Áp dụng lựa chọn cho Mục 3' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã cập nhật dữ kiện của Mục 3' })).toContainText('giữ nguyên nội dung');
  await expect(region.getByRole('alert')).toHaveCount(0); // the refusal is not shown again for a Mục whose facts were just updated
  await saved(page);
  const after = await storedItems(page);
  expect(after.items[2].refs[0]).toMatchObject({ text: `${SECOND} (đã sửa trong nguồn)` });
  expect(after.items[2].fingerprint).not.toBe(before.items[2].fingerprint); // source_refs and fingerprint went to the store together
  expect(after.items[1]).toEqual(before.items[1]); // the other Mục are untouched
  expect(after.scenes).toEqual(before.scenes);

  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
  await saved(page);
  await expect(page.getByRole('listitem', { name: GOAL_SCENE }).getByText(/Chữ ký khớp danh sách khóa giáo viên/)).toBeVisible(); // the confirmation still counts
  await expect(page.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' })).toContainText('Nguồn của Mục này đã được cập nhật sau yêu cầu đó'); // the earlier request still says why that Mục was left out, and that it is fixed now
  const regenerate = page.getByRole('region', { name: 'Cảnh học' });
  await regenerate.getByRole('button', { name: `Tạo lại ${GOAL_SCENE}` }).click(); // replacing a confirmed Cảnh says first what it costs
  await expect(regenerate.getByRole('alert').filter({ hasText: 'Cảnh này đang có xác nhận chuyên môn' })).toContainText('bị thu hồi');
  await regenerate.getByRole('button', { name: 'Không tạo' }).click();
  await expect(page.getByRole('listitem', { name: GOAL_SCENE }).getByText(/Chữ ký khớp danh sách khóa giáo viên/)).toBeVisible(); // declining changed nothing
  const again = await requestScenes(page, ['Mục từ nguồn: Hình minh họa số 2']);
  expect(again.request.source_facts).toEqual([expect.objectContaining({ text: `${SECOND} (đã sửa trong nguồn)`, item_id: again.request.item_ids[0] })]);
  expect(again.task.targets[0].rejected_items).toBeUndefined();
  await expect(again.scenes.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' })).toHaveCount(0);
  await again.scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(again.scenes.getByText('Đã áp dụng 1 kết quả Cảnh do AI tạo')).toBeVisible(); // wait for the write itself, not for a "Đã lưu" that was already on screen
  await saved(page);
  expect((await storedItems(page)).scenes).toHaveLength(3);

  // The source changes again: a newer request refuses the same Mục again and says so itself; "already updated" belonged to the request before.
  changeStoredText(source, `${SECOND} (đã sửa trong nguồn)`, `${SECOND} (sửa lần nữa)`);
  const newer = await requestScenes(page, TITLES);
  expect(newer.task.targets[0].rejected_items).toEqual([expect.objectContaining({ code: 'fact_changed' })]);
  const refused = newer.scenes.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' });
  await expect(refused).toContainText('fact_changed');
  await expect(refused).not.toContainText('đã được cập nhật sau yêu cầu đó');
});

test('gỡ nguồn khỏi Mục: chỉ Mục đó mất nguồn, các Mục khác giữ nguồn, Mục được dựng Cảnh không còn dữ kiện nào bị từ chối', async ({ page }) => {
  const source = await confirmedLessonFromSource(page, 'Gỡ nguồn khỏi Mục');
  changeStoredText(source, SECOND, `${SECOND} (đã sửa trong nguồn)`);
  const { scenes } = await requestScenes(page);
  await expect(scenes.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' })).toContainText('Mục từ nguồn: Hình minh họa số 2');
  await scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(scenes.getByText('Đã áp dụng 2 kết quả Cảnh do AI tạo')).toBeVisible();
  await saved(page);

  await scenes.getByRole('button', { name: 'Sửa tiếp để xử lý nguồn' }).click();
  const before = await storedItems(page);
  await page.getByRole('button', { name: 'Gỡ nguồn khỏi Mục 3' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã gỡ nguồn khỏi Mục 3' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dữ kiện đã gắn vào Mục 3' })).toHaveCount(0); // no facts left and no refusal left to show
  await saved(page);
  const after = await storedItems(page);
  expect(after.items[2].refs).toEqual([]);
  expect(after.items[2].title).toBe(before.items[2].title);
  expect(after.items[1]).toEqual(before.items[1]); // Mục 2 keeps its source
  expect(after.items[1].refs).toHaveLength(1);
  expect(after.scenes).toEqual(before.scenes);
  await expect(page.getByRole('button', { name: 'Gỡ nguồn khỏi Mục 3' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
  const again = await requestScenes(page, ['Mục từ nguồn: Hình minh họa số 2']);
  expect(again.request.source_facts).toBeUndefined(); // a Mục with no source sends no fact
  expect(again.task.targets[0].rejected_items).toBeUndefined();
  await again.scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(again.scenes.getByText('Đã áp dụng 1 kết quả Cảnh do AI tạo')).toBeVisible(); // wait for the write itself, not for a "Đã lưu" that was already on screen
  await saved(page);
  expect((await storedItems(page)).scenes).toHaveLength(3);
});

test('khôi phục: gói sao lưu mang id mới gặp kho nguồn id cũ của owner khác: Mục bị từ chối nêu rõ, nhập lại đúng tệp, chấp nhận mã máy chủ, tạo lại Cảnh', async ({ page, browser }, testInfo) => {
  const source = await confirmedLessonFromSource(page, 'Khôi phục gói');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải bản sao lưu' }).first().click()]);
  const backup = path.join(os.tmpdir(), `khoi-phuc-${randomUUID()}.json`);
  await download.saveAs(backup);

  // A browser with nothing in it and a server owner that never saw this lesson; its server only holds the file under the id older stores used.
  const other = await browser.newContext({ baseURL: testInfo.project.use.baseURL, viewport: { width: 1440, height: 1000 } });
  try {
    const restored = await other.newPage();
    await restored.goto('/');
    await restored.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
    await restored.getByLabel('Nhập tệp sao lưu JSON').setInputFiles(backup);
    await expect(restored.getByRole('status').filter({ hasText: 'Đã nhập 1 Bài học' })).toBeVisible();
    await restored.getByRole('button', { name: 'Khôi phục gói' }).click();
    await expect(restored.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
    await allowRecovery(restored);

    const reimported = importedSource(restored);
    await restored.getByRole('region', { name: 'Nguồn tài liệu' }).getByLabel('Chọn tệp nguồn').setInputFiles(docxWithRepeatedPicture());
    const stored = (await (await reimported).json()).source;
    expect(stored.source_id).toBe(source.source_id); // the same file has the same id for every owner
    const older = asOlderStore(stored);

    const { scenes, task } = await requestScenes(restored);
    expect(task.targets[0].rejected_items.map(entry => entry.code)).toEqual(['fact_not_found', 'fact_not_found']);
    expect(task.targets[0].item_ids).toHaveLength(1);
    const group = scenes.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' });
    await expect(group.getByRole('listitem')).toHaveCount(2);
    await expect(group).toContainText('Dữ kiện không còn trong nguồn đã lưu');
    await scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
    await expect(scenes.getByText('Đã áp dụng 1 kết quả Cảnh do AI tạo')).toBeVisible();
    await saved(restored);

    await group.getByRole('button', { name: 'Sửa tiếp để xử lý nguồn' }).click();
    for (const number of [2, 3]) {
      const region = restored.getByRole('region', { name: `Dữ kiện đã gắn vào Mục ${number}` });
      await region.getByLabel(/^Cập nhật dữ kiện từ nguồn/).setInputFiles(docxWithRepeatedPicture());
      const row = region.getByRole('listitem', { name: /^Dữ kiện: / });
      await expect(row).toContainText('Cùng nội dung, máy chủ dùng mã khác');
      await expect(row).toContainText('Chữ cũ: ');
      await row.getByLabel('Chấp nhận chữ mới').check();
      await region.getByRole('button', { name: `Áp dụng lựa chọn cho Mục ${number}` }).click();
      await expect(restored.getByRole('status').filter({ hasText: `Đã cập nhật dữ kiện của Mục ${number}` })).toBeVisible();
      await saved(restored);
    }
    const kept = await storedItems(restored);
    expect(kept.items.slice(1).flatMap(item => item.refs.map(ref => [ref.source_id, older.unitIds.includes(ref.id)]))).toEqual([[older.legacy, true], [older.legacy, true]]);

    await restored.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
    await expect(restored.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
    const again = await requestScenes(restored, ['Mục từ nguồn: Hình minh họa số 1', 'Mục từ nguồn: Hình minh họa số 2']);
    expect(again.request.source_facts.map(fact => fact.source_id)).toEqual([older.legacy, older.legacy]);
    expect(again.task.targets[0].rejected_items).toBeUndefined();
    expect(again.task.targets[0].item_ids).toHaveLength(2);
    await again.scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
    await expect(again.scenes.getByText('Đã áp dụng 2 kết quả Cảnh do AI tạo')).toBeVisible();
    await saved(restored);
    expect((await storedItems(restored)).scenes).toHaveLength(3);
  } finally {
    await other.close();
    fs.rmSync(backup, { force: true });
  }
});

// W10 (B1): version 1 of the extractor read Word's x² as "x2". What it stored is rebuilt here exactly (the backend test reproduces version 1 by
// turning the new run reading off and gets the same strings). The older server took its own store as current, and the Dàn ý was built on it then:
// meta.json first keeps the running server's own number (so the Dàn ý is made exactly as it was then) and `serverUpgraded` turns it into
// extraction_version 1 afterwards, which is what the newer server finds (S5.1a: it never lets that text reach a model, the Dàn ý included).
const flattened = text => text.replace(/\$[\^_]\{([^}]*)\}\$/g, '$1');
const CURRENT = 3; // EXTRACTION_VERSION of the server under test (services/self_study/sources.py)
const serverUpgraded = (source, storedBy = 1) => {
  const file = path.join(storedFolder(source.source_id, source.original_asset_id), 'meta.json');
  const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(meta.response.units.map(unit => unit.text)).toEqual(['Cho hàm số y = x2 + 1.', 'Số hạng u1 = 3.']);
  expect(meta.extraction_version).toBe(CURRENT);
  meta.extraction_version = storedBy;
  fs.writeFileSync(file, JSON.stringify(meta));
};

async function servedByVersionOne(route) {
  const response = await route.fetch();
  const body = await response.json();
  expect(body.units.map(unit => unit.text)).toEqual(['Cho hàm số y = x$^{2}$ + 1.', 'Số hạng u$_{1}$ = 3.']); // what version 2 reads
  const file = path.join(storedFolder(body.source.source_id, body.source.original_asset_id), 'meta.json');
  const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const unit of [...meta.response.units, ...body.units]) unit.text = flattened(unit.text);
  fs.writeFileSync(file, JSON.stringify(meta)); // extraction_version stays the running server's own until `serverUpgraded`
  await route.fulfill({ response, json: body });
}

test('nguồn lưu bởi bản trích xuất 1 (x2) được trích xuất lại bằng bản 2: chữ cũ cạnh số mũ thật, chỉ ghi khi chấp nhận; Cảnh nhận chữ mới, Mục chưa cập nhật nêu lý do (W10)', async ({ page }) => {
  await page.route(/\/api\/v1\/self-study\/sources$/, servedByVersionOne, { times: 1 });
  serverUpgraded(await confirmedLessonFromSource(page, 'Số mũ sau khi trích xuất lại', docxWithScripts()));
  const before = await storedItems(page);
  expect(before.items.map(item => item.refs.map(ref => ref.text))).toEqual([[], ['Cho hàm số y = x2 + 1.'], ['Số hạng u1 = 3.']]);

  await page.getByRole('button', { name: 'Sửa tiếp' }).click();
  const region = page.getByRole('region', { name: 'Dữ kiện đã gắn vào Mục 2' });
  const reimported = importedSource(page);
  await region.getByLabel(/^Cập nhật dữ kiện từ nguồn/).setInputFiles(docxWithScripts()); // the same file again: the server extracts it with version 2
  const again = await (await reimported).json();
  expect(again.warnings).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^source_reextracted: Nguồn được trích xuất lại \\(bản 1 → ${CURRENT}\\)`))]));
  expect(again.units.map(unit => unit.unit_id)).toEqual(before.items.slice(1).map(item => item.refs[0].id)); // the same facts, by id
  const row = region.getByRole('listitem', { name: 'Dữ kiện: Cho hàm số y = x2 + 1.' });
  await expect(row).toContainText('Chữ cũ: Cho hàm số y = x2 + 1.');
  await expect(row).toContainText('Chữ mới: Cho hàm số y = x$^{2}$ + 1.');
  await expect(region.getByRole('button', { name: 'Áp dụng lựa chọn cho Mục 2' })).toBeDisabled(); // nothing is accepted for the person
  expect((await storedItems(page)).items).toEqual(before.items); // looking wrote nothing
  await row.getByLabel('Chấp nhận chữ mới').check();
  await region.getByRole('button', { name: 'Áp dụng lựa chọn cho Mục 2' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã cập nhật dữ kiện của Mục 2' })).toBeVisible();
  await saved(page);
  const after = await storedItems(page);
  expect(after.items[1].refs).toEqual([{ id: before.items[1].refs[0].id, source_id: before.items[1].refs[0].source_id, text: 'Cho hàm số y = x$^{2}$ + 1.' }]);
  expect(after.items[2]).toEqual(before.items[2]); // Mục 3 was not updated by the person, so it keeps the old text

  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
  await saved(page);
  const { scenes, task, request } = await requestScenes(page);
  expect(request.source_facts.map(fact => fact.text)).toEqual(['Cho hàm số y = x$^{2}$ + 1.', 'Số hạng u1 = 3.']); // what the browser sends
  expect(task.targets[0].source_facts.map(fact => fact.text)).toEqual(['Cho hàm số y = x$^{2}$ + 1.']); // what the server passes on to the model
  expect(task.targets[0].rejected_items).toEqual([expect.objectContaining({ code: 'fact_changed', item_id: request.item_ids[2], fact_id: before.items[2].refs[0].id, replacement_fact_id: before.items[2].refs[0].id })]);
  const refused = scenes.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' });
  await expect(refused).toContainText('Mục từ nguồn: Số hạng u1 = 3.');
  await expect(refused).toContainText('fact_changed');
  await expect(refused).not.toContainText('Mục từ nguồn: Cho hàm số');
});

// S5.1a (W10.1): the text of an older extraction never reaches a model, even when the person never imports the file again.
const storedMeta = source => JSON.parse(fs.readFileSync(path.join(storedFolder(source.source_id, source.original_asset_id), 'meta.json'), 'utf8'));
const filesOf = folder => Object.fromEntries(fs.readdirSync(folder, { recursive: true }).map(name => path.join(folder, name)).filter(file => fs.statSync(file).isFile())
  .map(file => [path.relative(folder, file), fs.readFileSync(file).toString('base64')]));

test('nguồn bản 1 chưa nhập lại: máy chủ tự trích xuất lại từ tệp gốc khi tạo Cảnh, Mục mang chữ x2 bị từ chối, chữ mới xem và chấp nhận được (S5.1a)', async ({ page }) => {
  await page.route(/\/api\/v1\/self-study\/sources$/, servedByVersionOne, { times: 1 });
  const source = await confirmedLessonFromSource(page, 'Nguồn bản 1 chưa nhập lại', docxWithScripts());
  serverUpgraded(source);

  const { scenes, task, request } = await requestScenes(page);
  expect(request.source_facts.map(fact => fact.text)).toEqual(['Cho hàm số y = x2 + 1.', 'Số hạng u1 = 3.']); // what the browser still holds
  expect(task.targets[0].source_facts).toEqual([]); // nothing of version 1 goes on to the model
  expect(task.targets[0].rejected_items.map(entry => [entry.item_id, entry.code])).toEqual([[request.item_ids[1], 'fact_changed'], [request.item_ids[2], 'fact_changed']]);
  const meta = storedMeta(source);
  expect(meta.extraction_version).toBe(CURRENT); // brought up to date from the original file the server keeps
  expect(meta.previous_extractions.map(entry => entry.version)).toEqual([1]);
  expect(meta.response.units.map(unit => unit.text)).toEqual(['Cho hàm số y = x$^{2}$ + 1.', 'Số hạng u$_{1}$ = 3.']);
  const refused = scenes.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' });
  await expect(refused).toContainText('Mục từ nguồn: Cho hàm số y = x2 + 1.');
  await expect(refused).toContainText('Mục từ nguồn: Số hạng u1 = 3.');
  await expect(refused).toContainText('Xem chữ cũ và chữ mới cạnh nhau');

  await refused.getByRole('button', { name: 'Sửa tiếp để xử lý nguồn' }).click();
  const region = page.getByRole('region', { name: 'Dữ kiện đã gắn vào Mục 2' });
  await region.getByLabel(/^Cập nhật dữ kiện từ nguồn/).setInputFiles(docxWithScripts());
  const row = region.getByRole('listitem', { name: 'Dữ kiện: Cho hàm số y = x2 + 1.' });
  await expect(row).toContainText('Chữ mới: Cho hàm số y = x$^{2}$ + 1.');
  await row.getByLabel('Chấp nhận chữ mới').check();
  await region.getByRole('button', { name: 'Áp dụng lựa chọn cho Mục 2' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã cập nhật dữ kiện của Mục 2' })).toBeVisible();
  await saved(page);
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
  await saved(page);
  const again = await requestScenes(page);
  expect(again.task.targets[0].source_facts.map(fact => fact.text)).toEqual(['Cho hàm số y = x$^{2}$ + 1.']);
  expect(again.task.targets[0].rejected_items.map(entry => entry.code)).toEqual(['fact_changed']); // Mục 3 was not updated by the person
});

test('nguồn bản 1 không trích xuất lại được (mất tệp gốc): Mục bị từ chối source_outdated với hướng xử lý, nguồn đã lưu không đổi một byte (S5.1a)', async ({ page }) => {
  await page.route(/\/api\/v1\/self-study\/sources$/, servedByVersionOne, { times: 1 });
  const source = await confirmedLessonFromSource(page, 'Nguồn bản 1 mất tệp gốc', docxWithScripts());
  serverUpgraded(source);
  const folder = storedFolder(source.source_id, source.original_asset_id);
  fs.rmSync(path.join(folder, 'assets', source.original_asset_id));
  const before = filesOf(folder);

  const { scenes, task } = await requestScenes(page);
  expect(task.targets[0].source_facts).toEqual([]);
  expect(task.targets[0].rejected_items.map(entry => entry.code)).toEqual(['source_outdated', 'source_outdated']);
  const refused = scenes.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' });
  await expect(refused).toContainText('source_outdated');
  await expect(refused).toContainText('còn ở bản trích xuất cũ');
  await expect(refused).toContainText('Chọn lại đúng tệp nguồn');
  expect(filesOf(folder)).toEqual(before); // meta.json, the snapshot and every asset: unchanged, nothing left behind
});

/** An outline task of another lesson takes the one worker for the test provider's delay (LESSONAI_SELF_STUDY_FAKE_DELAY=2 s), so a task created right after it waits in the queue. */
const holdTheWorker = page => page.evaluate(async () => (await fetch('/api/v1/self-study/tasks', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ targets: [{ kind: 'outline', lesson_id: crypto.randomUUID(), goals: ['Giữ hàng đợi'] }], initial_cap: 1, request_id: crypto.randomUUID() }),
})).status);

test('nguồn đổi khi tác vụ Cảnh đang chờ: bước đó dừng trước lượt gọi (source_changed), Retry không lặp mà nói cách tiếp tục; hủy, cập nhật nguồn, tạo lại thì chạy (S5.1a)', async ({ page }) => {
  const source = await confirmedLessonFromSource(page, 'Nguồn đổi khi đang chờ', docxWithScripts());
  const scenes = page.getByRole('region', { name: 'Cảnh học' });
  await scenes.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  expect(await holdTheWorker(page)).toBe(202);
  const created = createdTask(page);
  await scenes.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  expect((await (await created).json()).targets[0].rejected_items).toBeUndefined(); // accepted: the facts matched when it was created
  changeStoredText(source, 'Số hạng u$_{1}$ = 3.', 'Số hạng u$_{1}$ = 4.'); // ... and the source changes while the task waits

  const run = scenes.getByLabel('Tác vụ tạo Cảnh');
  await expect(run).toContainText('Đã tạm dừng — Dữ kiện nguồn lưu trong tác vụ không còn khớp nguồn trên máy chủ', { timeout: 15000 });
  await expect(run).toContainText('Lỗi (fact_changed)');
  await expect(run).toContainText('Cảnh: đã dùng 2 /'); // Mục 1 and 2 ran; the step of Mục 3 stopped before its call was reserved
  await run.getByRole('button', { name: 'Retry' }).click();
  await expect(scenes.getByRole('alert').filter({ hasText: 'không còn khớp nguồn đã lưu (fact_changed)' })).toContainText('Hủy tác vụ');
  await expect(run).toContainText('Đã tạm dừng'); // the refused retry changed nothing
  await run.getByRole('button', { name: 'Hủy tác vụ' }).click();
  await expect(run).toContainText('Đã hủy');

  await page.getByRole('button', { name: 'Sửa tiếp' }).click();
  const region = page.getByRole('region', { name: 'Dữ kiện đã gắn vào Mục 3' });
  await region.getByLabel(/^Cập nhật dữ kiện từ nguồn/).setInputFiles(docxWithScripts());
  const row = region.getByRole('listitem', { name: 'Dữ kiện: Số hạng u$_{1}$ = 3.' });
  await expect(row).toContainText('Chữ mới: Số hạng u$_{1}$ = 4.');
  await row.getByLabel('Chấp nhận chữ mới').check();
  await region.getByRole('button', { name: 'Áp dụng lựa chọn cho Mục 3' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã cập nhật dữ kiện của Mục 3' })).toBeVisible();
  await saved(page);
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
  await saved(page);
  const again = await requestScenes(page);
  expect(again.request.source_facts.map(fact => fact.text)).toEqual(['Cho hàm số y = x$^{2}$ + 1.', 'Số hạng u$_{1}$ = 4.']);
  expect(again.task.targets[0].rejected_items).toBeUndefined();
  await again.scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(again.scenes.getByText('Đã áp dụng 3 kết quả Cảnh do AI tạo')).toBeVisible();
});

// S5.1b (W10.2): version 3 reads Word styles. A source version 2 stored (it read the styled x² as "x2") is extracted again by the server itself on
// the first check: the old facts are refused, the person sees the new text and takes it through the UI. A figure with no text around it says so.
test('nguồn bản 2 (số mũ khai trong style Word bị đọc phẳng): máy chủ tự trích xuất lại bằng bản 3, dữ kiện cũ bị từ chối, phục hồi qua UI; hình không có chữ quanh hình nói rõ (S5.1b)', async ({ page }) => {
  await page.route(/\/api\/v1\/self-study\/sources$/, servedByVersionOne, { times: 1 }); // what version 2 read: the style was invisible to it
  const source = await confirmedLessonFromSource(page, 'Số mũ khai trong style', docxWithStyledScripts());
  serverUpgraded(source, 2);

  const { scenes, task, request } = await requestScenes(page);
  expect(request.source_facts.map(fact => fact.text)).toEqual(['Cho hàm số y = x2 + 1.', 'Số hạng u1 = 3.']);
  expect(task.targets[0].source_facts).toEqual([]); // nothing version 2 read goes on to the model
  expect(task.targets[0].rejected_items.map(entry => [entry.item_id, entry.code])).toEqual([[request.item_ids[1], 'fact_changed'], [request.item_ids[2], 'fact_changed']]);
  const meta = storedMeta(source);
  expect(meta.extraction_version).toBe(CURRENT);
  expect(meta.previous_extractions.map(entry => entry.version)).toEqual([2]);
  expect(meta.response.units.map(unit => unit.text)).toEqual(['Cho hàm số y = x$^{2}$ + 1.', 'Số hạng u$_{1}$ = 3.']);
  expect(meta.response.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/^source_reextracted: Nguồn được trích xuất lại \(bản 2 → 3\): 0 hình đã đối chiếu được giữ nguyên, 0 hình cần đối chiếu lại/)]));

  const refused = scenes.getByRole('group', { name: 'Mục chưa dựng Cảnh vì dữ kiện nguồn' });
  await refused.getByRole('button', { name: 'Sửa tiếp để xử lý nguồn' }).click();
  const region = page.getByRole('region', { name: 'Dữ kiện đã gắn vào Mục 2' });
  await region.getByLabel(/^Cập nhật dữ kiện từ nguồn/).setInputFiles(docxWithStyledScripts());
  const row = region.getByRole('listitem', { name: 'Dữ kiện: Cho hàm số y = x2 + 1.' });
  await expect(row).toContainText('Chữ cũ: Cho hàm số y = x2 + 1.');
  await expect(row).toContainText('Chữ mới: Cho hàm số y = x$^{2}$ + 1.');
  await row.getByLabel('Chấp nhận chữ mới').check();
  await region.getByRole('button', { name: 'Áp dụng lựa chọn cho Mục 2' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã cập nhật dữ kiện của Mục 2' })).toBeVisible();
  await saved(page);
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
  await saved(page);
  const again = await requestScenes(page);
  expect(again.task.targets[0].source_facts.map(fact => fact.text)).toEqual(['Cho hàm số y = x$^{2}$ + 1.']);
  expect(again.task.targets[0].rejected_items.map(entry => entry.code)).toEqual(['fact_changed']); // Mục 3 was not updated by the person
  await again.scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await saved(page);

  // The picture stands alone in its paragraph: no text around it. That is said where the person confirms its conditions and in its source view.
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(docxWithStyledScripts());
  const card = sources.getByLabel('Nguồn nguon-so-mu-kieu.docx').getByRole('listitem', { name: /^Hình / });
  const missing = 'Không trích được chữ quanh hình này. Thiếu chữ không có nghĩa là hình không có điều kiện';
  await expect(card).toContainText(missing);
  await card.getByRole('button', { name: /Mở nguồn gốc Hình/ }).click();
  await expect(card.getByRole('dialog')).toContainText(missing);
  await expect(card.getByRole('dialog')).not.toContainText('Đoạn quanh hình');
});
