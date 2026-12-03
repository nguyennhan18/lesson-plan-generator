import { test, expect } from '@playwright/test';

// T06 #68: scenes of a confirmed Dàn ý as a recoverable task, real browser + real backend, test provider.
async function confirmedLesson(page, title, items) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill(title);
  for (const [index, item] of items.entries()) {
    await page.getByRole('button', { name: 'Thêm Mục' }).click();
    await page.getByLabel(`Tiêu đề Mục ${index + 1}`).fill(item);
  }
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
}

test('tạo Cảnh cho từng Mục, sửa tay rồi tạo lại: bản sửa tay chỉ bị thay khi chọn rõ, ngân sách không trừ thêm', async ({ page }) => {
  const creates = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/self-study/tasks') creates.push(request.url());
  });
  await confirmedLesson(page, 'Cực trị hàm số', ['Điểm cực trị', 'Điều kiện đủ']);
  const panel = page.getByRole('region', { name: 'Cảnh học' });

  await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await expect(panel.getByText('Dự kiến 2 lượt gọi AI. Hạn mức đề xuất: 4 lượt')).toBeVisible();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await expect(panel.getByRole('button', { name: 'Áp dụng Cảnh AI' })).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText('Cảnh: đã dùng 2 / 4 lượt gọi')).toBeVisible();
  expect(creates).toHaveLength(1);

  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click();
  await expect(panel.getByText('Đã áp dụng 2 kết quả Cảnh do AI tạo')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Áp dụng Cảnh AI' })).toHaveCount(0);
  const first = panel.getByRole('listitem', { name: 'Cảnh Cảnh: Điểm cực trị' });
  await expect(first.getByText('Nguồn: AI tạo')).toBeVisible();
  await expect(panel.getByRole('listitem', { name: 'Cảnh Cảnh: Điều kiện đủ' })).toBeVisible();

  await first.getByLabel('Nội dung 1 của Cảnh Cảnh: Điểm cực trị').fill('Tôi tự viết lại');
  await expect(first.getByText('Đã sửa tay', { exact: true })).toBeVisible();
  await expect(first.getByText('Đã sửa tay, chưa kiểm lại.')).toBeVisible();

  await panel.getByRole('button', { name: 'Tạo lại Cảnh Cảnh: Điểm cực trị' }).click();
  await expect(panel.getByText('Dự kiến 1 lượt gọi AI')).toBeVisible();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await expect(panel.getByText('Cảnh: đã dùng 1 / 2 lượt gọi')).toBeVisible({ timeout: 15000 }); // a new task, its own budget
  await expect(panel.getByText('Cảnh này đã được sửa tay. Thay bằng bản AI?')).toBeVisible({ timeout: 15000 });
  await expect(panel.getByRole('listitem', { name: 'Cảnh Cảnh: Điều kiện đủ' })).toBeVisible(); // the other Mục's scene is untouched
  await expect(first.getByLabel('Nội dung 1 của Cảnh Cảnh: Điểm cực trị')).toHaveValue('Tôi tự viết lại');

  await panel.getByRole('button', { name: 'Thay cả Cảnh đã sửa tay' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click();
  await expect(panel.getByText('Đã áp dụng 1 kết quả Cảnh do AI tạo')).toBeVisible();
  await expect(panel.getByLabel('Nội dung 1 của Cảnh Cảnh: Điểm cực trị')).toHaveValue('Điểm cực trị');
  expect(creates).toHaveLength(2);
});

test('đóng trang và mở lại: Cảnh đã lưu còn nguyên, tác vụ cũ không đòi áp dụng lại', async ({ page }) => {
  await confirmedLesson(page, 'Tích phân', ['Nguyên hàm']);
  const panel = page.getByRole('region', { name: 'Cảnh học' });
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(panel.getByRole('listitem', { name: 'Cảnh Cảnh: Nguyên hàm' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible(); // applying stored the scenes

  await page.reload();
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Tích phân' }).click();
  const again = page.getByRole('region', { name: 'Cảnh học' });
  await expect(again.getByRole('listitem', { name: 'Cảnh Cảnh: Nguyên hàm' })).toBeVisible();
  await expect(again.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' })).toBeVisible();
  await expect(again.getByRole('button', { name: 'Áp dụng Cảnh AI' })).toHaveCount(0);
});
