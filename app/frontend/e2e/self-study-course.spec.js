import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';

// T12 #74: one run over several Bài học shares one cap and checkpoint; real browser, real backend, test provider.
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

test('nhiều Bài học dùng chung hạn mức: chạm trần thì dừng và nêu bài/Mục chưa tạo, cấp thêm rồi hoàn tất, mỗi kết quả vào đúng bài', async ({ page }) => {
  await confirmedLesson(page, 'Bài một', ['Mục một']);
  await confirmedLesson(page, 'Bài hai', ['Mục hai A', 'Mục hai B']);
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  const course = page.getByRole('region', { name: 'Tạo Cảnh nhiều Bài học' });
  await expect(course).toBeVisible();
  await allowRecovery(page);
  await course.getByRole('button', { name: 'Chọn tất cả' }).click();
  await allowRecovery(page);
  await course.getByRole('button', { name: /^Xem số lượt dự kiến/ }).click();
  await expect(course.getByText(/Dự kiến 3 lượt gọi AI cho 2 Bài học/)).toBeVisible();
  await course.getByLabel('Hạn mức lượt gọi cả lượt').fill('2');
  await course.getByRole('button', { name: /^Xác nhận và tạo Cảnh cho các Bài học/ }).click();

  const task = course.getByLabel('Tác vụ nhiều Bài học');
  await expect(task.getByText('Cả lượt: đã dùng 2 / 2 lượt gọi')).toBeVisible({ timeout: 20000 });
  await expect(task.getByText(/^Chưa tạo: Bài một \(Mục một\)/)).toBeVisible(); // nêu đúng bài và Mục chưa tạo
  await expect(task.getByText('Bài hai: 2/2 Mục xong')).toBeVisible(); // danh sách theo tên: Bài hai chạy trước, đã xong trọn vẹn
  await expect(task.getByText('Bài một: 0/1 Mục xong')).toBeVisible();
  await task.getByRole('button', { name: 'Retry' }).click();
  await expect(task.getByText('Cả lượt: đã dùng 2 / 2 lượt gọi')).toBeVisible(); // Retry không tự cấp lượt và không chạy thêm

  await page.reload(); // đóng/mở lại trình duyệt: tác vụ, bài đã xong và phần chưa tạo vẫn còn trên máy chủ
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await expect(course.getByText('Bài hai: 2/2 Mục xong')).toBeVisible();
  await expect(course.getByText(/^Chưa tạo: Bài một \(Mục một\)/)).toBeVisible();
  await task.getByLabel('Số lượt cấp thêm cho cả lượt').fill('1');
  await task.getByRole('button', { name: 'Cấp thêm lượt' }).click();
  await task.getByRole('button', { name: 'Retry' }).click();
  await expect(task.getByText('Bài một: 1/1 Mục xong')).toBeVisible({ timeout: 20000 });
  await expect(task.getByText('Cả lượt: đã dùng 3 / 3 lượt gọi')).toBeVisible();

  await task.getByRole('button', { name: 'Áp dụng Cảnh AI cho các Bài học' }).click();
  await expect(course.getByText(/Đã áp dụng 3 kết quả Cảnh do AI tạo/)).toBeVisible();

  await page.getByRole('button', { name: 'Bài hai', exact: true }).click();
  const scenes = page.getByRole('region', { name: 'Cảnh học' });
  await expect(scenes.getByLabel('Cảnh của Mục hai A')).not.toContainText('Chưa có Cảnh');
  await expect(scenes.getByLabel('Cảnh của Mục hai B')).not.toContainText('Chưa có Cảnh');
  await expect(scenes.getByLabel('Cảnh của Mục một')).toHaveCount(0); // kết quả của bài khác không lẫn vào đây
  await expect(scenes.getByRole('listitem', { name: /^Cảnh / })).toHaveCount(2); // đúng 2 Cảnh, không thêm Cảnh của Bài một
});
