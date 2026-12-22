import { test, expect } from '@playwright/test';

// T04 #66: soạn, xác nhận, lưu và mở lại một Dàn ý tự học trong trình duyệt thật, chưa gọi AI.
async function openScreen(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await expect(page.getByRole('heading', { name: 'Bài học tự học' })).toBeVisible();
}

test('soạn Dàn ý, xác nhận, tải lại trang rồi mở lại đúng thứ tự và trạng thái', async ({ page }) => {
  await openScreen(page);
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Đạo hàm hàm hợp');
  for (const title of ['Khái niệm', 'Quy tắc dây chuyền', 'Luyện tập']) {
    await page.getByRole('button', { name: 'Thêm Mục' }).click();
    const index = await page.getByRole('listitem', { name: /^Mục \d+$/ }).count();
    await page.getByLabel(`Tiêu đề Mục ${index}`).fill(title);
  }
  await page.getByLabel('Các ý của Mục 1 (mỗi dòng một ý)').fill('Hàm $f(g(x))$\n\nVí dụ mở đầu');
  await page.getByRole('button', { name: 'Đưa Mục 3 lên' }).click();
  await expect(page.getByLabel('Tiêu đề Mục 2')).toHaveValue('Luyện tập');

  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Tiêu đề Mục 1')).toBeDisabled();

  await page.reload();
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await expect(page.getByText('3 Mục · Dàn ý đã xác nhận')).toBeVisible();
  await page.getByRole('button', { name: 'Đạo hàm hàm hợp' }).click();
  await expect(page.getByLabel('Tiêu đề Mục 1')).toHaveValue('Khái niệm');
  await expect(page.getByLabel('Tiêu đề Mục 2')).toHaveValue('Luyện tập');
  await expect(page.getByLabel('Tiêu đề Mục 3')).toHaveValue('Quy tắc dây chuyền');
  await expect(page.getByLabel('Các ý của Mục 1 (mỗi dòng một ý)')).toHaveValue('Hàm $f(g(x))$\nVí dụ mở đầu');

  await page.getByRole('button', { name: 'Sửa tiếp' }).click();
  await expect(page.getByLabel('Tiêu đề Mục 1')).toBeEnabled();
  await expect(page.getByText('Dàn ý nháp', { exact: true })).toBeVisible();
});

test('hai tab cùng sửa một Bài học: tab lưu sau thấy cảnh báo rõ, giữ Bản soạn và cho tải sao lưu', async ({ context }) => {
  const first = await context.newPage();
  await openScreen(first);
  await first.getByRole('button', { name: 'Bài học mới' }).click();
  await first.getByLabel('Tên Bài học').fill('Bài hai tab');
  await first.getByRole('button', { name: 'Thêm Mục' }).click();
  await first.getByLabel('Tiêu đề Mục 1').fill('Mục gốc');
  await first.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(first.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  const second = await context.newPage();
  await openScreen(second);
  await second.getByRole('button', { name: 'Bài hai tab' }).click();
  await second.getByLabel('Tiêu đề Mục 1').fill('Tab hai sửa');
  await second.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(second.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await first.getByLabel('Tiêu đề Mục 1').fill('Tab một sửa muộn');
  await first.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(first.getByRole('alert')).toContainText('đã được sửa ở tab khác');
  await expect(first.getByRole('status').filter({ hasText: 'Chưa lưu' })).toBeVisible();
  await expect(first.getByLabel('Tiêu đề Mục 1')).toHaveValue('Tab một sửa muộn');
  const download = first.waitForEvent('download');
  await first.getByRole('alert').getByRole('button', { name: 'Tải bản sao lưu' }).click();
  expect((await download).suggestedFilename()).toMatch(/^dan-y-tu-hoc-.*\.json$/);
});
