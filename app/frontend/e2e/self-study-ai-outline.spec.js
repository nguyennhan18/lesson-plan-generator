import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';

// T05.2 #67: AI outline as a recoverable task, real browser + real backend, test provider (no model call).
async function openScreen(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
}

test('tạo Dàn ý bằng tác vụ: đóng trang giữa chừng, mở lại thấy đúng tác vụ, không gửi thêm yêu cầu tạo, áp dụng bản nháp', async ({ page }) => {
  const creates = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/self-study/tasks') creates.push(request.url());
  });

  await openScreen(page);
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Đạo hàm hàm hợp');
  await page.getByLabel('Mục tiêu (mỗi dòng một mục tiêu)').fill('Tính đạo hàm hàm hợp');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
  await allowRecovery(page);
  await expect(panel.getByText('Bạn chưa nhập kiến thức đầu vào')).toBeVisible();
  await panel.getByLabel('Giả định về người học (sửa được trước khi gửi)').fill('Kiến thức đầu vào: đã biết đạo hàm cơ bản');
  await panel.getByLabel('Thêm Mục kiểm tra nền tảng ngắn').check();
  await allowRecovery(page);
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
  await expect(panel.getByText('Dự kiến 1 lượt gọi AI. Hạn mức đề xuất: 2 lượt')).toBeVisible();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
  await expect(panel.getByLabel('Tác vụ tạo Dàn ý')).toBeVisible();
  await expect(panel.getByText(/Đang chờ|Đang chạy/).first()).toBeVisible();
  expect(creates).toHaveLength(1);

  await page.reload(); // the tab closes mid-run; the task keeps running on the server
  await openScreen(page);
  await page.getByRole('button', { name: 'Đạo hàm hàm hợp' }).click();
  await expect(panel.getByLabel('Tác vụ tạo Dàn ý')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' })).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText('Hoàn tất')).toBeVisible();
  await expect(panel.getByText('Đã dùng 1 / 2 lượt gọi')).toBeVisible();
  expect(creates).toHaveLength(1);

  await panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' }).click();
  await expect(panel.getByText('Đã áp dụng Dàn ý do AI tạo')).toBeVisible();
  await expect(page.getByLabel('Tiêu đề Mục 1')).toHaveValue('Kiểm tra nền tảng');
  await expect(page.getByLabel('Tiêu đề Mục 2')).toHaveValue('Mục: Tính đạo hàm hàm hợp');
  await expect(page.getByText('Dàn ý nháp', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.reload();
  await openScreen(page);
  await page.getByRole('button', { name: 'Đạo hàm hàm hợp' }).click();
  await expect(page.getByLabel('Tiêu đề Mục 2')).toHaveValue('Mục: Tính đạo hàm hàm hợp');
  await expect(panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Xem số lượt dự kiến' })).toBeVisible();
  expect(creates).toHaveLength(1);
});

test('hai trình duyệt khác nhau không thấy tác vụ của nhau', async ({ browser }) => {
  const make = async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await openScreen(page);
    await page.getByRole('button', { name: 'Bài học mới' }).click();
    await page.getByLabel('Tên Bài học').fill('Bài riêng');
    await page.getByRole('button', { name: 'Lưu', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
    await allowRecovery(page);
    await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
    await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
    await expect(panel.getByLabel('Tác vụ tạo Dàn ý')).toBeVisible();
    return { context, page, panel };
  };
  const a = await make();
  const b = await make();
  const listA = await a.page.evaluate(async () => (await (await fetch('/api/v1/self-study/tasks')).json()).items.length);
  const listB = await b.page.evaluate(async () => (await (await fetch('/api/v1/self-study/tasks')).json()).items.length);
  expect([listA, listB]).toEqual([1, 1]);
  await a.context.close();
  await b.context.close();
});
