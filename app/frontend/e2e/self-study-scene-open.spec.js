import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';
import { SERVER_FIGURE_TIMEOUT } from './serverFigure.js';
import { pptxWithChart } from './sourceFiles.js';

// Focused Fix sau #98 (xem project-management/handoffs/self-study-99-followup-2026-12-18.md): mở một Cảnh ở workspace làm máy chủ kiểm lại bằng
// chứng máy của câu, và việc mở ấy không được mất cũng không được làm trang dịch dưới con trỏ. Hai lỗi đó làm đỏ hai spec gốc
// (`self-study-learn.spec.js`, `self-study-sources.spec.js`) lúc chạy nhanh hoặc ở vị trí cuộn nhất định. Ở đây chúng được tái hiện
// xác định, không phụ thuộc tốc độ của Playwright. Backend thật, provider thử nghiệm, không gọi LLM.
const SCENE = 'Cảnh Cảnh: Sự biến thiên';
const MACHINE_LABEL = 'Câu trắc nghiệm · đã kiểm bằng máy';
const VERIFY = '/api/v1/self-study/assessment/verify';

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
  await allowRecovery(page);
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(panel.getByText('Đã áp dụng 1 kết quả Cảnh do AI tạo')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
}

// Chiều cao đoạn đầu của "Căn cứ đáp án" trong Cảnh: đoạn nói ai bảo đảm đáp án và đổi chữ theo bước kiểm.
const basisHeight = page => page.evaluate(scene => {
  const paragraph = document.querySelector(`li[aria-label="${scene}"] [aria-label="Căn cứ đáp án"] p`);
  return paragraph ? Math.round(paragraph.getBoundingClientRect().height * 10) / 10 : null;
}, SCENE);

test('mở Cảnh ngay khi workspace vừa gắn vào không bị mất: máy chủ được hỏi đúng một lần và nhãn máy hiện', async ({ page }) => {
  const asked = [];
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith(VERIFY)) asked.push(request.url()); });
  await lessonWithScenes(page);
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByText('Đánh giá: đáp án đã được Cổng toán kiểm chứng.')).toBeVisible();
  asked.length = 0; // chỉ đếm các lượt hỏi sau khi về workspace

  // Trang tự focus Cảnh trong cùng tác vụ với lần commit của React (MutationObserver), không qua vòng đi về của Playwright: người
  // dùng, công nghệ hỗ trợ và công cụ tự động đều có thể mở Cảnh sớm như vậy.
  await page.evaluate(scene => {
    const watch = new MutationObserver(() => {
      const input = document.querySelector(`li[aria-label="${scene}"] input`);
      if (input) { watch.disconnect(); input.focus(); }
    });
    watch.observe(document.body, { childList: true, subtree: true });
  }, SCENE);
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  const card = page.getByRole('listitem', { name: SCENE });
  await expect(card.getByText(MACHINE_LABEL)).toBeVisible({ timeout: SERVER_FIGURE_TIMEOUT });
  expect(asked).toHaveLength(1); // một câu có bằng chứng máy, một lượt hỏi máy chủ
});

for (const width of [800, 1440, 1920]) {
  test(`mở Cảnh không đổi chiều cao đoạn "Căn cứ đáp án" ở cửa sổ ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await lessonWithScenes(page);
    const card = page.getByRole('listitem', { name: SCENE });
    const unopened = await basisHeight(page);
    expect(unopened).not.toBeNull();

    await card.getByLabel('Tên Cảnh').focus(); // mở Cảnh: máy chủ bắt đầu kiểm lại
    expect(await basisHeight(page)).toBe(unopened); // đang kiểm: không điều khiển nào bên dưới bị dời
    await expect(card.getByText(MACHINE_LABEL)).toBeVisible({ timeout: SERVER_FIGURE_TIMEOUT });
    expect(await basisHeight(page)).toBe(unopened); // đã kiểm xong: vẫn vậy
  });
}

// Hình nguồn đã gắn vào Cảnh; Cảnh chưa mở. Trả về nút "Đánh dấu hình cần đối chiếu lại" của Cảnh đó.
async function sceneWithAttachedFigure(page) {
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
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(pptxWithChart());
  const imported = sources.getByLabel('Nguồn nguon-do-thi.pptx');
  await expect(imported.getByText('Slide 2', { exact: true })).toBeVisible();
  const figure = imported.getByRole('listitem', { name: /^Hình / }).first();
  await figure.getByRole('button', { name: /Mở nguồn gốc Hình/ }).click();
  await figure.getByRole('checkbox', { name: /Tôi đã đối chiếu với nguồn gốc/ }).check();
  await figure.getByRole('button', { name: /^Xác nhận Hình/ }).click();
  await expect(figure.getByText('Đã đối chiếu')).toBeVisible();
  await figure.getByLabel(/^Gắn Hình .* vào Cảnh/).selectOption({ index: 1 });
  await figure.getByRole('checkbox', { name: /Khối 2/ }).check();
  await figure.getByRole('button', { name: /^Gắn hình/ }).click();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  return page.getByRole('button', { name: 'Đánh dấu hình cần đối chiếu lại' });
}

// Cuộn để nút nằm cách mép trên khung nhìn `top` px (nút ở đáy vùng cuộn thì không cuộn thêm được và dừng ở đó).
const placeButton = (page, top) => page.evaluate(target => {
  const button = [...document.querySelectorAll('button')].find(candidate => candidate.textContent.startsWith('Đánh dấu hình cần'));
  let element = button.parentElement;
  while (element && !(element.scrollHeight > element.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(element).overflowY))) element = element.parentElement;
  (element || document.scrollingElement).scrollTop += button.getBoundingClientRect().top - target;
}, top);

for (const top of [400, 700, 940]) {
  test(`lần nhấn đầu vào nút của Cảnh chưa mở không bị mất khi nút ở ${top}px của khung nhìn`, async ({ page }) => {
    const flag = await sceneWithAttachedFigure(page);
    await flag.scrollIntoViewIfNeeded();
    await placeButton(page, top);

    // Nhấn như người: di chuột tới, nhấn xuống, để trình duyệt vẽ xong hai khung hình (lúc đó trang đã làm điều nó sắp làm khi Cảnh mở), rồi thả.
    const before = await flag.boundingBox();
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const during = await flag.boundingBox();
    await page.mouse.up();

    expect.soft(Math.abs(during.y - before.y), 'nút dịch bao nhiêu px giữa nhấn và thả').toBeLessThan(0.1); // mở Cảnh không làm nút dịch
    await expect(page.getByText('Hình nguồn chờ đối chiếu lại')).toBeVisible(); // lần nhấn đầu đã tới nút
  });
}
