import { spawn, execSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';
import { pptxWithChart, pptxWithVectorGroup } from './sourceFiles.js';

// T14 #76: the three required scenarios of the spec's Testing Decisions, observable behaviour only, real backend + browser.
// Fake provider: no LLM is called. Scenario 3 starts and kills its own backend process.
async function newLesson(page, title, items) {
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
async function buildScenes(page) {
  const panel = page.getByRole('region', { name: 'Cảnh học' });
  await allowRecovery(page);
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 30000 });
  await expect(panel.getByText(/Đã áp dụng \d+ kết quả Cảnh do AI tạo/)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
}

test('Kịch bản 1 — Tự tạo và học: chỉ câu có căn cứ vào đánh giá, câu khác luyện tập, không hiện 0%, mở lại đúng bước sau khi đóng/mở', async ({ page }) => {
  await newLesson(page, 'Khảo sát hàm số', ['Sự biến thiên']);
  await buildScenes(page);
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  const summary = learn.getByRole('region', { name: 'Đánh giá và Luyện tập' });
  await expect(summary.getByText(/Chưa trả lời câu đánh giá nào/)).toBeVisible(); // chưa làm câu nào: không phải 0%
  await expect(learn.getByText(/\b0%/)).toHaveCount(0);

  await learn.getByRole('button', { name: 'Tiếp' }).click();
  const quiz = learn.getByRole('region', { name: 'Câu hỏi' });
  await expect(quiz.getByText('Đánh giá: đáp án đã được Cổng toán kiểm chứng.')).toBeVisible(); // câu có căn cứ
  await quiz.getByLabel('Phương án B').check();
  await quiz.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(summary.getByText('1/1 câu đúng ở lần tự giải đầu')).toBeVisible();
  await quiz.getByRole('button', { name: 'Xem lời giải' }).click();
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  const recheck = learn.getByRole('region', { name: 'Câu kiểm tra lại' });
  await expect(recheck.getByText('Luyện tập · Đáp án chưa xác minh')).toBeVisible(); // câu thiếu căn cứ: luyện tập
  await recheck.getByLabel('Phương án B').check();
  await recheck.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(summary.getByText('1/1 câu đúng ở lần tự giải đầu')).toBeVisible(); // không vào mẫu số

  await learn.getByRole('button', { name: 'Về workspace' }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(learn.getByText('Bước 3/3')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Khảo sát hàm số' }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(learn.getByText('Bước 3/3')).toBeVisible();
});

test('Kịch bản 2 — Tạo từ tài liệu: hình truy về slide gốc, chữ nghi ngờ được đối chiếu trước khi vào nội dung, không có đường sinh ảnh AI', async ({ page }) => {
  const requests = [];
  page.on('request', request => { if (request.method() !== 'GET') requests.push(new URL(request.url()).pathname); });
  await newLesson(page, 'Đồ thị từ tài liệu', ['Đọc đồ thị']);
  await buildScenes(page);
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(pptxWithChart());
  const imported = sources.getByLabel('Nguồn nguon-do-thi.pptx');
  const card = imported.getByRole('listitem', { name: /^Hình / }).first();
  await expect(card).toContainText('Slide 2');
  await expect(imported.getByRole('button', { name: /^Gắn hình/ })).toHaveCount(0); // chưa đối chiếu điều kiện: chưa dùng được
  await card.getByRole('button', { name: /Mở nguồn gốc Hình/ }).click();
  await expect(card.getByRole('dialog')).toContainText('Slide 2');
  await card.getByRole('checkbox', { name: /Tôi đã đối chiếu với nguồn gốc/ }).check();
  await card.getByRole('button', { name: /^Xác nhận Hình/ }).click();
  await card.getByLabel(/^Gắn Hình .* vào Cảnh/).selectOption({ index: 1 });
  await card.getByRole('button', { name: /^Gắn hình/ }).click();
  await expect(page.getByRole('region', { name: 'Cảnh học' }).getByRole('figure', { name: 'Hình từ nguồn nguon-do-thi.pptx' })).toBeVisible();

  const notes = sources.getByRole('listitem', { name: /^Đoạn nguồn/ }).first(); // chữ nguồn đọc rõ vào Cảnh
  await notes.getByLabel(/^Thêm đoạn .* vào Cảnh/).selectOption({ index: 1 });
  await notes.getByRole('button', { name: /^Thêm đoạn/ }).click();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  const figure = learn.getByRole('figure', { name: 'Hình từ nguồn nguon-do-thi.pptx' });
  while (!(await figure.isVisible())) await learn.getByRole('button', { name: 'Tiếp' }).click();
  await figure.getByRole('button', { name: 'Mở nguồn gốc' }).click();
  await expect(figure.getByRole('dialog')).toContainText('Slide 2'); // từ Learn mở lại đúng slide gốc

  const imageRoutes = requests.filter(path => /image|imagen|illustrat|picture/i.test(path));
  expect(imageRoutes).toEqual([]); // không có yêu cầu nào tới đường sinh ảnh
  expect(requests.every(path => path.startsWith('/api/v1/self-study') || path === '/api/v1/session')).toBe(true);
});

let hasRenderer = true;
try { execSync('command -v soffice', { stdio: 'ignore' }); } catch { hasRenderer = false; }
test('Kịch bản 2b — hình vector cần vùng cắt: cắt từ bản dựng, đối chiếu nhãn, mở lại slide gốc', async ({ page }) => {
  test.skip(!hasRenderer, 'LibreOffice (soffice) không có trên máy nên không dựng được bản hiển thị slide để cắt hình vector');
  await newLesson(page, 'Hình vector', ['Đồ thị']);
  await buildScenes(page);
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(pptxWithVectorGroup());
  const card = sources.getByLabel('Nguồn nguon-vector.pptx').getByRole('listitem', { name: /^Hình / }).first();
  await expect(card.getByRole('img', { name: /^Vùng cắt/ })).toBeVisible(); // có vùng cắt thật
  await card.getByRole('button', { name: /Mở nguồn gốc Hình/ }).click();
  await expect(card.getByRole('dialog').getByRole('img')).toBeVisible(); // slide dựng kèm khung vùng cắt
  await card.getByRole('checkbox', { name: /Tôi đã đối chiếu với nguồn gốc/ }).check();
  await card.getByRole('button', { name: /^Xác nhận Hình/ }).click();
  await card.getByLabel(/^Gắn Hình .* vào Cảnh/).selectOption({ index: 1 });
  await card.getByRole('button', { name: /^Gắn hình/ }).click();
  const figure = page.getByRole('region', { name: 'Cảnh học' }).getByRole('figure', { name: 'Hình từ nguồn nguon-vector.pptx' });
  await expect(figure).toContainText('Chưa được kiểm chứng Toán');
  await expect.poll(() => figure.getByRole('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(50);
});

test('Kịch bản 3 — Gián đoạn: backend bị kill giữa lúc đang tạo, khởi động lại giữ bước đã xong, chỉ tiếp quản bước đang chạy, lượt đã gửi vẫn được tính', async ({ page }) => {
  test.setTimeout(150000);
  const port = Number(process.env.LESSONAI_TEST_PORT || 8000) + 101;
  const origin = `http://127.0.0.1:${port}`;
  const config = mkdtempSync(join(tmpdir(), 'lessonai-t14-'));
  const python = process.env.LESSONAI_TEST_PYTHON || '../backend/venv/bin/python';
  const start = async () => {
    const child = spawn(python, ['-m', 'uvicorn', 'lessonai.main:app', '--app-dir', '../backend/src', '--host', '127.0.0.1', '--port', String(port)], {
      env: { ...process.env, LESSONAI_CONFIG_DIR: config, LESSONAI_LOCAL_ORIGINS: origin, GEMINI_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', LESSONAI_SELF_STUDY_PROVIDER: 'fake', LESSONAI_SELF_STUDY_FAKE_SCENE_DELAY: '4' },
      stdio: 'ignore',
    });
    for (let tries = 0; tries < 60; tries += 1) {
      try { if ((await fetch(`${origin}/api/v1/health`)).ok) return child; } catch { /* not up yet */ }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    child.kill('SIGKILL');
    throw new Error('backend không khởi động được');
  };
  let server = await start();
  try {
    const creates = [];
    page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/self-study/tasks') creates.push(request.url()); });
    await page.goto(origin);
    await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
    await page.getByRole('button', { name: 'Bài học mới' }).click();
    await page.getByLabel('Tên Bài học').fill('Gián đoạn');
    for (const [index, item] of ['Mục A', 'Mục B', 'Mục C'].entries()) {
      await page.getByRole('button', { name: 'Thêm Mục' }).click();
      await page.getByLabel(`Tiêu đề Mục ${index + 1}`).fill(item);
    }
    await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
    const panel = page.getByRole('region', { name: 'Cảnh học' });
    await allowRecovery(page);
    await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
    await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
    await expect(panel.getByText('Mục A: Xong')).toBeVisible({ timeout: 30000 });

    server.kill('SIGKILL'); // the process dies while Mục B is out with the provider
    await expect(panel.getByText(/Mất kết nối/)).toBeVisible({ timeout: 20000 });
    server = await start(); // restart on the same data directory

    await expect(panel.getByText('Mục C: Xong')).toBeVisible({ timeout: 90000 });
    await expect(panel.getByText('Mục A: Xong')).toBeVisible();
    await expect(panel.getByText('Mục B: Xong')).toBeVisible();
    await expect(panel.getByText(/Cảnh: đã dùng 4 \/ \d+ lượt gọi/)).toBeVisible(); // 3 bước + 1 lượt đã gửi trước khi kill vẫn được tính
    expect(creates).toHaveLength(1); // không gửi thêm yêu cầu tạo trùng
    await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click();
    for (const item of ['Mục A', 'Mục B', 'Mục C']) await expect(panel.getByLabel(`Cảnh của ${item}`)).not.toContainText('Chưa có Cảnh');
  } finally {
    server.kill('SIGKILL');
  }
});
