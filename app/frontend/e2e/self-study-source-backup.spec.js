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
