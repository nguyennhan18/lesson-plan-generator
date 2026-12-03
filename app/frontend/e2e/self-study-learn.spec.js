import { test, expect } from '@playwright/test';

// T07 #69, ca "Tự tạo và học": Dàn ý đã xác nhận → Cảnh → Learn toàn màn hình, gợi ý/lời giải/câu tương đương,
// về workspace rồi mở tiếp đúng bước, và còn nguyên sau khi tải lại trang. Backend thật, provider thử nghiệm.
async function lessonWithScenes(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Khảo sát hàm số');
  await page.getByRole('button', { name: 'Thêm Mục' }).click();
  await page.getByLabel('Tiêu đề Mục 1').fill('Sự biến thiên');
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  const panel = page.getByRole('region', { name: 'Cảnh học' });
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(panel.getByText('Đã áp dụng 1 kết quả Cảnh do AI tạo')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
}

test('Tự tạo và học: gợi ý từng mức, lời giải, câu tương đương, về workspace rồi mở tiếp đúng bước', async ({ page }) => {
  await lessonWithScenes(page);
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText('Phần 1/1')).toBeVisible();
  await expect(learn.getByText('Bước 1/2')).toBeVisible();
  await expect(learn.getByText('Do AI tạo, chưa được giáo viên xác nhận')).toBeVisible();

  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByText('Bước 2/2')).toBeVisible();
  const quiz = learn.getByRole('region', { name: 'Câu hỏi' });
  await expect(learn.getByRole('region', { name: 'Câu kiểm tra lại' })).toHaveCount(0); // chưa xem lời giải câu gốc
  await expect(quiz.getByRole('button', { name: 'Mở gợi ý 2' })).toHaveCount(0); // chỉ mở từng mức, từ mức đầu
  await quiz.getByRole('button', { name: 'Mở gợi ý 1' }).click();
  await expect(quiz.getByText('Gợi ý 1: nhớ lại định nghĩa')).toBeVisible();
  await quiz.getByRole('button', { name: 'Mở gợi ý 2' }).click();
  await expect(quiz.getByRole('button', { name: /Mở gợi ý/ })).toHaveCount(0);

  await quiz.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(quiz.getByText('Hãy chọn một phương án.')).toBeVisible(); // không ghi lượt khi chưa chọn
  await quiz.getByLabel('Phương án A').check();
  await quiz.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(quiz.getByText(/Lượt 1: Phương án A — tự giải, chưa xem lời giải/)).toBeVisible();
  await expect(quiz.getByText('Chưa chấm điểm ở bước này')).toBeVisible(); // nộp không suy ra đã hiểu

  await quiz.getByRole('button', { name: 'Xem lời giải' }).click();
  await expect(quiz.getByLabel('Lời giải')).toBeVisible();
  await quiz.getByLabel('Phương án B').check();
  await quiz.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(quiz.getByText(/Lượt 2: Phương án B — trả lời sau khi xem lời giải/)).toBeVisible();

  await learn.getByRole('button', { name: 'Tiếp' }).click(); // câu kiểm tra lại đã mở khóa
  await expect(learn.getByText('Bước 3/3')).toBeVisible();
  const recheck = learn.getByRole('region', { name: 'Câu kiểm tra lại' });
  await recheck.getByLabel('Phương án B').check();
  await recheck.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(recheck.getByText(/Lượt 1: Phương án B — kiểm tra lại/)).toBeVisible();

  await learn.getByRole('button', { name: 'Về workspace' }).click();
  await expect(page.getByRole('region', { name: 'Cảnh học' })).toBeVisible();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(learn.getByText('Bước 3/3')).toBeVisible(); // đúng bước đang học
  await expect(learn.getByRole('region', { name: 'Câu kiểm tra lại' }).getByText(/Lượt 1: Phương án B — kiểm tra lại/)).toBeVisible();

  await page.reload(); // đóng và mở lại trình duyệt
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Khảo sát hàm số' }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(learn.getByText('Bước 3/3')).toBeVisible();
  await learn.getByRole('button', { name: 'Trước' }).click();
  await expect(learn.getByText(/Lượt 2: Phương án B — trả lời sau khi xem lời giải/)).toBeVisible();
  await expect(learn.getByText(/Lượt 1: Phương án A — tự giải, chưa xem lời giải/)).toBeVisible();
});

test('lịch sử học nằm trong kho riêng, không ghi vào kho nội dung Bài học', async ({ page }) => {
  await lessonWithScenes(page);
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText('Bước 1/2')).toBeVisible();
  const databases = await page.evaluate(async () => (await indexedDB.databases()).map(entry => entry.name).sort());
  expect(databases).toEqual(expect.arrayContaining(['lessonai-self-study', 'lessonai-self-study-history']));
  const lessonRows = await page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('lessonai-self-study');
    open.onsuccess = () => {
      const request = open.result.transaction('lessons').objectStore('lessons').getAll();
      request.onsuccess = () => resolve(request.result.map(row => Object.keys(row).sort().join(',')));
    };
  }));
  expect(lessonRows.every(keys => !keys.includes('attempts') && !keys.includes('events'))).toBe(true);
});
