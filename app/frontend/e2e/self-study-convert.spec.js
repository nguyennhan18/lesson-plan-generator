import { test, expect } from '@playwright/test';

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
