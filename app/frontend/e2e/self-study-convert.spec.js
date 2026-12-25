import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';

// T13 #75: a Bài giảng bản 3 saved by the old workbench becomes a NEW Bài học tự học; the old record stays as it was.
const el = (element_id, type, extra = {}) => ({ element_id, type, x: 100, y: 100, w: 400, h: 100, reveal: 0, parts: 1, ...extra });
const lesson = {
  schema_version: 3, project_id: 'ban-3-e2e', title: 'Đạo hàm cũ',
  outline: { items: [{ item_id: 'i1', activity: 'Hình thành kiến thức', kind: 'Kiến thức trọng tâm', title: 'Định nghĩa', points: ['Ý chính'], slide_count: 1, minutes: 10, visuals: [], needs_review: false }] },
  deck: { revision: 1, slides: [{ slide_id: 's1', item_id: 'i1', layout: 'Tiêu đề', notes: 'Nhắc lớp', elements: [
    el('t', 'title', { text: 'Định nghĩa đạo hàm' }), el('p', 'paragraph', { text: 'Đạo hàm là giới hạn của tỉ số.' }), el('img', 'image', { src: 'data:image/png;base64,AAAA', alt: 'Sơ đồ' })] }] },
  annotations: {}, polls: {},
};

test('chuyển Bài giảng cũ: báo cáo nêu phần chưa chuyển, tạo bản sao cần xem lại, bản gốc không đổi', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(record => new Promise((resolve, reject) => {
    const open = indexedDB.open('lessonai-projects', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('projects', { keyPath: 'project_id' });
    open.onsuccess = () => {
      const tx = open.result.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({ ...record, _storage_revision: 1 });
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), lesson);
  const readOriginal = () => page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('lessonai-projects', 1);
    open.onsuccess = () => { const get = open.result.transaction('projects').objectStore('projects').get('ban-3-e2e'); get.onsuccess = () => { open.result.close(); resolve(JSON.stringify(get.result)); }; };
  }));
  const before = await readOriginal();

  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Chuyển từ Bài giảng cũ' }).click();
  const panel = page.getByRole('region', { name: 'Chuyển Bài giảng cũ' });
  await panel.getByRole('button', { name: 'Chuyển Đạo hàm cũ' }).click();
  const report = panel.getByLabel('Báo cáo chuyển đổi');
  await expect(report).toContainText('1 Mục, 1 Cảnh, 1 khối nội dung đã chuyển. 2 phần chưa chuyển được');
  await expect(report.getByLabel('Phần chưa chuyển được')).toContainText('Ảnh "Sơ đồ" chưa chuyển được');
  await expect(report.getByLabel('Phần chưa chuyển được')).toContainText('Ghi chú của giáo viên');
  const reportDownload = page.waitForEvent('download');
  await report.getByRole('button', { name: 'Tải báo cáo chuyển đổi' }).click();
  expect((await reportDownload).suggestedFilename()).toMatch(/^bao-cao-chuyen-doi-/);

  await report.getByRole('button', { name: 'Tạo Bài học tự học từ bản sao' }).click();
  await expect(panel.getByRole('status')).toContainText('Bài giảng gốc không đổi');
  await panel.getByRole('button', { name: 'Đóng' }).click();
  await page.getByRole('button', { name: 'Đạo hàm cũ', exact: true }).click();
  await expect(page.getByLabel('Tên Bài học')).toHaveValue('Đạo hàm cũ');
  expect(await readOriginal()).toBe(before); // bản gốc không đổi một byte
});

// ---- #75: ảnh raster thật đi qua chuyển đổi, lưu, mở Learn; dữ liệu hỏng không hiện; quota và nhiều tab ----
import { IMAGES, JPEG_URL, PNG_URL, WEBP_URL, dataUrl } from '../tests/helpers/userImages.js';

const imageLesson = {
  schema_version: 3, project_id: 'ban-3-anh', title: 'Bài có ảnh',
  outline: { items: [{ item_id: 'i1', activity: 'Hình thành kiến thức', kind: 'Kiến thức trọng tâm', title: 'Đồ thị', points: ['Ý chính'], slide_count: 1, minutes: 10, visuals: [], needs_review: false }] },
  deck: { revision: 1, slides: [{ slide_id: 's1', item_id: 'i1', layout: 'Tiêu đề', notes: '', elements: [
    el('t', 'title', { text: 'Đồ thị hàm số' }), el('a', 'paragraph', { text: 'Trước ảnh đã sửa tay.' }),
    el('png', 'image', { src: PNG_URL, alt: 'Ảnh PNG đồ thị' }), el('jpg', 'image', { src: JPEG_URL, alt: '' }), el('webp', 'image', { src: WEBP_URL, alt: 'Ảnh WebP' }),
    el('bad', 'image', { src: dataUrl('image/gif', IMAGES.gif), alt: 'Ảnh GIF' }), el('z', 'paragraph', { text: 'Sau ảnh.' })] }] },
  annotations: {}, polls: {},
};

const seed = (page, record) => page.evaluate(entry => new Promise((resolve, reject) => {
  const open = indexedDB.open('lessonai-projects', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('projects', { keyPath: 'project_id' });
  open.onsuccess = () => {
    const tx = open.result.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({ ...entry, _storage_revision: 1 });
    tx.oncomplete = () => { open.result.close(); resolve(); };
    tx.onerror = () => reject(tx.error);
  };
}), record);

async function openConverter(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Chuyển từ Bài giảng cũ' }).click();
  return page.getByRole('region', { name: 'Chuyển Bài giảng cũ' });
}
const readOriginal = (page, id) => page.evaluate(key => new Promise(resolve => {
  const open = indexedDB.open('lessonai-projects', 1);
  open.onsuccess = () => { const get = open.result.transaction('projects').objectStore('projects').get(key); get.onsuccess = () => { open.result.close(); resolve(JSON.stringify(get.result)); }; };
}), id);

test('ảnh thật qua chuyển đổi hiện đúng thứ tự trong Learn với nhãn chưa đối chiếu; ảnh GIF bị báo và không hiện', async ({ page }) => {
  await page.goto('/');
  await seed(page, imageLesson);
  const before = await readOriginal(page, 'ban-3-anh');
  const panel = await openConverter(page);
  await panel.getByRole('button', { name: 'Chuyển Bài có ảnh' }).click();
  const report = panel.getByLabel('Báo cáo chuyển đổi');
  await expect(report).toContainText('1 Mục, 1 Cảnh, 5 khối nội dung đã chuyển. 1 phần chưa chuyển được');
  await expect(report.getByLabel('Phần chưa chuyển được')).toContainText('Ảnh "Ảnh GIF" chưa chuyển được');
  await report.getByRole('button', { name: 'Tạo Bài học tự học từ bản sao' }).click();
  await expect(panel.getByRole('status')).toContainText('Bài giảng gốc không đổi');
  await panel.getByRole('button', { name: 'Đóng' }).click();
  await page.getByRole('button', { name: 'Bài có ảnh', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText('Bước 1/5')).toBeVisible();
  await expect(learn.getByText('Trước ảnh đã sửa tay.')).toBeVisible();
  const expected = [['Ảnh PNG đồ thị', 'image/png'], ['Ảnh từ Bài giảng cũ (không có mô tả)', 'image/jpeg'], ['Ảnh WebP', 'image/webp']];
  for (const [at, [alt, mime]] of expected.entries()) {
    await learn.getByRole('button', { name: 'Tiếp' }).click();
    await expect(learn.getByText(`Bước ${at + 2}/5`)).toBeVisible();
    const image = learn.getByRole('img', { name: alt });
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute('src', new RegExp(`^data:${mime};base64,`));
    expect(await image.evaluate(node => [node.complete, node.naturalWidth, node.naturalHeight])).toEqual([true, 12, 8]); // trình duyệt giải mã được ảnh thật
    await expect(learn.getByText('Ảnh từ Bài giảng cũ — chưa đối chiếu nguồn')).toBeVisible();
    await expect(learn.getByText('Nguồn: nhập từ bài cũ · chưa có giáo viên duyệt')).toBeVisible();
  }
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByText('Sau ảnh.')).toBeVisible();
  await expect(learn.getByRole('img')).toHaveCount(0);
  expect(await readOriginal(page, 'ban-3-anh')).toBe(before);
});

test('ảnh bị sửa ngoài ứng dụng (sai SHA-256): Bài học không mở được và không có ảnh nào hiện', async ({ page }) => {
  await page.goto('/');
  await seed(page, { ...imageLesson, project_id: 'ban-3-hong', title: 'Bài ảnh hỏng' });
  const panel = await openConverter(page);
  await panel.getByRole('button', { name: 'Chuyển Bài ảnh hỏng' }).click();
  await panel.getByLabel('Báo cáo chuyển đổi').getByRole('button', { name: 'Tạo Bài học tự học từ bản sao' }).click();
  await expect(panel.getByRole('status')).toContainText('Bài giảng gốc không đổi');
  await page.evaluate(sha => new Promise((resolve, reject) => {
    const open = indexedDB.open('lessonai-self-study'); // the database's current version (3 since #84); this test only touches `lessons`
    open.onsuccess = () => {
      const tx = open.result.transaction('lessons', 'readwrite');
      const store = tx.objectStore('lessons');
      const all = store.getAll();
      all.onsuccess = () => {
        const row = all.result.find(entry => entry.lesson.title === 'Bài ảnh hỏng');
        row.versions[0].scenes[0].blocks.find(block => block.kind === 'user_image').image.sha256 = sha; // hash không còn khớp byte đã lưu
        store.put(row);
      };
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), '0'.repeat(64));
  await page.reload();
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Bài ảnh hỏng', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('SHA-256 của ảnh không khớp');
  await expect(page.getByRole('img')).toHaveCount(0);
});

test('hết dung lượng khi lưu rồi thử lại; hai tab cùng chuyển: không ghi dở, hai bản sao riêng, bản gốc nguyên vẹn', async ({ context, page }) => {
  await page.goto('/');
  await seed(page, { ...imageLesson, project_id: 'ban-3-quota', title: 'Bài quota' });
  const before = await readOriginal(page, 'ban-3-quota');
  const panel = await openConverter(page);
  await panel.getByRole('button', { name: 'Chuyển Bài quota' }).click();
  await page.evaluate(() => { // trình duyệt báo hết dung lượng đúng một lần khi ghi vào kho tự học
    const put = IDBObjectStore.prototype.put;
    let armed = true;
    IDBObjectStore.prototype.put = function patched(...args) {
      if (armed && this.name === 'lessons') { armed = false; throw new DOMException('quota', 'QuotaExceededError'); }
      return put.apply(this, args);
    };
  });
  const save = panel.getByLabel('Báo cáo chuyển đổi').getByRole('button', { name: 'Tạo Bài học tự học từ bản sao' });
  await save.click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel.getByRole('status')).toHaveCount(0);
  expect(await readOriginal(page, 'ban-3-quota')).toBe(before);
  await save.click(); // thử lại cùng bản xem trước
  await expect(panel.getByRole('status')).toContainText('Bài giảng gốc không đổi');

  const other = await context.newPage();
  const second = await openConverter(other);
  await second.getByRole('button', { name: 'Chuyển Bài quota' }).click();
  await second.getByLabel('Báo cáo chuyển đổi').getByRole('button', { name: 'Tạo Bài học tự học từ bản sao' }).click();
  await expect(second.getByRole('status')).toContainText('Bài giảng gốc không đổi');
  await second.getByRole('button', { name: 'Đóng' }).click();
  await expect(other.getByRole('button', { name: 'Bài quota', exact: true })).toHaveCount(2); // hai bản sao riêng
  expect(await readOriginal(other, 'ban-3-quota')).toBe(before);
});

test('slide dài hơn 12 khối: báo cáo nêu việc tách, các Cảnh liền nhau đúng thứ tự, bản gốc không đổi (#93)', async ({ page }) => {
  await page.goto('/');
  const paragraphs = Array.from({ length: 14 }, (_, at) => el(`p${at}`, 'paragraph', { text: `Đoạn số ${at + 1}` }));
  const long = { ...imageLesson, project_id: 'ban-3-dai', title: 'Bài slide dài', deck: { ...imageLesson.deck, slides: [{ ...imageLesson.deck.slides[0], elements: [el('t', 'title', { text: 'Slide dài' }), ...paragraphs] }] } };
  await seed(page, long);
  const before = await readOriginal(page, 'ban-3-dai');
  const panel = await openConverter(page);
  await panel.getByRole('button', { name: 'Chuyển Bài slide dài' }).click();
  const report = panel.getByLabel('Báo cáo chuyển đổi');
  await expect(report).toContainText('2 Cảnh, 14 khối nội dung đã chuyển');
  await expect(report.getByLabel('Slide được tách thành nhiều Cảnh')).toContainText('Slide dài: 14 khối thành 2 Cảnh liền nhau theo thứ tự gốc.');
  await report.getByRole('button', { name: 'Tạo Bài học tự học từ bản sao' }).click();
  await expect(panel.getByRole('status')).toContainText('Bài giảng gốc không đổi');
  expect(await readOriginal(page, 'ban-3-dai')).toBe(before);
});

test('Bài giảng v3 trên 12 khối: qua chuyển đổi, Cảnh tách vẫn dựng hình Toán thật trong Learn bằng API render thật (#93)', async ({ page }) => {
  await page.goto('/');
  const lesson = { ...imageLesson, project_id: 'ban-3-hinh', title: 'Bài dài có hình',
    outline: { items: [{ ...imageLesson.outline.items[0], visuals: [{ visual_id: 'v1', kind: 'graph', origin: 'ai', status: 'proposed', data: { expression: 'x^2', domain: '' } }] }] },
    deck: { ...imageLesson.deck, slides: [{ ...imageLesson.deck.slides[0], elements: [el('t', 'title', { text: 'Slide dài' }),
      ...Array.from({ length: 11 }, (_, at) => el(`p${at}`, 'paragraph', { text: `Đoạn số ${at + 1}` })),
      el('g', 'graph', { visual_id: 'v1' }), el('c', 'caption', { text: 'Hình 1: đồ thị x^2' }), el('z', 'paragraph', { text: 'Đoạn cuối' })] }] } };
  await seed(page, lesson);
  const before = await readOriginal(page, 'ban-3-hinh');
  const panel = await openConverter(page);
  await panel.getByRole('button', { name: 'Chuyển Bài dài có hình' }).click();
  await expect(panel.getByLabel('Slide được tách thành nhiều Cảnh')).toContainText('Slide dài: 14 khối thành 2 Cảnh liền nhau');
  await panel.getByLabel('Báo cáo chuyển đổi').getByRole('button', { name: 'Tạo Bài học tự học từ bản sao' }).click();
  await expect(panel.getByRole('status')).toContainText('Bài giảng gốc không đổi');
  await panel.getByRole('button', { name: 'Đóng' }).click();
  await page.getByRole('button', { name: 'Bài dài có hình', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  const calls = [];
  page.on('request', request => { if (request.method() === 'POST' && /\/visuals\/(authorize|render)$/.test(request.url())) calls.push({ step: request.url().split('/').pop(), body: request.postDataJSON() }); });
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await learn.getByRole('navigation', { name: 'Các phần' }).getByRole('button', { name: 'Slide dài (2/2)' }).click();
  await allowRecovery(page);
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^2' })).toBeVisible(); // renderer thật, không có hình thay thế
  const d = await learn.getByTestId('wb-graph-curve').first().getAttribute('d');
  expect((d.match(/[ML]/g) ?? []).length).toBeGreaterThan(20);
  await expect(learn.getByText(/Bản nháp, chưa được kiểm hết/)).toBeVisible();
  await expect(learn.getByText(/Đã xác nhận chuyên môn/)).toHaveCount(0);
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  const caption = learn.locator('p').filter({ hasText: 'Hình 1: đồ thị' }); // chú thích đi ngay sau hình, cùng Cảnh
  await expect(caption).toBeVisible();
  await expect(caption.locator('.katex annotation')).toHaveText('x^2'); // x^2 viết ngoài $ được dàn thành công thức
  await expect(caption.locator('.inline-math-container > span').first()).toHaveText('Hình 1: đồ thị');
  const authorize = calls.find(call => call.step === 'authorize');
  expect(authorize.body.scene.blocks.length).toBeLessThanOrEqual(12);
  expect(authorize.body.scene.blocks).toHaveLength(3);
  expect(authorize.body.scene.title).toBe('Slide dài (2/2)');
  expect(await readOriginal(page, 'ban-3-hinh')).toBe(before);
});
