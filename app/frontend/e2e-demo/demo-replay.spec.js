import { test, expect } from '@playwright/test';
import { allowRecovery } from '../e2e/recovery.js';

// The demo script, end to end: sample request → recorded outline → recorded scenes → Learn. Every AI result on screen is a real
// answer recorded on 2026-12-03, replayed through the real backend; requests the recording does not cover stop, never invent.
const saved = page => expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

async function sampleLessonWithOutline(page) {
  await page.goto('/');
  await expect(page.getByLabel('Chế độ demo')).toContainText('không gọi AI thật');
  await page.getByRole('button', { name: 'Bài học mẫu (demo)' }).click();
  await expect(page.getByLabel('Tên Bài học')).toHaveValue('Đạo hàm và cực trị (bài mẫu)');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await saved(page);

  const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
  await allowRecovery(page);
  await expect(panel.getByLabel('Giả định về người học (sửa được trước khi gửi)')).toHaveValue('Học sinh lớp 12 ôn tập chương Ứng dụng đạo hàm');
  await expect(panel.getByLabel('Thêm Mục kiểm tra nền tảng ngắn')).toBeChecked();
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' }).click({ timeout: 20000 });
  const titles = ['Kiểm tra nền tảng', 'Đạo hàm của hàm số lũy thừa', 'Cực trị của hàm số bậc ba', 'Bài tập tổng hợp', 'Tự đánh giá và tổng kết'];
  for (const [index, title] of titles.entries()) await expect(page.getByLabel(`Tiêu đề Mục ${index + 1}`)).toHaveValue(title);
  await saved(page);
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await saved(page);
  return page.getByRole('region', { name: 'Cảnh học' });
}

async function runScenes(panel, page, estimated) {
  await allowRecovery(page);
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await expect(panel.getByText(`Dự kiến ${estimated} lượt gọi AI`)).toBeVisible();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
}

test('demo: yêu cầu mẫu → Dàn ý đã ghi → Cảnh đã ghi qua Cổng toán → Learn', async ({ page }) => {
  const panel = await sampleLessonWithOutline(page);
  const mục = title => panel.getByRole('checkbox', { name: title });
  await expect(mục('Kiểm tra nền tảng')).toBeChecked();
  await expect(mục('Đạo hàm của hàm số lũy thừa')).toBeChecked();
  await expect(mục('Cực trị của hàm số bậc ba')).not.toBeChecked();

  await runScenes(panel, page, 2);
  await expect(panel.getByText('Hoàn tất', { exact: true })).toBeVisible({ timeout: 30000 }); // both Mục, not only the first that finished
  await expect(panel.getByText('Đã dùng 2 / 4 lượt gọi')).toBeVisible();
  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click();
  await saved(page);
  const derivative = page.getByLabel('Cảnh của Đạo hàm của hàm số lũy thừa');
  // #98: the machine label is the server's re-check of the Cảnh being opened, not the stored proof: open the Cảnh that holds the x^4 question
  const practice = derivative.getByRole('listitem', { name: 'Cảnh Luyện tập cơ bản' });
  await expect(practice).toContainText('chưa kiểm lại với máy chủ');
  await practice.getByLabel('Tên Cảnh').focus();
  await expect(practice).toContainText('Câu trắc nghiệm · đã kiểm bằng máy', { timeout: 25000 }); // x^4: claim proved by the gate
  await expect(derivative).toContainText('Câu trắc nghiệm · đáp án chưa xác minh'); // speed question: practice only
  await expect(derivative).toContainText('Cổng toán chứng minh là sai'); // 2nd derivative labelled `derivative`: blocked alone
  await expect(page.getByLabel('Cảnh của Kiểm tra nền tảng')).toContainText(/hình không hợp lệ/i); // prompt v1's empty graph

  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText('Nguồn: AI tạo · chưa có giáo viên duyệt').first()).toBeVisible();
});

test('demo: Mục có câu trả lời sai cấu trúc bị từ chối, Mục không có bản ghi thì dừng và nói rõ', async ({ page }) => {
  const panel = await sampleLessonWithOutline(page);
  await panel.getByRole('checkbox', { name: 'Kiểm tra nền tảng' }).uncheck();
  await panel.getByRole('checkbox', { name: 'Đạo hàm của hàm số lũy thừa' }).uncheck();
  await panel.getByRole('checkbox', { name: 'Cực trị của hàm số bậc ba' }).check();
  await runScenes(panel, page, 1);
  await expect(panel.getByText('AI trả kết quả sai cấu trúc. Chưa có nội dung nào bị thay đổi.')).toBeVisible({ timeout: 20000 });
  await expect(panel.getByText('Cực trị của hàm số bậc ba: Lỗi (invalid_ai_output)')).toBeVisible();

  await panel.getByRole('button', { name: 'Hủy tác vụ' }).click();
  await panel.getByRole('checkbox', { name: 'Cực trị của hàm số bậc ba' }).uncheck();
  await panel.getByRole('checkbox', { name: 'Bài tập tổng hợp' }).check();
  await runScenes(panel, page, 1);
  await expect(panel.getByText('Bài tập tổng hợp: Lỗi (replay_not_recorded)')).toBeVisible({ timeout: 20000 });
  await expect(panel.getByText('Bản demo không có câu trả lời AI ghi sẵn cho nội dung này')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Retry' })).toHaveCount(0);
});

test('demo: nhờ AI soạn nội dung riêng thì dừng, nói đúng lý do, không bảo sửa cấu hình hay bấm Retry', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Mục tiêu (mỗi dòng một mục tiêu)').fill('Khảo sát hàm số bậc ba');
  const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
  await allowRecovery(page);
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
  await expect(panel.getByText('Bản demo không có câu trả lời AI ghi sẵn cho nội dung này')).toBeVisible({ timeout: 20000 });
  await expect(panel.getByText('cấu hình AI')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Retry' })).toHaveCount(0);

  await panel.getByRole('button', { name: 'Hủy tác vụ' }).click();
  await expect(panel.getByRole('button', { name: 'Xem số lượt dự kiến' })).toBeVisible();
  await expect(page.getByLabel('Mục tiêu (mỗi dòng một mục tiêu)')).toHaveValue('Khảo sát hàm số bậc ba');
});
