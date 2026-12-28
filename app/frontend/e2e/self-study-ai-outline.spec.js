import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';
import { docxWithRepeatedPicture, pptxWithChart } from './sourceFiles.js';

// T05.2 #67: AI outline as a recoverable task, real browser + real backend, test provider (no model call).
async function openScreen(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
}

test('tạo Dàn ý bằng tác vụ: đóng trang giữa chừng, mở lại thấy đúng tác vụ, không gửi thêm yêu cầu tạo, áp dụng bản nháp', async ({ page }) => {
  const creates = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/self-study/tasks') creates.push(request.url());
  });

  await openScreen(page);
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Đạo hàm hàm hợp');
  await page.getByLabel('Mục tiêu (mỗi dòng một mục tiêu)').fill('Tính đạo hàm hàm hợp');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
  await allowRecovery(page);
  await expect(panel.getByText('Bạn chưa nhập kiến thức đầu vào')).toBeVisible();
  await panel.getByLabel('Giả định về người học (sửa được trước khi gửi)').fill('Kiến thức đầu vào: đã biết đạo hàm cơ bản');
  await panel.getByLabel('Thêm Mục kiểm tra nền tảng ngắn').check();
  await allowRecovery(page);
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
  await expect(panel.getByText('Dự kiến 1 lượt gọi AI. Hạn mức đề xuất: 4 lượt')).toBeVisible();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
  await expect(panel.getByLabel('Tác vụ tạo Dàn ý')).toBeVisible();
  await expect(panel.getByText(/Đang chờ|Đang chạy/).first()).toBeVisible();
  expect(creates).toHaveLength(1);

  await page.reload(); // the tab closes mid-run; the task keeps running on the server
  await openScreen(page);
  await page.getByRole('button', { name: 'Đạo hàm hàm hợp' }).click();
  await expect(panel.getByLabel('Tác vụ tạo Dàn ý')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' })).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText('Hoàn tất')).toBeVisible();
  await expect(panel.getByText('Đã dùng 1 / 4 lượt gọi')).toBeVisible();
  expect(creates).toHaveLength(1);

  await panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' }).click();
  await expect(panel.getByText('Đã áp dụng Dàn ý do AI tạo')).toBeVisible();
  await expect(page.getByLabel('Tiêu đề Mục 1')).toHaveValue('Kiểm tra nền tảng');
  await expect(page.getByLabel('Tiêu đề Mục 2')).toHaveValue('Mục: Tính đạo hàm hàm hợp');
  await expect(page.getByText('Dàn ý nháp', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.reload();
  await openScreen(page);
  await page.getByRole('button', { name: 'Đạo hàm hàm hợp' }).click();
  await expect(page.getByLabel('Tiêu đề Mục 2')).toHaveValue('Mục: Tính đạo hàm hàm hợp');
  await expect(panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Xem số lượt dự kiến' })).toBeVisible();
  expect(creates).toHaveLength(1);
});

test('Dàn ý AI vừa tạo trên bài mới chưa lưu: bấm Danh sách thì được hỏi, lưu rồi mở lại vẫn áp dụng được', async ({ page }) => {
  await openScreen(page);
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
  await allowRecovery(page);
  await panel.getByLabel('Chủ đề / nhu cầu học (mỗi dòng một mục tiêu)').fill('Đạo hàm hàm hợp'); // typed for the AI only: the lesson itself is still empty
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
  await expect(panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' })).toBeVisible({ timeout: 15000 });

  await page.getByRole('button', { name: 'Danh sách', exact: true }).click();
  await page.getByRole('dialog', { name: 'Bài học chưa được lưu' }).getByRole('button', { name: 'Lưu rồi về danh sách' }).click();
  await page.getByRole('button', { name: 'Bài học chưa đặt tên' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' }).click();
  await expect(page.getByLabel('Tiêu đề Mục 1')).toHaveValue('Mục: Đạo hàm hàm hợp');
});

test('hai trình duyệt khác nhau không thấy tác vụ của nhau', async ({ browser }) => {
  const make = async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await openScreen(page);
    await page.getByRole('button', { name: 'Bài học mới' }).click();
    await page.getByLabel('Tên Bài học').fill('Bài riêng');
    await page.getByRole('button', { name: 'Lưu', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
    await allowRecovery(page);
    await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
    await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
    await expect(panel.getByLabel('Tác vụ tạo Dàn ý')).toBeVisible();
    return { context, page, panel };
  };
  const a = await make();
  const b = await make();
  const listA = await a.page.evaluate(async () => (await (await fetch('/api/v1/self-study/tasks')).json()).items.length);
  const listB = await b.page.evaluate(async () => (await (await fetch('/api/v1/self-study/tasks')).json()).items.length);
  expect([listA, listB]).toEqual([1, 1]);
  await a.context.close();
  await b.context.close();
});


// #82: an outline drafted from the person's documents. Synthetic files (the real teacher samples are MISSING, see PROGRESS.md); test provider, no model call.
function textPdf(lines) {
  const stream = `BT /F1 14 Tf 72 720 Td ${lines.map((line, at) => `${at ? '0 -24 Td ' : ''}(${line}) Tj`).join(' ')} ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, at) => { offsets.push(out.length); out += `${at + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { name: 'nguon-chu.pdf', mimeType: 'application/pdf', buffer: Buffer.from(out, 'latin1') };
}

const FORMATS = [
  { label: 'PPTX', file: () => pptxWithChart(), name: 'nguon-do-thi.pptx', facts: 1, pending: /0 đoạn chưa rõ và 1 hình chưa đối chiếu/, place: 'nguon-do-thi.pptx \\(Slide 2\\)' },
  { label: 'DOCX', file: () => docxWithRepeatedPicture(), name: 'nguon-hinh-lap.docx', facts: 2, pending: /0 đoạn chưa rõ và 2 hình chưa đối chiếu/, place: 'nguon-hinh-lap.docx \\(toàn tài liệu\\)' },
  { label: 'PDF có lớp chữ', file: () => textPdf(['Dao ham cua ham so y = x^2 la 2x']), name: 'nguon-chu.pdf', facts: 1, pending: /0 đoạn chưa rõ và 0 hình chưa đối chiếu/, place: 'nguon-chu.pdf \\(Trang 1\\)' },
];

for (const format of FORMATS) {
  test(`Dàn ý từ tài liệu ${format.label}: chỉ dữ kiện đã đối chiếu được gửi, Mục giữ nguồn và vị trí, vẫn là bản nháp để sửa`, async ({ page }) => {
    const created = [];
    page.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/self-study/tasks') created.push(JSON.parse(request.postData()));
    });
    await openScreen(page);
    await page.getByRole('button', { name: 'Bài học mới' }).click();
    await page.getByLabel('Tên Bài học').fill('Bài từ tài liệu');
    await page.getByLabel('Mục tiêu (mỗi dòng một mục tiêu)').fill('Cực trị của hàm số');
    await page.getByRole('button', { name: 'Lưu', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

    const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
    await allowRecovery(page);
    await panel.getByLabel('Chọn tài liệu nguồn cho Dàn ý').setInputFiles(format.file());
    const documentBox = panel.getByLabel(`Dữ kiện từ ${format.name}`);
    await expect(documentBox.getByText(`${format.facts} dữ kiện dùng được`)).toBeVisible();
    await expect(documentBox.getByText(format.pending)).toBeVisible(); // figures not yet confirmed wait; they are never sent
    await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
    await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
    await expect(panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' })).toBeVisible({ timeout: 15000 });

    expect(created).toHaveLength(1);
    const sent = created[0].targets[0].source_facts;
    expect(sent).toHaveLength(format.facts);
    expect(sent.every(fact => fact.status === 'clear' && fact.display_name === format.name)).toBe(true);

    await panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' }).click();
    await expect(panel.getByText('Đã áp dụng Dàn ý do AI tạo')).toBeVisible();
    const sourced = page.getByLabel(/^Nguồn của Mục/).first();
    await expect(sourced).toContainText(new RegExp(format.place));
    await expect(sourced).toContainText('Bản nháp');
    await expect(page.getByText('Dàn ý nháp', { exact: true })).toBeVisible(); // still editable and unconfirmed before scenes
    await expect(page.getByRole('button', { name: 'Xác nhận Dàn ý' })).toBeEnabled();
  });
}


// #86: from a sourced outline to scenes. Each Mục sends only the facts attached to it; a Mục with no source sends none. Test provider, synthetic file.
test('Cảnh từ Dàn ý có nguồn: dữ kiện đi kèm đúng Mục, Mục không nguồn không gửi dữ kiện, Cảnh giữ tham chiếu nguồn', async ({ page }) => {
  const tasks = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/self-study/tasks') tasks.push(JSON.parse(request.postData()));
  });
  await openScreen(page);
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Cảnh từ nguồn');
  await page.getByLabel('Mục tiêu (mỗi dòng một mục tiêu)').fill('Đọc đồ thị');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  const panel = page.getByRole('region', { name: 'Tạo Dàn ý bằng AI' });
  await allowRecovery(page);
  await panel.getByLabel('Chọn tài liệu nguồn cho Dàn ý').setInputFiles(pptxWithChart());
  await expect(panel.getByLabel('Dữ kiện từ nguon-do-thi.pptx')).toBeVisible();
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Dàn ý' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Dàn ý AI' }).click({ timeout: 15000 });
  await expect(page.getByLabel('Nguồn của Mục 2')).toContainText('nguon-do-thi.pptx (Slide 2)');
  await expect(page.getByLabel('Nguồn của Mục 1')).toHaveCount(0); // the Mục the model wrote on its own has no source
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByText('Dàn ý đã xác nhận', { exact: true })).toBeVisible();

  const scenes = page.getByRole('region', { name: 'Cảnh học' });
  await scenes.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await scenes.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await expect(scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' })).toBeVisible({ timeout: 15000 });
  const request = tasks.find(task => task.targets[0].kind === 'scenes').targets[0];
  expect(request.item_ids).toHaveLength(2);
  expect(request.source_facts).toHaveLength(1);
  expect(request.source_facts[0]).toMatchObject({ display_name: 'nguon-do-thi.pptx', status: 'clear', item_id: request.item_ids[1] });
  await scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click();
  await expect(scenes.getByLabel('Tài liệu nguồn của Cảnh')).toHaveCount(1);
  await expect(scenes.getByLabel('Tài liệu nguồn của Cảnh')).toContainText('nguon-do-thi.pptx (Slide 2)');
});
