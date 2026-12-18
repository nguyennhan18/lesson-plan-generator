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

// ---- C1 (review sau Focused Fix, 2026-12-19): đoạn "Căn cứ đáp án" có chiều cao giới hạn, nút bên dưới đứng yên khi câu trả lời đến muộn, và phần
// bị cắt đọc được bằng chuột, bàn phím và cảm ứng. Máy chủ vẫn là thật; chỉ riêng lượt kiểm tra bằng chứng được giữ lại rồi trả lời theo ý ca
// test, vì "câu trả lời đến giữa nhấn xuống và thả ra" không ép được xác định bằng máy chủ thật.
const VERIFY_ROUTE = `**${VERIFY}`;
const REASON = 'Một phương án nhiễu có Toán ngoài dấu phân cách hoặc lời quanh công thức; máy không đọc được.'; // lý do thật của máy chủ (assessment.py), ≈ 95 ký tự
// Lý do dài bất thường (Cổng toán kèm nguyên văn mệnh đề): vượt hai dòng ở mọi độ rộng, kể cả cửa sổ rộng nhất của ca.
const VERY_LONG_REASON = `Cổng toán chứng minh là sai: ${[REASON, REASON, REASON].join(' ')}`;
const REASON_AT = [[480, REASON], [800, REASON], [1024, VERY_LONG_REASON]];
const approveButton = card => card.getByRole('button', { name: /^Giáo viên duyệt đáp án/ }).first();
const toggleOf = card => card.getByRole('button', { name: /^(Xem đầy đủ|Thu gọn)/ }).first();

/** Giữ lượt kiểm tra bằng chứng lại; `release(lý do)` trả "không hợp lệ" kèm lý do đó, `release()` để máy chủ thật trả lời. */
async function holdVerify(page) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(VERIFY_ROUTE, async route => {
    const reason = await gate;
    if (reason === undefined) { await route.continue(); return; }
    const ids = [...(route.request().postData() ?? '').matchAll(/"evidence_id":"([^"]+)"/g)].map(match => match[1]);
    await route.fulfill({ json: { evidence: ids.map(id => ({ evidence_id: id, status: 'unknown', reason, statement: null, scope: null })) } });
  });
  return release;
}

// Đoạn đầu của "Căn cứ đáp án" (số dòng, chiều cao) và khoảng cách từ đỉnh đoạn tới nút "Giáo viên duyệt đáp án" ngay dưới nó: khoảng cách đó đổi
// thì nút dịch, bất kể trang đang cuộn tới đâu.
const basisBox = page => page.evaluate(scene => {
  const box = document.querySelector(`li[aria-label="${scene}"] [aria-label="Căn cứ đáp án"]`);
  const line = box.querySelector('p');
  const rect = line.getBoundingClientRect();
  const style = getComputedStyle(line);
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
  const below = box.querySelector('button[aria-label^="Giáo viên duyệt đáp án"]').getBoundingClientRect();
  return { lines: Math.round(rect.height / lineHeight), height: Math.round(rect.height * 10) / 10, below: Math.round((below.top - rect.top) * 10) / 10 };
}, SCENE);
const settle = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));

for (const [width, reason] of REASON_AT) {
  for (const [name, answer, shown] of [['hợp lệ', undefined, 'Cổng toán kiểm chứng'], ['không hợp lệ với lý do dài', reason, reason.slice(-24)]]) {
    test(`đoạn "Căn cứ đáp án" giữ nguyên cỡ và nút bên dưới đứng yên từ lúc chưa mở, đang kiểm tới lúc ${name} ở cửa sổ ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await lessonWithScenes(page);
      const release = await holdVerify(page);
      const card = page.getByRole('listitem', { name: SCENE });
      const basis = card.getByLabel('Căn cứ đáp án').first();
      const unopened = await basisBox(page);
      expect(unopened.lines).toBeLessThanOrEqual(2); // vùng tóm tắt bị giới hạn ở hai dòng

      await card.getByLabel('Tên Cảnh').focus();
      await expect(basis).toContainText('đang kiểm lại bằng Cổng toán');
      await settle(page);
      expect(await basisBox(page), 'đang kiểm').toEqual(unopened);

      release(answer);
      await expect(basis).toContainText(shown, { timeout: SERVER_FIGURE_TIMEOUT });
      await settle(page);
      expect(await basisBox(page), name).toEqual(unopened);
    });
  }
}

test('đối chứng: khi không có gì dịch, một lần nhấn thường vào "Giáo viên duyệt đáp án" tới được ứng dụng', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 1000 });
  await lessonWithScenes(page);
  const release = await holdVerify(page);
  const card = page.getByRole('listitem', { name: SCENE });
  await card.getByLabel('Tên Cảnh').focus();
  release(REASON);
  await expect(card.getByLabel('Căn cứ đáp án').first()).toContainText(REASON.slice(-24)); // câu trả lời đã vào trước khi nhấn
  await settle(page);
  const approve = approveButton(card);
  await approve.scrollIntoViewIfNeeded();
  const sent = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/v1/self-study/confirmations'), { timeout: 5000 });
  await approve.click();
  await sent;
});

for (const [width, reason] of REASON_AT) {
  test(`câu trả lời đến giữa lúc nhấn xuống và thả ra không làm mất lần nhấn vào "Giáo viên duyệt đáp án" ở cửa sổ ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await lessonWithScenes(page);
    const release = await holdVerify(page);
    const card = page.getByRole('listitem', { name: SCENE });
    await card.getByLabel('Tên Cảnh').focus(); // mở Cảnh: lượt kiểm tra bị giữ lại
    const approve = approveButton(card);
    await approve.scrollIntoViewIfNeeded();
    const box = await approve.boundingBox();
    // Nhấn xuống sát mép trên của nút: nút dịch xuống vài px thôi là con trỏ đã rời nút.
    await page.mouse.move(box.x + box.width / 2, box.y + 2);
    await page.mouse.down();
    release(reason); // câu trả lời (lý do dài) đến khi chuột còn đang nhấn
    await expect(card.getByLabel('Căn cứ đáp án').first()).toContainText(reason.slice(-24));
    await settle(page);
    const sent = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/v1/self-study/confirmations'), { timeout: 5000 });
    await page.mouse.up();
    await sent; // lần nhấn tới nút: chính ứng dụng gửi yêu cầu duyệt đáp án (máy này chưa có khóa giáo viên nên máy chủ từ chối, không ảnh hưởng ca)
  });
}

// Phần bị cắt đọc được bằng ba cách: chuột, bàn phím (Tab, rồi Enter và Space) và cảm ứng. Cửa sổ 480px làm câu "không hợp lệ" dài hơn hai dòng.
async function cutBasis(page) {
  await page.setViewportSize({ width: 480, height: 1000 });
  await lessonWithScenes(page);
  const release = await holdVerify(page);
  const card = page.getByRole('listitem', { name: SCENE });
  await card.getByLabel('Tên Cảnh').focus();
  release(REASON);
  const paragraph = card.getByLabel('Căn cứ đáp án').first().locator('p').first();
  await expect(paragraph).toContainText(REASON.slice(-24));
  return { card, paragraph, toggle: toggleOf(card) };
}
const fits = paragraph => paragraph.evaluate(element => element.scrollHeight <= element.clientHeight + 1); // không còn chữ nào bị cắt

test('lý do bị cắt đọc đầy đủ được bằng chuột và thu gọn lại được', async ({ page }) => {
  const { card, paragraph, toggle } = await cutBasis(page);
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveText(/Xem đầy đủ/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await fits(paragraph)).toBe(false);
  const collapsed = await basisBox(page);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toHaveText(/Thu gọn/);
  expect(await fits(paragraph)).toBe(true);
  await paragraph.click({ position: { x: 12, y: 6 } }); // chữ đã mở không phải là nút: nhấn vào chữ không thu gọn lại
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await fits(paragraph)).toBe(false);
  expect(await basisBox(page)).toEqual(collapsed);
  await expect(approveButton(card)).toBeVisible();
});

test('lý do bị cắt tới được bằng Tab và mở, thu lại được bằng Enter và Space', async ({ page }) => {
  const { card, paragraph, toggle } = await cutBasis(page);
  await expect(toggle).toBeVisible();
  await card.getByLabel('Tên Cảnh').focus();
  let reached = false;
  for (let press = 0; press < 10 && !reached; press += 1) {
    await page.keyboard.press('Tab');
    reached = await toggle.evaluate(element => element === document.activeElement);
  }
  expect(reached, 'Tab từ "Tên Cảnh" tới được nút xem đầy đủ').toBe(true);

  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(await fits(paragraph)).toBe(true);
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await fits(paragraph)).toBe(false);
});

test.describe('cảm ứng', () => {
  test.use({ hasTouch: true });
  test('lý do bị cắt đọc đầy đủ được bằng một lần chạm', async ({ page }) => {
    const { paragraph, toggle } = await cutBasis(page);
    await expect(toggle).toBeVisible();
    expect(await fits(paragraph)).toBe(false);
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await fits(paragraph)).toBe(true);
  });
});

// Vùng chạm của nút: cao tối thiểu 24px (WCAG 2.5.8) mà không chồng lên "Giáo viên duyệt đáp án" ngay dưới nó, vì nút đó mà bị nút này nuốt lần nhấn
// thì lỗi mất lần nhấn của C1 quay lại theo cách khác. `elementFromPoint` đo đúng vùng nhận chuột, kể cả phần mở rộng bằng ::after.
test('vùng chạm của nút xem đầy đủ cao tối thiểu 24px và không chồng lên nút duyệt đáp án bên dưới', async ({ page }) => {
  const { card, toggle } = await cutBasis(page);
  await expect(toggle).toBeVisible();
  await toggle.scrollIntoViewIfNeeded();
  const reach = await toggle.evaluate(button => {
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    let top = rect.top;
    while (document.elementFromPoint(x, top - 1) === button && rect.top - top < 60) top -= 1;
    return { height: rect.bottom - top, belowIsToggle: document.elementFromPoint(x, rect.bottom + 1) === button };
  });
  expect(reach.height).toBeGreaterThanOrEqual(24);
  expect(reach.belowIsToggle).toBe(false);
  const approve = await approveButton(card).evaluate(button => button.getBoundingClientRect().top);
  const edge = await toggle.evaluate(button => button.getBoundingClientRect().bottom);
  expect(approve).toBeGreaterThanOrEqual(edge); // nút duyệt bắt đầu ngay dưới nút xem đầy đủ, không lấn lên
});

test('câu vừa hai dòng không có nút xem đầy đủ thừa ở cửa sổ rộng', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await lessonWithScenes(page);
  const card = page.getByRole('listitem', { name: SCENE });
  await card.getByLabel('Tên Cảnh').focus();
  await expect(card.getByText(MACHINE_LABEL)).toBeVisible({ timeout: SERVER_FIGURE_TIMEOUT });
  await expect(card.getByRole('button', { name: /^(Xem đầy đủ|Thu gọn)/ })).toHaveCount(0);
});
