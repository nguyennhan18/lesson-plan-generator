import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';
import { docxWithRepeatedPicture, docxWithSamePageTwins, pptxWithChart } from './sourceFiles.js';

// T10.2 #72: from import to Learn. Real backend + browser; no LLM (test provider). The files are synthetic: the real
// teacher DOCX/PDF samples are MISSING and recorded as such in PROGRESS.md.
async function lessonWithScenes(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Đồ thị hàm bậc hai');
  await page.getByRole('button', { name: 'Thêm Mục' }).click();
  await page.getByLabel('Tiêu đề Mục 1').fill('Đọc đồ thị');
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  const panel = page.getByRole('region', { name: 'Cảnh học' });
  await allowRecovery(page);
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(panel.getByText('Đã áp dụng 1 kết quả Cảnh do AI tạo')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
}

test('hình nguồn: đối chiếu điều kiện, mở nguồn gốc, gắn vào Cảnh, học; hình cần đối chiếu lại thì chỉ phần phụ thuộc chờ', async ({ page }) => {
  await lessonWithScenes(page);
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(pptxWithChart());
  const imported = sources.getByLabel('Nguồn nguon-do-thi.pptx');
  await expect(imported.getByText('Slide 2', { exact: true })).toBeVisible();
  const card = imported.getByRole('listitem', { name: /^Hình / }).first();
  await expect(card).toBeVisible();
  await expect(sources.getByRole('button', { name: /^Gắn hình/ })).toHaveCount(0); // chưa đối chiếu: chưa được dùng

  await card.getByRole('button', { name: /Mở nguồn gốc Hình/ }).click();
  await expect(card.getByRole('dialog')).toContainText('Slide 2');
  await expect(card.getByRole('dialog')).toContainText('Đồ thị hàm số y = x^2 - 1'); // điều kiện nằm ngoài vùng cắt, đọc được ở nguồn
  const confirm = card.getByRole('button', { name: /^Xác nhận Hình/ });
  await expect(confirm).toBeDisabled();
  await card.getByRole('checkbox', { name: /Tôi đã đối chiếu với nguồn gốc/ }).check();
  await confirm.click();
  await expect(card.getByText('Đã đối chiếu')).toBeVisible();

  await card.getByLabel(/^Gắn Hình .* vào Cảnh/).selectOption({ index: 1 });
  await card.getByRole('checkbox', { name: /Khối 2/ }).check();
  await card.getByRole('button', { name: /^Gắn hình/ }).click();
  const scene = page.getByRole('region', { name: 'Cảnh học' }).getByRole('figure', { name: 'Hình từ nguồn nguon-do-thi.pptx' });
  await expect(scene).toContainText('Chưa được kiểm chứng Toán và chưa có giáo viên duyệt');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  const figure = learn.getByRole('figure', { name: 'Hình từ nguồn nguon-do-thi.pptx' });
  while (!(await figure.isVisible())) await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(figure.getByRole('img')).toBeVisible();
  await expect.poll(() => figure.getByRole('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0); // ảnh gốc thật tải từ máy chủ
  await figure.getByRole('button', { name: 'Mở nguồn gốc' }).click();
  await expect(figure.getByRole('dialog')).toContainText('Slide 2');
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  await page.getByRole('button', { name: 'Đánh dấu hình cần đối chiếu lại' }).click();
  await expect(page.getByText('Hình nguồn chờ đối chiếu lại')).toBeVisible();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const again = page.getByLabel('Học', { exact: true });
  const steps = Number((await again.getByText(/^Bước \d+\/\d+$/).textContent()).split('/')[1]);
  while (await again.getByRole('button', { name: 'Trước' }).isEnabled()) await again.getByRole('button', { name: 'Trước' }).click(); // mở lại đúng bước đã học: quay về đầu để đi hết
  const seen = [];
  for (let at = 0; at < steps; at += 1) {
    seen.push(await again.getByText(/chờ đối chiếu/).count());
    if (at < steps - 1) await again.getByRole('button', { name: 'Tiếp' }).click();
  }
  expect(seen.some(count => count > 0)).toBe(true); // khối phụ thuộc chờ
  expect(await again.getByRole('figure').count()).toBe(0); // hình chưa đối chiếu không hiển thị
  expect(seen.filter(count => count === 0).length).toBeGreaterThan(0); // phần độc lập vẫn học được
});

test('vị trí hình chưa rõ hoặc lặp: không đoán trang, chưa xác nhận thì không dùng được', async ({ page }) => {
  await lessonWithScenes(page);
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(docxWithRepeatedPicture());
  const imported = sources.getByLabel('Nguồn nguon-hinh-lap.docx');
  const cards = imported.getByRole('listitem', { name: /^Hình / }).filter({ hasText: 'cần đối chiếu nguồn' });
  await expect(cards).toHaveCount(2);
  const card = cards.first();
  await expect(card.getByRole('button', { name: /^Xác nhận Hình/ })).toBeDisabled();
  await card.getByRole('checkbox', { name: /Tôi đã đối chiếu với nguồn gốc/ }).check();
  await expect(card.getByRole('button', { name: /^Xác nhận Hình/ })).toBeDisabled(); // vẫn phải chọn đúng trang
  await expect(imported.getByRole('button', { name: /^Gắn hình/ })).toHaveCount(0);
});

test('hai hình giống nhau trên cùng một trang: chọn đúng vùng do máy chủ đưa ra, vùng cắt do máy chủ dựng, chưa xác nhận thì chưa dùng được (#72)', async ({ page }) => {
  await lessonWithScenes(page);
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  const sent = [];
  page.on('request', request => { if (/\/sources\/[^/]+\/resolve$/.test(request.url())) sent.push(request.postDataJSON()); });
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(docxWithSamePageTwins());
  const imported = sources.getByLabel('Nguồn nguon-hai-hinh-cung-trang.docx');
  const cards = imported.getByRole('listitem', { name: /^Hình / }).filter({ hasText: 'cần đối chiếu nguồn' });
  await expect(cards).toHaveCount(2);
  const card = imported.getByRole('listitem', { name: await cards.first().getAttribute('aria-label') }); // theo tên, không theo bộ lọc trạng thái
  const picker = card.getByLabel(/^Chọn đúng vị trí của Hình/);
  await expect(picker.locator('option')).toHaveCount(3); // "— chọn —" + hai vùng của cùng một trang
  const names = await picker.locator('option').allTextContents();
  expect(names[1]).toMatch(/^Trang 1, vùng 1 /);
  expect(names[2]).toMatch(/^Trang 1, vùng 2 /);
  await picker.selectOption({ index: 2 });
  await expect(card.getByRole('dialog')).toBeVisible(); // trang gốc với vùng được chọn tô khung
  await expect(card.getByRole('button', { name: /^Xác nhận Hình/ })).toBeDisabled(); // chưa đối chiếu điều kiện
  await card.getByRole('checkbox', { name: /Tôi đã đối chiếu với nguồn gốc/ }).check();
  await card.getByRole('button', { name: /^Xác nhận Hình/ }).click();
  await expect(card.getByText('Đã đối chiếu')).toBeVisible();
  await expect(card.getByRole('img', { name: /^Vùng cắt Hình/ })).toBeVisible();
  const cutWidth = await card.getByRole('img', { name: /^Vùng cắt Hình/ }).evaluate(image => [image.naturalWidth, image.naturalHeight]);
  expect(cutWidth[0]).toBeGreaterThan(50); // vùng cắt thật, không rỗng
  // chỉ định danh ứng viên được gửi: không có toạ độ hay vùng cắt do trình duyệt đặt
  expect(sent.at(-1).candidate_id).toBeTruthy();
  expect(sent.at(-1).reference.crop).toBeNull();
  expect(sent.at(-1).reference.locator).toEqual(expect.objectContaining({ kind: 'page', index: 1 }));
  expect(sent.at(-1).reference.locator.box).toBeUndefined();
  // hình thứ hai không thể lấy lại cùng vùng đã gắn cho hình thứ nhất
  const secondFilter = imported.getByRole('listitem', { name: /^Hình / }).filter({ hasText: 'cần đối chiếu nguồn' }).first();
  const second = imported.getByRole('listitem', { name: await secondFilter.getAttribute('aria-label') });
  await second.getByLabel(/^Chọn đúng vị trí của Hình/).selectOption({ index: 2 });
  await second.getByRole('checkbox', { name: /Tôi đã đối chiếu với nguồn gốc/ }).check();
  await second.getByRole('button', { name: /^Xác nhận Hình/ }).click();
  await expect(second.getByRole('alert')).toContainText('đã được gắn cho một hình khác');
  await second.getByLabel(/^Chọn đúng vị trí của Hình/).selectOption({ index: 1 });
  await second.getByRole('button', { name: /^Xác nhận Hình/ }).click();
  await expect(second.getByText('Đã đối chiếu')).toBeVisible();
});

test('chữ nguồn chưa rõ phải được sửa theo nguồn trước khi vào Cảnh', async ({ page }) => {
  await lessonWithScenes(page);
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(pptxWithChart());
  const units = sources.getByRole('listitem', { name: /^Đoạn nguồn/ });
  await expect(units.first()).toContainText('Đọc rõ');
  await units.first().getByLabel(/^Thêm đoạn .* vào Cảnh/).selectOption({ index: 1 });
  await units.first().getByRole('button', { name: /^Thêm đoạn/ }).click();
  await expect(page.getByRole('region', { name: 'Cảnh học' }).getByLabel(/^Nội dung \d+ của Cảnh/).last()).toHaveValue(/Đồ thị hàm số y = x\^2 - 1/);
});
