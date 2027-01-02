import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';

// M2: what the teacher made survives a full browser storage and a second tab, checked in a real browser. The unit tests of the same rules are in
// tests/storage-full.test.js. A genuinely full DISK cannot be set up on CI: how Chrome reports it was measured by hand and is imitated there.

/**
 * Chrome's own limit for this site, set through DevTools. Chrome remembers the space left for up to 30 seconds, so the limit is low from the start,
 * and fill() also asks for one item larger than that: Chrome then looks at the real limit again. Both refusals are checked before the test goes on.
 */
async function storageOf(page, baseURL) {
  const START = 8_000_000;
  const devtools = await page.context().newCDPSession(page);
  const limit = quotaSize => devtools.send('Storage.overrideQuotaForOrigin', { origin: new URL(baseURL).origin, quotaSize });
  await limit(START);
  const write = bytes => page.evaluate(size => new Promise(resolve => {
    const opening = indexedDB.open('e2e-filler', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('items');
    opening.onsuccess = () => {
      const tx = opening.result.transaction('items', 'readwrite');
      tx.objectStore('items').put(crypto.getRandomValues(new Uint8Array(1000)).toString().padEnd(size, '#'), 'item');
      tx.onabort = () => { opening.result.close(); resolve(tx.error?.name); };
      tx.oncomplete = () => { opening.result.close(); resolve('stored'); };
    };
  }), bytes);
  return {
    async fill() {
      await limit(1);
      expect([await write(START + 1_000_000), await write(1000)]).toEqual(['QuotaExceededError', 'QuotaExceededError']);
    },
    free: () => limit(10_000_000_000),
  };
}

// ---- Bàn làm việc ----

const lessonFile = () => ({
  schema_version: 3, project_id: 'e2e-bo-nho', title: 'Khảo sát hàm số bậc ba', level: 'Trung bình',
  outline: { items: [{ item_id: 'm1', activity: 'Khởi động', kind: 'Mở đầu', title: 'Mở đầu', points: [], slide_count: 1, minutes: 2 }] },
  deck: { slides: [{ slide_id: 's1', item_id: 'm1', layout: 'Mở đầu', elements: [{ element_id: 'e1', type: 'title', x: 120, y: 280, w: 1360, h: 220, text: 'Tiêu đề gốc' }] }] },
});
const canvas = page => page.getByTestId('wb-canvas');
const notice = page => page.getByRole('alert');
const savedLessons = page => page.getByRole('complementary', { name: 'Bài giảng đã lưu' });
const toList = page => page.getByRole('navigation', { name: 'Đường dẫn' }).getByRole('button', { name: 'Bài giảng' }).click();

async function importLesson(page, lesson) {
  await page.getByRole('button', { name: 'Tệp', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Nhập tệp JSON bản 3…' }).click();
  await (await chooser).setFiles({ name: 'bai.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(lesson)) });
  await expect(canvas(page)).toBeVisible();
}

async function editTitle(page, elementId, text) {
  await canvas(page).locator(`[data-element-id="${elementId}"]`).dblclick();
  const box = canvas(page).getByLabel('Sửa nội dung phần tử trên canvas');
  await box.fill(text);
  await box.blur();
  await expect(canvas(page)).toContainText(text);
  await expect(page.getByLabel('Nội dung chữ')).toHaveValue(text); // the panel follows the slide, so saving it cannot put the old text back
}

/** What IndexedDB holds under this ID, as text. */
const stored = (page, projectId) => page.evaluate(id => new Promise(resolve => {
  const opening = indexedDB.open('lessonai-projects', 1);
  opening.onsuccess = () => {
    const read = opening.result.transaction('projects').objectStore('projects').get(id);
    read.onsuccess = () => { opening.result.close(); resolve(JSON.stringify(read.result ?? null)); };
  };
}), projectId);
const expectStored = (page, projectId, text) => expect.poll(() => stored(page, projectId)).toContain(text);

test('bộ nhớ đầy thật: Bản soạn còn nguyên, chỉ bỏ khi giáo viên chọn, và lưu lại được khi có chỗ', async ({ page, baseURL }) => {
  const storage = await storageOf(page, baseURL);
  await page.goto('/');
  await importLesson(page, lessonFile());
  await expectStored(page, 'e2e-bo-nho', 'Tiêu đề gốc');
  await storage.fill();
  await editTitle(page, 'e1', 'Sửa lúc bộ nhớ đầy');
  await expect(notice(page)).toContainText('Chưa lưu: bộ nhớ trình duyệt đã hết dung lượng. Bản soạn vẫn đang mở');
  await expect(notice(page)).toContainText('Đừng xóa dữ liệu duyệt web');
  await toList(page);
  await expect(notice(page)).toContainText('Bản soạn đang mở chưa được lưu.');
  await expect(notice(page).getByRole('button', { name: 'Bỏ bản đang mở' })).toBeVisible();
  await expect(canvas(page)).toContainText('Sửa lúc bộ nhớ đầy'); // trying to leave drops nothing

  await storage.free();
  await notice(page).getByRole('button', { name: 'Lưu lại' }).click();
  await expectStored(page, 'e2e-bo-nho', 'Sửa lúc bộ nhớ đầy'); // the notice goes when the save starts, so it does not say the save is done
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await savedLessons(page).getByRole('button', { name: /Khảo sát hàm số bậc ba/ }).click();
  await expect(canvas(page)).toContainText('Sửa lúc bộ nhớ đầy');
});

test('dự án bản 2: chuyển lúc đầy không báo là đã chuyển, và bấm lại dự án cũ không đè phần đã sửa', async ({ page, baseURL }) => {
  const storage = await storageOf(page, baseURL);
  await page.goto('/');
  await expect(savedLessons(page)).toContainText('Chưa có Bài giảng bản 3 nào');
  await page.evaluate(project => new Promise((resolve, reject) => { // as the old studio left it
    const opening = indexedDB.open('lessonai-projects', 1);
    opening.onsuccess = () => {
      const tx = opening.result.transaction('projects', 'readwrite');
      tx.objectStore('projects').put(project);
      tx.oncomplete = () => { opening.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }), { schema_version: 2, project_id: 'e2e-cu', title: 'Bài cũ', _storage_revision: 3, deck: { presentation_title: 'Bài cũ', slides: [{ slide_id: 'v1', type: 'TITLE_SLIDE', title: 'Mở đầu bản 2', bullet_points: [] }] } });
  await page.reload();
  const old = savedLessons(page).getByRole('button', { name: /bấm để chuyển sang bản 3/ });
  await expect(old).toBeVisible();

  await storage.fill();
  await old.click();
  await expect(notice(page)).toContainText('Chưa lưu: bộ nhớ trình duyệt đã hết dung lượng');
  await storage.free();
  await notice(page).getByRole('button', { name: 'Lưu lại' }).click();
  await expect(notice(page)).toContainText('Đã chuyển dự án bản 2 sang Bài giảng bản 3');

  await editTitle(page, 'v1-title', 'Giáo viên đã sửa');
  await expectStored(page, 'e2e-cu-v3', 'Giáo viên đã sửa');
  await toList(page);
  await old.click();
  await expect(notice(page)).toContainText('đã được chuyển từ trước');
  await expect(canvas(page)).toContainText('Giáo viên đã sửa');
  await expectStored(page, 'e2e-cu-v3', 'Giáo viên đã sửa');
  await expectStored(page, 'e2e-cu', 'Mở đầu bản 2');
});

test('hai tab cùng một Bài giảng: báo đúng và chọn được bản cần giữ, không tab nào kẹt', async ({ context }) => {
  const [first, second] = [await context.newPage(), await context.newPage()];
  await first.goto('/');
  await importLesson(first, lessonFile());
  await expectStored(first, 'e2e-bo-nho', 'Tiêu đề gốc');
  await second.goto('/');
  await savedLessons(second).getByRole('button', { name: /Khảo sát hàm số bậc ba/ }).click();

  await editTitle(first, 'e1', 'Bản của tab một');
  await expectStored(first, 'e2e-bo-nho', 'Bản của tab một');
  await editTitle(second, 'e1', 'Bản của tab hai');
  await expect(notice(second)).toContainText('đã được sửa ở tab khác');
  await toList(second);
  await expect(notice(second)).toContainText('Hãy chọn bản cần giữ trước khi mở bài khác');
  await notice(second).getByRole('button', { name: 'Ghi đè bằng bản ở tab này' }).click();
  await expect(notice(second)).toHaveCount(0);
  await expectStored(second, 'e2e-bo-nho', 'Bản của tab hai');

  await editTitle(first, 'e1', 'Tab một sửa tiếp');
  await notice(first).getByRole('button', { name: 'Lấy bản đã lưu ở tab kia' }).click();
  await expect(notice(first)).toHaveCount(0);
  await expect(canvas(first)).toContainText('Bản của tab hai');
  await expect(first.getByLabel('Nội dung chữ')).toHaveValue('Bản của tab hai');
  await editTitle(first, 'e1', 'Soạn tiếp bình thường');
  await expectStored(first, 'e2e-bo-nho', 'Soạn tiếp bình thường');
});

// ---- Bài học tự học ----

const openSelfStudy = async page => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
};
const isSaved = page => expect(page.getByRole('status').filter({ hasText: /^Đã lưu$/ })).toBeVisible(); // the whole text: a note can begin with these words too
const lessonList = page => page.getByRole('list', { name: 'Bài học tự học đã lưu' });

test('học lúc bộ nhớ đầy: «Về workspace» hỏi trước khi bỏ câu trả lời, có chỗ thì lưu xong mới về', async ({ page, baseURL }) => {
  const storage = await storageOf(page, baseURL);
  await openSelfStudy(page);
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Học lúc đầy');
  await page.getByRole('button', { name: 'Thêm Mục' }).click();
  await page.getByLabel('Tiêu đề Mục 1').fill('Sự biến thiên');
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await isSaved(page);
  const scenes = page.getByRole('region', { name: 'Cảnh học' });
  await allowRecovery(page);
  await scenes.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await scenes.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await scenes.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(scenes.getByText('Đã áp dụng 1 kết quả Cảnh do AI tạo')).toBeVisible();
  await isSaved(page);

  await storage.fill();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  const back = learn.getByRole('button', { name: '← Về workspace' });
  const firstAnswer = learn.getByText(/Lượt 1: Phương án A/);
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await learn.getByLabel('Phương án A').check();
  await learn.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(learn.getByLabel('Lưu lịch sử học')).toContainText('1 thao tác chưa lưu');

  await back.click();
  const ask = page.getByRole('dialog', { name: 'Phần vừa học chưa được lưu' });
  await expect(ask).toContainText('Còn 1 thao tác học');
  await ask.getByRole('button', { name: 'Ở lại' }).click();
  await expect(firstAnswer).toBeVisible();

  await back.click();
  await expect(ask).toBeVisible(); // leaving tries to save once more by itself, so the space comes back only after that failed
  await storage.free();
  await ask.getByRole('button', { name: 'Lưu lại rồi về workspace' }).click();
  await expect(scenes).toBeVisible();
  await openSelfStudy(page); // a fresh page: only what was stored is there
  await lessonList(page).getByRole('button', { name: 'Học lúc đầy' }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(firstAnswer).toBeVisible();
});

test('hai tab cùng một Bài học: lưu thành Bài học riêng thì cả hai bản đều còn', async ({ context }) => {
  const [first, second] = [await context.newPage(), await context.newPage()];
  await openSelfStudy(first);
  await first.getByRole('button', { name: 'Bài học mới' }).click();
  await first.getByLabel('Tên Bài học').fill('Hàm số');
  await first.getByRole('button', { name: 'Lưu', exact: true }).click();
  await isSaved(first);
  await openSelfStudy(second);
  await lessonList(second).getByRole('button', { name: 'Hàm số' }).click();

  await first.getByLabel('Tên Bài học').fill('Hàm số, tab một');
  await first.getByRole('button', { name: 'Lưu', exact: true }).click();
  await isSaved(first);
  await second.getByLabel('Tên Bài học').fill('Hàm số, tab hai');
  await second.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(second.getByRole('alert')).toContainText('đã được sửa ở tab khác');
  await second.getByRole('button', { name: 'Lưu thành Bài học riêng' }).click();
  await expect(second.getByText('Đã lưu thành Bài học riêng «Hàm số, tab hai (bản riêng)»')).toBeVisible();
  await expect(second.getByRole('alert')).toHaveCount(0);

  await second.getByLabel('Tên Bài học').fill('Hàm số, bài thứ hai'); // the editor now works on the new lesson
  await second.getByRole('button', { name: 'Lưu', exact: true }).click();
  await isSaved(second);
  await second.getByRole('button', { name: 'Danh sách', exact: true }).click();
  await expect(lessonList(second).getByRole('button')).toHaveText(['Hàm số, bài thứ hai', 'Hàm số, tab một']);
});

test('Khóa học: bấm liền tay không bị báo là tab khác; tab khác sửa thì danh sách lấy bản mới để làm lại', async ({ context }) => {
  const [first, second] = [await context.newPage(), await context.newPage()];
  const names = ['Bài một', 'Bài hai', 'Bài ba'];
  const id = (kind, at) => `${String(kind).repeat(8)}-aaaa-4aaa-8aaa-${String(at).repeat(12)}`;
  const pack = {
    format: 'lessonai-self-study', schema_version: 1, progress: [], attempts: [], sources: [], assets: [],
    lessons: names.map((title, at) => ({ lesson_id: id(1, at), revision: 1, title, goals: [], prerequisite_notes: [], active_version_id: id(2, at) })),
    lesson_versions: names.map((_, at) => ({ version_id: id(2, at), lesson_id: id(1, at), created_at: '2027-01-02T00:00:00.000Z', outline_status: 'draft', items: [], scenes: [] })),
    courses: [{ course_id: id(3, 0), revision: 1, title: 'Khóa A', goals: [], lesson_ids: names.map((_, at) => id(1, at)), prerequisites: [] }],
  };
  await openSelfStudy(first);
  await first.getByLabel('Nhập tệp sao lưu JSON').setInputFiles({ name: 'khoa.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
  const order = page => page.getByRole('group', { name: 'Khóa học Khóa A' }).getByRole('listitem').locator('span:first-child');
  await expect(order(first)).toHaveText(names);
  await openSelfStudy(second);
  await expect(order(second)).toHaveText(names);

  await first.getByRole('button', { name: 'Đưa Bài một xuống trong Khóa A' }).evaluate(button => { button.click(); button.click(); });
  await expect(order(first)).toHaveText(['Bài hai', 'Bài ba', 'Bài một']);
  await expect(first.getByRole('alert')).toHaveCount(0);

  const remove = second.getByRole('button', { name: 'Bỏ Bài hai khỏi Khóa A' });
  await remove.click();
  await expect(second.getByRole('alert')).toContainText('Khóa học đã được sửa ở tab khác');
  await expect(order(second)).toHaveText(['Bài hai', 'Bài ba', 'Bài một']); // the other tab's order, nothing removed yet
  await remove.click();
  await expect(order(second)).toHaveText(['Bài ba', 'Bài một']);
  await expect(second.getByRole('alert')).toHaveCount(0);
});

test('ổ đĩa đầy tới mức không mở được kho: nói đúng lý do, không nói là chưa có bài', async ({ page }) => {
  await page.addInitScript(() => { // what Chrome 159 answers on a full disk
    if (sessionStorage.getItem('e2e-full-disk')) {
      IDBFactory.prototype.open = () => {
        const request = { error: new DOMException('Encountered full disk while opening backing store for indexedDB.open.', 'QuotaExceededError') };
        setTimeout(() => request.onerror?.());
        return request;
      };
    }
  });
  await openSelfStudy(page);
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Vẫn còn đây');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await isSaved(page);

  await page.evaluate(() => sessionStorage.setItem('e2e-full-disk', '1'));
  await page.goto('/');
  await expect(notice(page)).toContainText('Các Bài giảng đã lưu vẫn còn');
  await expect(savedLessons(page)).toContainText('Chưa đọc được các Bài giảng đã lưu');
  await expect(savedLessons(page)).not.toContainText('Đang đọc');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await expect(notice(page)).toContainText('ổ đĩa của máy đã đầy nên trình duyệt chưa mở được kho lưu trữ. Những gì đã lưu vẫn còn');
  await expect(page.getByText('Chưa có Bài học tự học nào trên máy này.')).toHaveCount(0);

  await page.evaluate(() => sessionStorage.removeItem('e2e-full-disk'));
  await openSelfStudy(page);
  await expect(lessonList(page).getByRole('button', { name: 'Vẫn còn đây' })).toBeVisible();
});
