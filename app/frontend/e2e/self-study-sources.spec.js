import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { docxWithRepeatedPicture, docxWithSamePageTwins, docxWithScripts, pptxWithChart } from './sourceFiles.js';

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

// W10 (B1): Word's x² and u₁ reach the source panel as clear text with their exponent and index, and Learn shows them as written in the document.
test('số mũ và chỉ số dưới của DOCX: đọc rõ, thêm vào Cảnh, Learn hiển thị đúng như tài liệu (W10)', async ({ page }) => {
  await lessonWithScenes(page);
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  const imported = page.waitForResponse(response => /\/api\/v1\/self-study\/sources$/.test(response.url()) && response.request().method() === 'POST');
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(docxWithScripts());
  const body = await (await imported).json();
  expect(body.units.map(unit => [unit.text, unit.status])).toEqual([['Cho hàm số y = x$^{2}$ + 1.', 'clear'], ['Số hạng u$_{1}$ = 3.', 'clear']]);
  const units = sources.getByRole('listitem', { name: /^Đoạn nguồn/ });
  await expect(units).toHaveCount(2);
  for (const at of [0, 1]) {
    await expect(units.nth(at)).toContainText('Đọc rõ');
    await units.nth(at).getByLabel(/^Thêm đoạn .* vào Cảnh/).selectOption({ index: 1 });
    await units.nth(at).getByRole('button', { name: /^Thêm đoạn/ }).click();
  }
  await expect(page.getByRole('region', { name: 'Cảnh học' }).getByLabel(/^Nội dung \d+ của Cảnh/).last()).toHaveValue('Số hạng u$_{1}$ = 3.');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  // each block is one step of Learn: walk to it, then read what is drawn
  const middles = {};
  for (const [lead, script, tex] of [['Cho hàm số y = x', '2', '^{2}'], ['Số hạng u', '1', '_{1}']]) {
    const paragraph = learn.locator('p', { hasText: lead });
    for (let step = 0; step < 20 && !(await paragraph.isVisible()); step += 1) await learn.getByRole('button', { name: 'Tiếp' }).click();
    await expect(paragraph).toBeVisible();
    await expect(paragraph.locator('.katex-html .msupsub')).toHaveText(script); // drawn raised or lowered by KaTeX, not as a plain digit
    await expect(paragraph.locator('.katex-mathml annotation')).toHaveText(tex);
    expect(await paragraph.textContent()).not.toContain('$'); // no source marker leaks onto the page
    const [glyph, base] = [await paragraph.locator('.msupsub').getByText(script, { exact: true }).boundingBox(), await paragraph.boundingBox()];
    middles[tex] = (glyph.y + glyph.height / 2) - (base.y + base.height / 2);
  }
  expect(middles['^{2}']).toBeLessThan(0); // the exponent sits above the middle of its line
  expect(middles['_{1}']).toBeGreaterThan(0); // the index sits below it
});

// #95: a source stored before re-extraction existed is extracted again when the same file is imported. A Bài học that
// already copied the old snapshot/crop ids must keep opening the same document, page and picture in Learn.
// Every case of a run shares one config dir and owners differ per case. Since W8 the same file has the same source id for every owner, so the folder is found
// by the id AND by the original-file asset id the server returned: that one is minted per owner and import, so exactly one folder of the run has it.
function storedSource(sourceId, originalAssetId) {
  const dir = process.env.LESSONAI_CONFIG_DIR;
  if (!dir) throw new Error('Chạy E2E với LESSONAI_CONFIG_DIR="$(mktemp -d)" (AGENTS.md mục 6): ca này sửa meta.json của nguồn trong thư mục cấu hình của lượt chạy.');
  const found = [];
  const walk = folder => { for (const entry of fs.readdirSync(folder, { withFileTypes: true })) { const full = path.join(folder, entry.name); if (entry.isDirectory()) walk(full); else if (entry.name === 'meta.json') found.push(full); } };
  walk(path.join(dir, 'self_study_sources'));
  const [file, ...others] = found.filter(entry => path.basename(path.dirname(entry)) === sourceId && JSON.parse(fs.readFileSync(entry, 'utf8')).response.source.original_asset_id === originalAssetId);
  expect(file, `meta.json của nguồn ${sourceId}`).toBeTruthy();
  expect(others).toEqual([]);
  return file;
}

// Through the context's request client, not the page: the browser may serve an image it already loaded from its own cache even when the server no longer has it.
const sha256Of = async (page, url) => {
  const response = await page.request.get(url);
  expect(response.status(), url).toBe(200);
  return createHash('sha256').update(await response.body()).digest('hex');
};

// Since #84 the viewer opens the copy this browser kept (a blob: URL), so the ids the Bài học points at are read from what it stored,
// and the server's file for each id is fetched directly: that is what this test is about (the server keeps the old assets).
const storedFigure = page => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('lessonai-self-study');
  open.onsuccess = () => {
    const all = open.result.transaction('lessons').objectStore('lessons').getAll();
    all.onsuccess = () => {
      const [block] = all.result.flatMap(row => row.versions.flatMap(version => version.scenes.flatMap(scene => scene.blocks))).filter(entry => entry.kind === 'source_figure');
      open.result.close();
      resolve({ crop: `/api/v1/self-study/sources/${block.source_id}/assets/${block.crop.asset_id}`, page: `/api/v1/self-study/sources/${block.source_id}/assets/${block.page_asset_id}` });
    };
  };
  open.onerror = () => reject(open.error);
}));

// The bytes the picture on screen really has, whatever its URL (server or blob:).
const shownSha256 = (image) => image.evaluate(async element => {
  const bytes = await (await fetch(element.src)).arrayBuffer();
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
});

async function openFigureInLearn(page) {
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  while (await learn.getByRole('button', { name: 'Trước' }).isEnabled()) await learn.getByRole('button', { name: 'Trước' }).click();
  const figure = learn.getByRole('figure', { name: 'Hình từ nguồn nguon-hai-hinh-cung-trang.docx' });
  while (!(await figure.isVisible())) await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect.poll(() => figure.getByRole('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await figure.getByRole('button', { name: 'Mở nguồn gốc' }).click();
  const dialog = figure.getByRole('dialog');
  await expect(dialog).toContainText('nguon-hai-hinh-cung-trang.docx');
  await expect(dialog).toContainText('Trang 1');
  const pageImage = dialog.getByRole('img', { name: /^Trang 1 của / });
  await expect.poll(() => pageImage.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  const urls = await storedFigure(page);
  const hashes = { crop: await sha256Of(page, urls.crop), page: await sha256Of(page, urls.page) };
  const shown = { crop: await shownSha256(figure.getByRole('img', { name: /^Hình từ / })), page: await shownSha256(pageImage) };
  expect(shown).toEqual(hashes); // the picture on screen is exactly what the server serves for the ids the Bài học points at
  return { learn, urls, hashes };
}

test('nguồn được trích xuất lại: Bài học đã gắn hình vẫn mở đúng tài liệu, trang và hình cũ trong Learn (#95)', async ({ page }) => {
  await lessonWithScenes(page);
  const sources = page.getByRole('region', { name: 'Nguồn tài liệu' });
  const first = page.waitForResponse(response => /\/api\/v1\/self-study\/sources$/.test(response.url()) && response.request().method() === 'POST');
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(docxWithSamePageTwins());
  const firstImport = (await (await first).json()).source;
  const sourceId = firstImport.source_id;
  const imported = sources.getByLabel('Nguồn nguon-hai-hinh-cung-trang.docx');
  const cards = imported.getByRole('listitem', { name: /^Hình / }).filter({ hasText: 'cần đối chiếu nguồn' });
  await expect(cards).toHaveCount(2);
  const card = imported.getByRole('listitem', { name: await cards.first().getAttribute('aria-label') });
  await card.getByLabel(/^Chọn đúng vị trí của Hình/).selectOption({ index: 2 });
  await card.getByRole('checkbox', { name: /Tôi đã đối chiếu với nguồn gốc/ }).check();
  await card.getByRole('button', { name: /^Xác nhận Hình/ }).click();
  await expect(card.getByText('Đã đối chiếu')).toBeVisible();
  await card.getByLabel(/^Gắn Hình .* vào Cảnh/).selectOption({ index: 1 });
  await card.getByRole('checkbox', { name: /Khối 2/ }).check();
  await card.getByRole('button', { name: /^Gắn hình/ }).click();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  const before = await openFigureInLearn(page);
  await before.learn.getByRole('button', { name: 'Về workspace' }).click();

  // The source on disk looks like one stored before #95: no extraction_version, no figure fingerprints.
  const metaFile = storedSource(sourceId, firstImport.original_asset_id);
  const stored = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  const oldSnapshot = stored.response.source.render_snapshot.asset_id;
  expect(oldSnapshot).toBeTruthy();
  delete stored.extraction_version; delete stored.fingerprints;
  fs.writeFileSync(metaFile, JSON.stringify(stored));

  const reimported = page.waitForResponse(response => /\/api\/v1\/self-study\/sources$/.test(response.url()) && response.request().method() === 'POST');
  await sources.getByLabel('Chọn tệp nguồn').setInputFiles(docxWithSamePageTwins());
  const body = await (await reimported).json();
  await expect(sources.getByRole('status').filter({ hasText: 'Nguồn được trích xuất lại' }).first()).toBeVisible(); // the person is told
  expect(body.warnings.some(warning => warning.startsWith('source_reextracted'))).toBe(true);
  expect(body.source.render_snapshot.asset_id).not.toBe(oldSnapshot); // it really was extracted again: a new snapshot exists
  const after = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  expect(Object.keys(after.assets)).toEqual(expect.arrayContaining([oldSnapshot, ...Object.keys(stored.assets)])); // nothing of the old extraction was removed

  const again = await openFigureInLearn(page);
  expect(again.urls).toEqual(before.urls); // the Bài học still points at the old crop and the old page
  expect(again.hashes).toEqual(before.hashes); // and the server still serves the very same bytes for them
  const newPages = body.references.flatMap(reference => [reference.page_asset_id, ...reference.candidates.map(entry => entry.page_asset_id)]).filter(Boolean);
  expect(newPages.length).toBeGreaterThan(0);
  expect(newPages.some(asset => again.urls.page.endsWith(`/${asset}`))).toBe(false); // the lesson keeps its own copy of the page, not the one the new extraction made
});
