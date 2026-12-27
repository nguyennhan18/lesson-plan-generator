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

test('phạm vi theo Khóa học (#74): toàn khóa chạy đúng thứ tự khóa, Bài học ngoài khóa không bị đưa vào tác vụ', async ({ page }) => {
  await confirmedLesson(page, 'Bài một', ['Mục một']);
  await confirmedLesson(page, 'Bài hai', ['Mục hai']);
  await confirmedLesson(page, 'Bài ba', ['Mục ba']);
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();

  const courses = page.getByRole('region', { name: 'Khóa học', exact: true });
  await courses.getByLabel('Tên Khóa học mới').fill('Khóa ba-một');
  await courses.getByRole('button', { name: 'Tạo Khóa học' }).click();
  const group = courses.getByRole('group', { name: 'Khóa học Khóa ba-một' });
  await group.getByLabel('Thêm Bài học vào Khóa ba-một').selectOption({ label: 'Bài ba' });
  await expect(group.getByRole('listitem')).toHaveCount(1); // saved and reloaded before the next change
  await group.getByLabel('Thêm Bài học vào Khóa ba-một').selectOption({ label: 'Bài một' });
  await expect(group.getByRole('listitem')).toHaveText([/^Bài ba/, /^Bài một/]); // each row also lists the other lessons as choices, so anchor on its own name

  const run = page.getByRole('region', { name: 'Tạo Cảnh nhiều Bài học' });
  await allowRecovery(page);
  await run.getByLabel('Phạm vi').selectOption({ label: 'Khóa học: Khóa ba-một' });
  await expect(run.getByRole('group', { name: /Bài học của Khóa học Khóa ba-một/ })).not.toContainText('Bài hai');
  await run.getByRole('button', { name: 'Chọn toàn Khóa học' }).click();
  await run.getByRole('button', { name: /^Xem số lượt dự kiến/ }).click();
  await expect(run.getByText(/Dự kiến 2 lượt gọi AI cho 2 Bài học/)).toBeVisible();
  await run.getByRole('button', { name: /^Xác nhận và tạo Cảnh cho các Bài học/ }).click();

  const task = run.getByLabel('Tác vụ nhiều Bài học');
  await expect(task.getByText('Cả lượt: đã dùng 2 /', { exact: false })).toBeVisible({ timeout: 20000 });
  await expect(task.getByText('Bài ba: 1/1 Mục xong')).toBeVisible({ timeout: 20000 });
  await expect(task.getByText('Bài một: 1/1 Mục xong')).toBeVisible({ timeout: 20000 });
  await expect(task.getByRole('listitem')).toHaveText([/^Bài ba/, /^Bài một/]); // thứ tự của khóa, không phải thứ tự tạo bài
  await expect(task).not.toContainText('Bài hai');
});

test('bài tiên quyết trong Khóa học (US5): đặt và gỡ được, bài tạo thành vòng không chọn được, xếp sai thứ tự thì nhắc, tải lại vẫn còn', async ({ page }) => {
  for (const title of ['Bài một', 'Bài hai', 'Bài ba']) await confirmedLesson(page, title, ['Mục']);
  const openCourses = async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  };
  await openCourses();
  const courses = page.getByRole('region', { name: 'Khóa học', exact: true });
  await courses.getByLabel('Tên Khóa học mới').fill('Khóa K');
  await courses.getByRole('button', { name: 'Tạo Khóa học' }).click();
  const group = courses.getByRole('group', { name: 'Khóa học Khóa K' });
  const rows = group.getByRole('listitem');
  const row = title => rows.filter({ hasText: new RegExp(`^${title}`) });
  const add = title => group.getByLabel(`Thêm bài tiên quyết cho ${title} trong Khóa K`);

  await group.getByLabel('Thêm Bài học vào Khóa K').selectOption({ label: 'Bài một' });
  await expect(rows).toHaveCount(1);
  await expect(add('Bài một')).toHaveCount(0); // one lesson: nothing to choose from
  for (const [index, title] of ['Bài hai', 'Bài ba'].entries()) {
    await group.getByLabel('Thêm Bài học vào Khóa K').selectOption({ label: title });
    await expect(rows).toHaveCount(index + 2);
  }

  await add('Bài hai').selectOption({ label: 'Bài một' });
  await expect(row('Bài hai')).toContainText('Bài tiên quyết: Bài một');
  await add('Bài ba').selectOption({ label: 'Bài hai' });
  await expect(row('Bài ba')).toContainText('Bài tiên quyết: Bài hai');
  await expect(row('Bài một')).not.toContainText('Bài tiên quyết:');
  await expect(add('Bài một').getByRole('option', { name: 'Bài hai (đang cần học sau bài này)' })).toBeDisabled();
  await expect(add('Bài một').getByRole('option', { name: 'Bài ba (đang cần học sau bài này)' })).toBeDisabled(); // through Bài hai

  const wrongOrder = row('Bài ba').getByText('Thứ tự chưa khớp: «Bài hai» cần học trước nhưng đang xếp sau bài này.');
  await expect(wrongOrder).toHaveCount(0);
  await group.getByRole('button', { name: 'Đưa Bài ba lên trong Khóa K' }).click();
  await expect(wrongOrder).toBeVisible();

  await openCourses(); // everything above was saved as it was made
  await expect(rows).toHaveText([/^Bài một/, /^Bài ba/, /^Bài hai/]);
  await expect(row('Bài hai')).toContainText('Bài tiên quyết: Bài một');
  await expect(wrongOrder).toBeVisible();
  await group.getByRole('button', { name: 'Đưa Bài ba xuống trong Khóa K' }).click();
  await expect(wrongOrder).toHaveCount(0);

  await group.getByRole('button', { name: 'Gỡ Bài hai khỏi bài tiên quyết của Bài ba trong Khóa K' }).click();
  await expect(row('Bài ba')).not.toContainText('Bài tiên quyết:');
  await expect(add('Bài một').getByRole('option', { name: 'Bài ba', exact: true })).toBeEnabled();
  await group.getByRole('button', { name: 'Bỏ Bài một khỏi Khóa K' }).click();
  await expect(rows).toHaveText([/^Bài hai/, /^Bài ba/]);
  await expect(row('Bài hai')).not.toContainText('Bài tiên quyết:'); // the link goes with the lesson
});
