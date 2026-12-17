import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { allowRecovery } from './recovery.js';
import { pptxWithChart } from './sourceFiles.js';

// #84: the backup carries the source a lesson cites, so the picture, the page and the original open on a browser whose server no
// longer has them. Real backend and browser, no LLM (test provider); the file is synthetic.
async function openScreen(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
}

async function lessonCitingASource(page) {
  await openScreen(page);
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Đồ thị hàm bậc hai');
  await page.getByRole('button', { name: 'Thêm Mục' }).click();
  await page.getByLabel('Tiêu đề Mục 1').fill('Đọc đồ thị');
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  const scenes = page.getByRole('region', { name: 'Cảnh học' });
  await allowRecovery(page);
  await scenes.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await scenes.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(scenes.getByText('Đã áp dụng 1 kết quả Cảnh do AI tạo')).toBeVisible();

  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(pptxWithChart());
  const card = sources.getByLabel('Nguồn nguon-do-thi.pptx').getByRole('listitem', { name: /^Hình / }).first();
  await expect(card).toBeVisible();
  await card.getByRole('checkbox', { name: /Tôi đã đối chiếu với nguồn gốc/ }).check();
  await card.getByRole('button', { name: /^Xác nhận Hình/ }).click();
  await expect(card.getByText('Đã đối chiếu')).toBeVisible();
  await card.getByLabel(/^Gắn Hình .* vào Cảnh/).selectOption({ index: 1 });
  await card.getByRole('button', { name: /^Gắn hình/ }).click();
  await expect(scenes.getByRole('figure', { name: 'Hình từ nguồn nguon-do-thi.pptx' })).toBeVisible();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
}

async function fullBackup(page) {
  await page.getByRole('button', { name: 'Danh sách' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải sao lưu đầy đủ' }).click()]);
  return JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
}

async function openInFreshBrowser(browser, backup, noServerAssets = true) {
  const context = await browser.newContext();
  const page = await context.newPage();
  if (noServerAssets) await page.route('**/api/v1/self-study/sources/*/assets/*', route => route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":{"code":"asset_not_found"}}' }));
  await openScreen(page);
  await page.getByLabel('Nhập tệp sao lưu JSON').setInputFiles({ name: 'sao-luu.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  return { context, page };
}

async function figureInLearn(page) {
  await page.getByRole('button', { name: 'Đồ thị hàm bậc hai' }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  const figure = learn.getByRole('figure', { name: 'Hình từ nguồn nguon-do-thi.pptx' });
  while (!(await figure.isVisible())) await learn.getByRole('button', { name: 'Tiếp' }).click();
  return figure;
}

test('sao lưu mang nguồn: trình duyệt mới, máy chủ không còn tệp nguồn, vẫn mở đúng hình, trang và tệp gốc', async ({ page, browser }) => {
  await lessonCitingASource(page);
  const backup = await fullBackup(page);
  expect(backup.sources).toHaveLength(1);
  expect(backup.sources[0]).toMatchObject({ display_name: 'nguon-do-thi.pptx', format: 'pptx' });
  const ids = backup.assets.map(asset => asset.asset_id);
  expect(ids).toEqual(expect.arrayContaining([backup.sources[0].original_asset_id]));
  expect(backup.assets.every(asset => asset.source_id === backup.sources[0].source_id && /^[0-9a-f]{64}$/.test(asset.sha256))).toBe(true);

  const { context, page: fresh } = await openInFreshBrowser(browser, backup);
  await expect(fresh.getByText(/nguồn tài liệu: 1 được thêm, 0 không đổi/)).toBeVisible();
  const figure = await figureInLearn(fresh);
  await expect(figure.getByRole('img')).toBeVisible();
  await expect.poll(() => figure.getByRole('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0); // bản sao trong trình duyệt, máy chủ trả 404
  await figure.getByRole('button', { name: 'Mở nguồn gốc' }).click();
  const viewer = figure.getByRole('dialog');
  await expect(viewer).toContainText('Slide 2');
  await expect.poll(() => viewer.getByRole('img').first().evaluate(image => image.naturalWidth)).toBeGreaterThan(0); // trang gốc
  await expect(viewer.getByRole('link', { name: 'Tải tệp gốc' })).toHaveAttribute('download', 'nguon-do-thi.pptx');
  await expect(viewer.getByText('bản sao lưu trên máy này')).toBeVisible();
  await context.close();
});

test('sao lưu không kèm nguồn (gói cũ): Bài học vẫn nhập, nguồn thiếu được báo rõ và hình không mở được thì nói rõ vì sao, không có ảnh giả', async ({ page, browser }) => {
  await lessonCitingASource(page);
  const backup = await fullBackup(page);
  const old = { ...backup, sources: [], assets: [] };
  delete old.sources; delete old.assets;

  const { context, page: fresh } = await openInFreshBrowser(browser, old);
  await expect(fresh.getByText(/Đã nhập 1 Bài học/)).toBeVisible();
  await expect(fresh.getByText(/nguon-do-thi\.pptx/).first()).toBeVisible();
  await expect(fresh.getByText(/chưa mở được bản gốc\/trang\/vùng cắt/)).toBeVisible();
  const figure = await figureInLearn(fresh);
  await expect(figure.getByRole('alert')).toContainText('Nhập lại đúng tệp nguồn');
  await expect(figure.getByRole('img')).toHaveCount(0);
  await context.close();
});

test('gói bị sửa byte hoặc hash bị từ chối: không có Bài học nào được ghi', async ({ page, browser }) => {
  await lessonCitingASource(page);
  const backup = await fullBackup(page);
  const bad = structuredClone(backup);
  bad.assets[0].sha256 = 'f'.repeat(64);

  const { context, page: fresh } = await openInFreshBrowser(browser, bad);
  await expect(fresh.getByRole('alert')).toContainText(/hash/i);
  await expect(fresh.getByRole('button', { name: 'Đồ thị hàm bậc hai' })).toHaveCount(0);
  await context.close();
});

// #97: the list screen reads the saved lessons when it opens, and that read must not wipe the refusal of an import that finished
// first. The order is forced, not raced: another connection holds the database at version 1, so the screen's first read waits
// (the app opens version 3), the tampered pack is imported while it waits, and only then is the first read let through.
test('gói bị từ chối khi lượt đọc đầu của màn hình danh sách còn chờ: lượt đọc xong không xoá cảnh báo (#97)', async ({ page, browser }) => {
  await lessonCitingASource(page);
  const backup = await fullBackup(page);
  const bad = structuredClone(backup);
  bad.assets[0].sha256 = 'f'.repeat(64);

  const context = await browser.newContext();
  const fresh = await context.newPage();
  await fresh.route('**/api/v1/self-study/sources/*/assets/*', route => route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":{"code":"asset_not_found"}}' }));
  await fresh.goto('/');
  await fresh.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('lessonai-self-study', 1);
    request.onsuccess = () => { window.__hold = request.result; resolve(); };
    request.onerror = () => reject(request.error);
  }));
  await fresh.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await expect(fresh.getByText('Đang đọc các Bài học đã lưu…')).toBeVisible(); // the first read is waiting
  await fresh.getByLabel('Nhập tệp sao lưu JSON').setInputFiles({ name: 'sao-luu.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
  await expect(fresh.getByRole('alert')).toContainText(/hash/i); // the import refused the pack and said so
  await fresh.evaluate(() => window.__hold.close()); // the first read now finishes
  await expect(fresh.getByText('Chưa có Bài học tự học nào trên máy này.')).toBeVisible();
  await expect(fresh.getByRole('alert')).toContainText(/hash/i); // the refusal is still on screen, and nothing was written
  await expect(fresh.getByRole('button', { name: 'Đồ thị hàm bậc hai' })).toHaveCount(0);
  await context.close();
});

// ---- W11 (R2): a backup that cannot carry every cited source asks first, and the file is written only after the user says yes ----

const MiB = 1024 * 1024;

/** Change the copies of the cited sources kept in this browser, as a profile that lost them or holds a huge one would look. */
async function editStoredSources(page, how) {
  await page.evaluate(async how => {
    const db = await new Promise((resolve, reject) => { const open = indexedDB.open('lessonai-self-study'); open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error); });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('source_assets', 'readwrite');
      const store = tx.objectStore('source_assets');
      const all = store.getAll();
      all.onsuccess = () => {
        for (const row of all.result) {
          if (how === 'drop') store.delete(row.source_id);
          else { row.assets.push({ asset_id: 'enormous', media_type: 'image/png', sha256: '0'.repeat(64), bytes: new Uint8Array(25 * 1024 * 1024) }); store.put(row); }
        }
      };
      tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, how);
}

const downloadsOf = page => { const seen = []; page.on('download', download => seen.push(download)); return seen; };

for (const [how, name, reason] of [['drop', 'không còn bản sao trên máy', /chưa có bản sao trên máy này/], ['enormous', 'nguồn vượt 24 MiB', /vượt trần dung lượng.*24 MiB.*48 MiB/]]) {
  test(`tải sao lưu đầy đủ khi ${name}: hộp thoại nêu nguồn và lý do; hủy thì không có tệp nào; đồng ý thì tệp được ghi, không kèm nguồn đó`, async ({ page }) => {
    await lessonCitingASource(page);
    await page.getByRole('button', { name: 'Danh sách' }).click();
    await editStoredSources(page, how);
    const downloads = downloadsOf(page);

    await page.getByRole('button', { name: 'Tải sao lưu đầy đủ' }).click();
    const dialog = page.getByRole('dialog', { name: 'Bản sao lưu chưa đầy đủ' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('nguon-do-thi.pptx');
    await expect(dialog).toContainText(reason);
    expect(downloads).toHaveLength(0); // asked first, nothing written yet

    await dialog.getByRole('button', { name: 'Hủy, không tải' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Đã hủy, chưa tải tệp nào.')).toBeVisible();
    expect(downloads).toHaveLength(0);

    await page.getByRole('button', { name: 'Tải sao lưu đầy đủ' }).click();
    await expect(dialog).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Vẫn tải bản sao lưu không đầy đủ' }).click()]);
    const backup = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    expect(backup.lessons).toHaveLength(1);
    expect(backup.sources).toEqual([]);
    expect(backup.assets).toEqual([]);
    await expect(page.getByText(/Đã tải bản sao lưu\. 1 nguồn tài liệu/)).toBeVisible();
  });
}

test('Escape trên hộp thoại xác nhận là hủy: không có tệp nào được ghi', async ({ page }) => {
  await lessonCitingASource(page);
  await page.getByRole('button', { name: 'Danh sách' }).click();
  await editStoredSources(page, 'drop');
  const downloads = downloadsOf(page);
  await page.getByRole('button', { name: 'Tải sao lưu đầy đủ' }).click();
  const dialog = page.getByRole('dialog', { name: 'Bản sao lưu chưa đầy đủ' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Đã hủy, chưa tải tệp nào.')).toBeVisible();
  expect(downloads).toHaveLength(0);
});

test('tải bản sao lưu của một Bài học đang mở cũng hỏi trước khi ghi tệp thiếu nguồn; hủy thì không có tệp nào', async ({ page }) => {
  await lessonCitingASource(page);
  await editStoredSources(page, 'enormous');
  const downloads = downloadsOf(page);
  await page.getByRole('button', { name: 'Tải bản sao lưu' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Bản sao lưu chưa đầy đủ' });
  await expect(dialog).toContainText('nguon-do-thi.pptx');
  await dialog.getByRole('button', { name: 'Hủy, không tải' }).click();
  await expect(page.getByText('Đã hủy, chưa tải tệp nào.')).toBeVisible();
  expect(downloads).toHaveLength(0);

  await page.getByRole('button', { name: 'Tải bản sao lưu' }).first().click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Vẫn tải bản sao lưu không đầy đủ' }).click()]);
  expect(JSON.parse(fs.readFileSync(await download.path(), 'utf8')).sources).toEqual([]);
});

test('bản sao lưu đủ nguồn thì tải ngay, không hỏi', async ({ page }) => {
  await lessonCitingASource(page);
  await page.getByRole('button', { name: 'Danh sách' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải sao lưu đầy đủ' }).click()]);
  expect(JSON.parse(fs.readFileSync(await download.path(), 'utf8')).sources).toHaveLength(1);
  await expect(page.getByRole('dialog', { name: 'Bản sao lưu chưa đầy đủ' })).toBeHidden();
});

// FF2 (F2): a pack with a source over the ceilings is not lost whole. Nothing is written until the person answers in the app: Hủy and Escape
// write nothing, "Nhập phần còn lại" takes the lessons and leaves the over-sized source out, said by name. The ceilings are the same.
const importFile = (page, backup) => page.getByLabel('Nhập tệp sao lưu JSON').setInputFiles({ name: 'sao-luu.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });

test('nhập gói có nguồn vượt trần: hộp thoại nêu nguồn bị bỏ, chưa ghi gì; Escape và Hủy không ghi gì; đồng ý nhập Bài học và bỏ nguồn đó, nói rõ trong thông báo', async ({ page, browser }) => {
  await lessonCitingASource(page);
  const backup = await fullBackup(page);
  const huge = structuredClone(backup);
  huge.assets[0].data_base64 = Buffer.alloc(25 * MiB).toString('base64');

  const { context, page: fresh } = await openInFreshBrowser(browser, huge);
  const dialog = fresh.getByRole('dialog', { name: 'Tệp sao lưu có nguồn vượt trần' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('nguon-do-thi.pptx');
  await expect(dialog).toContainText(/24 MiB.*48 MiB/);
  await expect(dialog).toContainText('không được đọc hay kiểm hash');
  await expect(fresh.getByRole('button', { name: 'Đồ thị hàm bậc hai' })).toHaveCount(0); // nothing is written while the dialog waits

  await fresh.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(fresh.getByRole('button', { name: 'Đồ thị hàm bậc hai' })).toHaveCount(0);

  await importFile(fresh, huge);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Hủy, không nhập' }).click();
  await expect(dialog).toBeHidden();
  await expect(fresh.getByRole('status')).toContainText('Đã hủy, chưa nhập gì');
  await expect(fresh.getByRole('button', { name: 'Đồ thị hàm bậc hai' })).toHaveCount(0);

  await importFile(fresh, huge);
  await dialog.getByRole('button', { name: 'Nhập phần còn lại, bỏ các nguồn này' }).click();
  await expect(dialog).toBeHidden();
  await expect(fresh.getByRole('button', { name: 'Đồ thị hàm bậc hai' })).toBeVisible();
  const notice = fresh.getByRole('status').filter({ hasText: 'Đã nhập 1 Bài học' });
  await expect(notice).toContainText(/1 nguồn bị bỏ vì vượt trần dung lượng.*nguon-do-thi\.pptx \(25,\d MiB\)/);
  await expect(notice).not.toContainText('chưa có (đủ)'); // said once, as left out, not again as missing
  await context.close();
});

test('nhập gói có nguồn vượt trần và hỏng ở chỗ khác (hash Bài học trích không khớp): hộp thoại vẫn hỏi trước, đồng ý rồi vẫn bị từ chối cả gói, không ghi gì', async ({ page, browser }) => {
  await lessonCitingASource(page);
  const backup = await fullBackup(page);
  const bad = structuredClone(backup);
  bad.assets[0].data_base64 = Buffer.alloc(25 * MiB).toString('base64');
  bad.sources[0].content_sha256 = 'e'.repeat(64);

  const { context, page: fresh } = await openInFreshBrowser(browser, bad);
  await expect(fresh.getByRole('dialog', { name: 'Tệp sao lưu có nguồn vượt trần' })).toBeVisible(); // asked first: the pack is over the ceilings
  await fresh.getByRole('dialog', { name: 'Tệp sao lưu có nguồn vượt trần' }).getByRole('button', { name: 'Nhập phần còn lại, bỏ các nguồn này' }).click();
  await expect(fresh.getByRole('alert')).toContainText(/hash|khác tệp/i); // and the check of what the file says still refuses it whole
  await expect(fresh.getByRole('button', { name: 'Đồ thị hàm bậc hai' })).toHaveCount(0);
  await context.close();
});
