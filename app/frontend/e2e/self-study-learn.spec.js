import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';
import { SERVER_FIGURE_TIMEOUT } from './serverFigure.js';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// #71: only a teacher key the owner listed signs. The test key and list live in this run's throwaway
// LESSONAI_CONFIG_DIR (the backend reads them on every request), never in the teacher's real config dir.
function teacherKeys() {
  const dir = process.env.LESSONAI_CONFIG_DIR;
  if (!dir) throw new Error('Chạy E2E với LESSONAI_CONFIG_DIR="$(mktemp -d)" (AGENTS.md mục 6) để khóa giáo viên thử nghiệm không nằm trong thư mục cấu hình thật.');
  const signing = path.join(dir, 'self_study_teacher_signing');
  const pem = path.join(signing, 'e2e-teacher.pem');
  if (!fs.existsSync(pem)) {
    fs.mkdirSync(signing, { recursive: true, mode: 0o700 });
    fs.writeFileSync(pem, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  }
  const raw = createPublicKey(createPrivateKey(fs.readFileSync(pem))).export({ type: 'spki', format: 'der' }).subarray(-32);
  const entry = { public_key: raw.toString('base64'), label: 'GV thử nghiệm E2E', scopes: ['scene', 'question'], added_at: '2026-12-03T00:00:00+00:00' };
  return { entry, list: keys => fs.writeFileSync(path.join(dir, 'self_study_teacher_keys.json'), JSON.stringify({ version: 1, keys })) };
}

// T07 #69, ca "Tự tạo và học": Dàn ý đã xác nhận → Cảnh → Learn toàn màn hình, gợi ý/lời giải/câu tương đương,
// về workspace rồi mở tiếp đúng bước, và còn nguyên sau khi tải lại trang. Backend thật, provider thử nghiệm.
async function lessonWithScenes(page, itemTitle = 'Sự biến thiên') {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Khảo sát hàm số');
  await page.getByRole('button', { name: 'Thêm Mục' }).click();
  await page.getByLabel('Tiêu đề Mục 1').fill(itemTitle);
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

test('Tự tạo và học: gợi ý từng mức, lời giải, câu tương đương, về workspace rồi mở tiếp đúng bước', async ({ page }) => {
  await lessonWithScenes(page);
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText('Phần 1/1')).toBeVisible();
  await expect(learn.getByText('Bước 1/2')).toBeVisible();
  await expect(learn.getByText('Nguồn: AI tạo · chưa có giáo viên duyệt')).toBeVisible();

  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByText('Bước 2/2')).toBeVisible();
  const quiz = learn.getByRole('region', { name: 'Câu hỏi' });
  await expect(learn.getByRole('region', { name: 'Câu kiểm tra lại' })).toHaveCount(0); // chưa xem lời giải câu gốc
  await expect(quiz.getByRole('button', { name: 'Mở gợi ý 2' })).toHaveCount(0); // chỉ mở từng mức, từ mức đầu
  await quiz.getByRole('button', { name: 'Mở gợi ý 1' }).click();
  await expect(quiz.getByText('Gợi ý 1: nhớ lại định nghĩa')).toBeVisible();
  await quiz.getByRole('button', { name: 'Mở gợi ý 2' }).click();
  await expect(quiz.getByRole('button', { name: /Mở gợi ý/ })).toHaveCount(0);

  await quiz.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(quiz.getByText('Hãy chọn một phương án.')).toBeVisible(); // không ghi lượt khi chưa chọn
  await quiz.getByLabel('Phương án A').check();
  await quiz.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(quiz.getByText(/Lượt 1: Phương án A: [^$]+ — tự giải, chưa xem lời giải/)).toBeVisible();
  await expect(quiz.getByText('Đánh giá: đáp án đã được Cổng toán kiểm chứng.')).toBeVisible();
  await expect(quiz.getByText(/Lượt 1: .* · Chưa đúng/)).toBeVisible(); // câu đã kiểm chứng mới được chấm
  const summary = learn.getByRole('region', { name: 'Đánh giá và Luyện tập' });
  await expect(summary.getByText('0/1 câu đúng ở lần tự giải đầu')).toBeVisible();
  await expect(summary.getByText(/%/)).toHaveCount(0);

  await quiz.getByRole('button', { name: 'Xem lời giải' }).click();
  await expect(quiz.getByLabel('Lời giải')).toBeVisible();
  await quiz.getByLabel('Phương án B').check();
  await quiz.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(quiz.getByText(/Lượt 2: Phương án B: [^$]+ — trả lời sau khi xem lời giải/)).toBeVisible();

  await learn.getByRole('button', { name: 'Tiếp' }).click(); // câu kiểm tra lại đã mở khóa
  await expect(learn.getByText('Bước 3/3')).toBeVisible();
  const recheck = learn.getByRole('region', { name: 'Câu kiểm tra lại' });
  await expect(recheck.getByText('Luyện tập · Đáp án chưa xác minh')).toBeVisible();
  await recheck.getByLabel('Phương án B').check();
  await recheck.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(recheck.getByText(/Lượt 1: Phương án B: [^$]+ — kiểm tra lại$/)).toBeVisible(); // chưa xác minh: không đúng/sai
  await expect(recheck.getByText(/không chấm đúng\/sai và không tính điểm/)).toBeVisible();
  await expect(summary.getByText('0/1 câu đúng ở lần tự giải đầu')).toBeVisible(); // luyện tập không vào mẫu số

  await learn.getByRole('button', { name: 'Về workspace' }).click();
  await expect(page.getByRole('region', { name: 'Cảnh học' })).toBeVisible();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(learn.getByText('Bước 3/3')).toBeVisible(); // đúng bước đang học
  await expect(learn.getByRole('region', { name: 'Câu kiểm tra lại' }).getByText(/Lượt 1: Phương án B: [^$]+ — kiểm tra lại/)).toBeVisible();

  await page.reload(); // đóng và mở lại trình duyệt
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Khảo sát hàm số' }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(learn.getByText('Bước 3/3')).toBeVisible();
  await learn.getByRole('button', { name: 'Trước' }).click();
  await expect(learn.getByText(/Lượt 2: Phương án B: [^$]+ — trả lời sau khi xem lời giải/)).toBeVisible();
  await expect(learn.getByText(/Lượt 1: Phương án A: [^$]+ — tự giải, chưa xem lời giải/)).toBeVisible();
});

test('lịch sử học nằm trong kho riêng, không ghi vào kho nội dung Bài học', async ({ page }) => {
  await lessonWithScenes(page);
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText('Bước 1/2')).toBeVisible();
  const databases = await page.evaluate(async () => (await indexedDB.databases()).map(entry => entry.name).sort());
  expect(databases).toEqual(expect.arrayContaining(['lessonai-self-study', 'lessonai-self-study-history']));
  const lessonRows = await page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('lessonai-self-study');
    open.onsuccess = () => {
      const request = open.result.transaction('lessons').objectStore('lessons').getAll();
      request.onsuccess = () => resolve(request.result.map(row => Object.keys(row).sort().join(',')));
    };
  }));
  expect(lessonRows.every(keys => !keys.includes('attempts') && !keys.includes('events'))).toBe(true);
});

test('sửa câu thu hồi trạng thái đã kiểm chứng: câu về luyện tập, không đủ dữ liệu thì không hiện 0%', async ({ page }) => {
  await lessonWithScenes(page);
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByText('Đánh giá: đáp án đã được Cổng toán kiểm chứng.')).toBeVisible();
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  const card = page.getByRole('listitem', { name: 'Cảnh Cảnh: Sự biến thiên' });
  await card.getByLabel('Tên Cảnh').focus(); // #98: the machine label comes from the server's recheck, which starts when the Cảnh is opened
  await expect(card.getByText('Câu trắc nghiệm · đã kiểm bằng máy')).toBeVisible({ timeout: SERVER_FIGURE_TIMEOUT });
  await card.getByLabel('Đáp án đúng').first().selectOption({ index: 2 });
  await expect(card.getByText('Câu trắc nghiệm · đáp án chưa xác minh').first()).toBeVisible();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.getByRole('button', { name: 'Học', exact: true }).click(); // reopens on the question step
  await expect(learn.getByText('Luyện tập · Đáp án chưa xác minh')).toBeVisible();
  await expect(learn.getByRole('region', { name: 'Đánh giá và Luyện tập' }).getByText('Chưa đủ dữ liệu đánh giá')).toBeVisible();
  await expect(learn.getByText(/\b0%/)).toHaveCount(0);
});

test('Xác nhận chuyên môn gắn nội dung: chỉ khóa giáo viên trong danh sách ký, Learn tách nguồn AI và Cổng toán khỏi duyệt, sửa sau khi duyệt thu hồi và nói rõ', async ({ page }) => {
  const keys = teacherKeys();
  keys.list([]); // chủ dự án chưa cho khóa nào ký
  await lessonWithScenes(page);
  const card = page.getByRole('listitem', { name: 'Cảnh Cảnh: Sự biến thiên' });
  await expect(card.getByText('Nguồn: AI tạo')).toBeVisible();
  await expect(card.getByText('Chưa có giáo viên duyệt bản này.')).toBeVisible();
  await card.getByRole('button', { name: 'Xác nhận chuyên môn Cảnh Cảnh: Sự biến thiên' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Máy này không có khóa giáo viên được chủ dự án cho phép' })).toBeVisible();
  await expect(card.getByText('Chưa có giáo viên duyệt bản này.')).toBeVisible();

  keys.list([keys.entry]);
  await card.getByRole('button', { name: 'Xác nhận chuyên môn Cảnh Cảnh: Sự biến thiên' }).click();
  await expect(card.getByText(/Giáo viên đã duyệt bản này lúc .*\. Chữ ký khớp danh sách khóa giáo viên\./)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText(/Nguồn: AI tạo · giáo viên đã duyệt bản này/)).toBeVisible(); // nguồn và duyệt là hai thông tin riêng
  await expect(learn.getByRole('region', { name: 'Đánh giá và Luyện tập' }).getByText('1/1 Cảnh được giáo viên duyệt')).toBeVisible();
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  // hai nguồn tin cậy, hai nhãn: giáo viên duyệt Cảnh, còn đáp án do Cổng toán kiểm chứng kèm đúng mệnh đề máy đã chứng minh
  await expect(learn.getByLabel('Nguồn gốc và duyệt')).toHaveText(/giáo viên đã duyệt bản này/);
  await expect(learn.getByText('Đánh giá: đáp án đã được Cổng toán kiểm chứng.')).toBeVisible();
  // #70: the proven statement names the answer, so it waits for a first try
  await expect(learn.getByText(/^Máy chỉ chứng minh mệnh đề này:/)).toHaveCount(0);
  await expect(learn.getByText('Mệnh đề máy đã chứng minh sẽ hiện sau khi bạn nộp lượt trả lời hoặc mở lời giải.')).toBeVisible();
  await learn.getByLabel('Phương án A').check();
  await learn.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(learn.getByText(/^Máy chỉ chứng minh mệnh đề này: đạo hàm của [^*$]+ là [^*$]+\. Phạm vi:/)).toBeVisible();
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  await card.getByLabel('Nội dung 1 của Cảnh Cảnh: Sự biến thiên').fill('Nội dung đã sửa sau khi duyệt');
  await expect(card.getByText(/Đã thu hồi xác nhận chuyên môn .* vì nội dung đã đổi\. Cần duyệt lại\./)).toBeVisible();
  await expect(card.getByText(/Giáo viên đã duyệt bản này/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(learn.getByText(/xác nhận cũ đã thu hồi .* vì nội dung đã sửa, chưa duyệt lại/)).toBeVisible();
  await expect(learn.getByRole('region', { name: 'Đánh giá và Luyện tập' }).getByText('0/1 Cảnh được giáo viên duyệt')).toBeVisible();
  await learn.getByRole('button', { name: 'Về workspace' }).click();
  await card.getByRole('button', { name: 'Xác nhận chuyên môn Cảnh Cảnh: Sự biến thiên' }).click(); // duyệt lại đúng bản mới
  await expect(card.getByText(/Giáo viên đã duyệt bản này lúc/)).toBeVisible();
});

test('giáo viên thu hồi xác nhận và chủ dự án gỡ khóa: hết hiệu lực ở trình soạn và Learn, lịch sử giữ thời điểm duyệt và thu hồi', async ({ page }) => {
  const keys = teacherKeys();
  keys.list([keys.entry]);
  await lessonWithScenes(page);
  const card = page.getByRole('listitem', { name: 'Cảnh Cảnh: Sự biến thiên' });
  await card.getByRole('button', { name: 'Xác nhận chuyên môn Cảnh Cảnh: Sự biến thiên' }).click();
  await expect(card.getByText(/Chữ ký khớp danh sách khóa giáo viên/)).toBeVisible();

  await card.getByRole('button', { name: 'Thu hồi xác nhận chuyên môn Cảnh Cảnh: Sự biến thiên' }).click();
  await expect(card.getByText(/Giáo viên đã thu hồi xác nhận chuyên môn \(duyệt lúc .*\) lúc .*\. Cần duyệt lại\./)).toBeVisible();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  await card.getByText('Lịch sử duyệt (1)').click();
  await expect(card.getByRole('listitem').filter({ hasText: /^Duyệt lúc .* · thu hồi lúc .* vì giáo viên thu hồi$/ })).toHaveCount(1);

  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText(/Nguồn: AI tạo · giáo viên đã thu hồi xác nhận \(.*\), chưa duyệt lại/)).toBeVisible();
  await expect(learn.getByRole('region', { name: 'Đánh giá và Luyện tập' }).getByText('0/1 Cảnh được giáo viên duyệt')).toBeVisible();
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  // duyệt lại, rồi chủ dự án gỡ khóa khỏi danh sách: xác nhận đó thôi được tính ở mọi nơi kiểm lại chữ ký
  await card.getByRole('button', { name: 'Xác nhận chuyên môn Cảnh Cảnh: Sự biến thiên' }).click();
  await expect(card.getByText(/Chữ ký khớp danh sách khóa giáo viên/)).toBeVisible();
  keys.list([{ ...keys.entry, removed_at: '2026-12-03T01:00:00+00:00' }]);
  try {
    await page.getByRole('button', { name: 'Học', exact: true }).click();
    await expect(learn.getByText(/Nguồn: AI tạo · xác nhận được ký bằng khóa không còn trong danh sách khóa giáo viên, coi là chưa duyệt/)).toBeVisible();
    await expect(learn.getByRole('region', { name: 'Đánh giá và Luyện tập' }).getByText('0/1 Cảnh được giáo viên duyệt')).toBeVisible();
    await learn.getByRole('button', { name: 'Về workspace' }).click();
    await expect(card.getByText(/không còn trong danh sách khóa giáo viên của máy này; coi là chưa duyệt/)).toBeVisible();
    await expect(card.getByRole('button', { name: 'Xác nhận chuyên môn Cảnh Cảnh: Sự biến thiên' })).toBeVisible();
  } finally {
    keys.list([keys.entry]);
  }
});

test('đồ thị trong Learn: xác nhận đề bài trước, máy chỉ kiểm một mệnh đề, hai trạng thái tách biệt và sửa đề thì kết quả thuộc đề cũ', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Hàm bậc hai');
  await page.getByRole('button', { name: 'Thêm Mục' }).click();
  await page.getByLabel('Tiêu đề Mục 1').fill('Đồ thị hàm bậc hai');
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  const panel = page.getByRole('region', { name: 'Cảnh học' });
  await allowRecovery(page);
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  const check = learn.getByRole('region', { name: 'Kiểm tra bằng máy' });

  await expect(check.getByRole('button', { name: 'Kiểm tra bằng máy' })).toBeDisabled(); // chưa xác nhận đề bài
  await check.getByRole('button', { name: 'Xác nhận đề bài' }).click();
  await expect(check.getByText('Hãy ghi miền xét')).toBeVisible(); // miền xét không được tự suy ra
  await check.getByLabel('Miền xét').fill('ℝ');
  await check.getByRole('button', { name: 'Xác nhận đề bài' }).click();
  await expect(check.getByText('Đã xác nhận đề bài (bởi bạn, không phải giáo viên duyệt).')).toBeVisible();
  await expect(check.getByText('Chưa kiểm tra bằng máy.')).toBeVisible(); // xác nhận đề bài chưa phải kết quả đã kiểm chứng

  await check.getByLabel('Kết quả của bạn').fill('3*x');
  await check.getByRole('button', { name: 'Kiểm tra bằng máy' }).click();
  await expect(check.getByText(/Máy chứng minh kết quả này sai/)).toBeVisible();
  await check.getByLabel('Kết quả của bạn').fill('2*x');
  await check.getByRole('button', { name: 'Kiểm tra bằng máy' }).click();
  await expect(check.getByText(/Kết quả đã được máy kiểm chứng\. Chỉ mệnh đề này: derivative = 2\*x/)).toBeVisible();
  await expect(check.getByText('Đã xác nhận đề bài (bởi bạn, không phải giáo viên duyệt).')).toBeVisible();

  await check.getByLabel('Hàm số f(x)').fill('x^3'); // sửa đề: kết quả cũ không còn thuộc đề này
  await expect(check.getByText('Chưa xác nhận đề bài.')).toBeVisible();
  await expect(check.getByText(/thuộc đề bài cũ/)).toBeVisible();
  await expect(check.getByRole('button', { name: 'Kiểm tra bằng máy' })).toBeDisabled();

  await check.getByLabel('Hàm số f(x)').fill('x^2'); // về đề cũ đã xác nhận: giữ nguyên xác nhận và kết quả
  await expect(check.getByText('Đã xác nhận đề bài (bởi bạn, không phải giáo viên duyệt).')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Hàm bậc hai' }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(check.getByText('Đã xác nhận đề bài (bởi bạn, không phải giáo viên duyệt).')).toBeVisible(); // còn sau khi tải lại
  await expect(check.getByText(/Kết quả đã được máy kiểm chứng/)).toBeVisible();

  // #73: cùng hàm nhưng đề xét trên [0; 2]: máy chỉ chứng minh trên ℝ nên kết quả chưa kiểm chứng, đề vẫn giữ
  await check.getByLabel('Miền xét').fill('[0; 2]');
  await expect(check.getByText(/thuộc đề bài cũ/)).toBeVisible(); // kết quả trên ℝ không mang sang đề mới
  await check.getByRole('button', { name: 'Xác nhận đề bài' }).click();
  await expect(check.getByText('Đã xác nhận đề bài (bởi bạn, không phải giáo viên duyệt).')).toBeVisible();
  await check.getByLabel('Kết quả của bạn').fill('2*x');
  await check.getByRole('button', { name: 'Kiểm tra bằng máy' }).click();
  await expect(check.getByLabel('Trạng thái kiểm chứng')).toHaveText(/^Ngoài phạm vi đã kiểm: Cổng toán chỉ chứng minh trên toàn ℝ, không điều kiện; đề bạn đã xác nhận xét trên \[0; 2\]/);
  await expect(check.getByText(/Kết quả đã được máy kiểm chứng/)).toHaveCount(0);
  await expect(check.getByLabel('Miền xét')).toHaveValue('[0; 2]');
});

test('lỗi Toán đã biết (#68): chỉ câu sai bị chặn trong Learn, phần độc lập và câu đã kiểm chứng vẫn học và chấm được', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Bài học mới' }).click();
  await page.getByLabel('Tên Bài học').fill('Chặn đúng phần');
  await page.getByRole('button', { name: 'Thêm Mục' }).click();
  await page.getByLabel('Tiêu đề Mục 1').fill('Đạo hàm lỗi toán');
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  const panel = page.getByRole('region', { name: 'Cảnh học' });
  await allowRecovery(page);
  await panel.getByRole('button', { name: 'Xem số lượt dự kiến cho Cảnh' }).click();
  await panel.getByRole('button', { name: 'Xác nhận và tạo Cảnh' }).click();
  await panel.getByRole('button', { name: 'Áp dụng Cảnh AI' }).click({ timeout: 15000 });
  await expect(panel.getByText(/Câu bị chặn vì lỗi Toán/)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText('Bước 1/3')).toBeVisible();
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  const quiz = learn.getByRole('region', { name: 'Câu hỏi' });
  await expect(quiz.getByText('Đánh giá: đáp án đã được Cổng toán kiểm chứng.')).toBeVisible({ timeout: 15000 });
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  const blocked = learn.getByRole('status', { name: 'Câu hỏi bị chặn' });
  await expect(blocked.getByText('Câu hỏi bị chặn vì lỗi Toán đã phát hiện.')).toBeVisible();
  await expect(blocked.getByText(/Cổng toán chứng minh là sai/)).toBeVisible();
  await expect(blocked.getByRole('radio')).toHaveCount(0);
  await expect(learn.getByText('Chưa trả lời câu đánh giá nào (1 câu đã kiểm chứng)')).toBeVisible();
});

test('hai tab cùng học một Bài học (#69): gợi ý ở tab này và câu trả lời ở tab kia đều được giữ sau khi tải lại', async ({ page, context }) => {
  await lessonWithScenes(page);
  const open = async tab => {
    await tab.goto('/');
    await tab.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
    await tab.getByRole('button', { name: 'Khảo sát hàm số' }).click();
    await tab.getByRole('button', { name: 'Học', exact: true }).click();
    const learn = tab.getByLabel('Học', { exact: true });
    await expect(learn.getByText(/Bước [12]\/2/)).toBeVisible();
    if (await learn.getByText('Bước 1/2').count()) await learn.getByRole('button', { name: 'Tiếp' }).click(); // a reopened Learn resumes at the step already reached
    return learn.getByRole('region', { name: 'Câu hỏi' });
  };
  const first = await open(page);
  const other = await context.newPage();
  const second = await open(other);
  await first.getByRole('button', { name: 'Mở gợi ý 1' }).click();
  await expect(first.getByText('Gợi ý 1: nhớ lại định nghĩa')).toBeVisible();
  await second.getByLabel('Phương án A').check();
  await second.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(second.getByText(/Lượt 1: Phương án A: [^$]+ — tự giải/)).toBeVisible();
  await expect(other.getByRole('status', { name: 'Lưu lịch sử học' })).toHaveText('Lịch sử học: đã lưu'); // close only once it is stored
  await expect(page.getByRole('status', { name: 'Lưu lịch sử học' })).toHaveText('Lịch sử học: đã lưu');
  await other.close();

  const again = await open(page);
  await expect(again.getByText('Gợi ý 1: nhớ lại định nghĩa')).toBeVisible();
  await expect(again.getByText(/Lượt 1: Phương án A: [^$]+ — tự giải/)).toBeVisible();
});

test('#70: giáo viên duyệt đáp án cấp câu qua giao diện; Learn ghi rõ căn cứ giáo viên, sửa câu hay thu hồi làm mất hiệu lực, lịch sử giữ căn cứ chấm', async ({ page }) => {
  const keys = teacherKeys();
  keys.list([keys.entry]);
  await lessonWithScenes(page);
  const card = page.getByRole('listitem', { name: 'Cảnh Cảnh: Sự biến thiên' });
  const save = async () => {
    await page.getByRole('button', { name: 'Lưu', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  };
  // sửa đề: bằng chứng máy của bản cũ không còn tính, câu thành chưa xác minh
  await card.getByLabel('Đề câu hỏi').first().fill('Câu đã sửa: đạo hàm của $x^2$ là');
  await save();
  await expect(card.getByText('Câu trắc nghiệm · đáp án chưa xác minh').first()).toBeVisible();
  const approve = card.getByRole('button', { name: 'Giáo viên duyệt đáp án: Câu đã sửa: đạo hàm của $x^2$ là' });
  await approve.click();
  await expect(card.getByText('Câu trắc nghiệm · giáo viên đã duyệt đáp án')).toBeVisible();
  await save();

  const learn = page.getByLabel('Học', { exact: true });
  const toQuestion = async () => {
    await page.getByRole('button', { name: 'Học', exact: true }).click();
    await expect(learn.getByText(/Bước [12]\/2/)).toBeVisible();
    if (await learn.getByText('Bước 1/2').isVisible()) await learn.getByRole('button', { name: 'Tiếp' }).click();
  };
  await toQuestion();
  await expect(learn.getByLabel('Căn cứ đáp án')).toHaveText(/^Đánh giá: đáp án do giáo viên duyệt \(chữ ký khớp danh sách khóa giáo viên\), không phải Cổng toán kiểm chứng\.$/);
  await learn.getByLabel('Phương án B').check();
  await learn.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(learn.getByText(/Lượt 1: Phương án B: [^$]+ — tự giải, chưa xem lời giải · Đúng/)).toBeVisible();
  await expect(learn.getByRole('region', { name: 'Đánh giá và Luyện tập' }).getByText(/1\/1 câu đúng ở lần tự giải đầu/)).toBeVisible();
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  // thu hồi: điểm hiện hành tính lại, câu về Luyện tập; lượt đã nộp giữ căn cứ chấm lúc đó
  await card.getByRole('button', { name: 'Thu hồi duyệt đáp án: Câu đã sửa: đạo hàm của $x^2$ là' }).click();
  await expect(card.getByText(/Duyệt đáp án lúc .* đã thu hồi lúc .* vì giáo viên thu hồi\./)).toBeVisible();
  await save();
  await toQuestion();
  await expect(learn.getByLabel('Căn cứ đáp án')).toHaveText('Luyện tập · Đáp án chưa xác minh');
  await expect(learn.getByRole('region', { name: 'Đánh giá và Luyện tập' }).getByText('Chưa đủ dữ liệu đánh giá')).toBeVisible();
  await expect(learn.getByText(/\b0%/)).toHaveCount(0);
  await expect(learn.getByText(/Lượt 1: Phương án B: [^$]+ — tự giải, chưa xem lời giải · Đúng/)).toBeVisible();
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  // duyệt lại rồi sửa câu: duyệt của bản cũ thôi tính và ghi vào lịch sử
  await approve.click();
  await save();
  await card.getByLabel('Đề câu hỏi').first().fill('Câu sửa lần hai: đạo hàm của $x^2$ là');
  await expect(card.getByText(/Duyệt đáp án lúc .* đã thu hồi lúc .* vì nội dung đã đổi\./)).toBeVisible();
  await expect(card.getByText('Câu trắc nghiệm · giáo viên đã duyệt đáp án')).toHaveCount(0);
});


// W7 (B6): "Sửa tiếp" must not cost the way into Learn, and each confirmed version keeps the learning history of its own.
test('Sửa tiếp không mất đường vào Learn; nhiều bản đã xác nhận chọn được bản và lịch sử học của từng bản nằm riêng (W7)', async ({ page }) => {
  await lessonWithScenes(page);
  const learn = page.getByLabel('Học', { exact: true });
  const quiz = learn.getByRole('region', { name: 'Câu hỏi' });
  const openLearn = () => page.getByRole('button', { name: 'Học', exact: true }).click();
  const hint = quiz.getByText('Gợi ý 1: nhớ lại định nghĩa');

  await openLearn();
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await quiz.getByRole('button', { name: 'Mở gợi ý 1' }).click();
  await expect(hint).toBeVisible();
  await expect(learn.getByLabel('Bản đang học')).toContainText('Bản 1');
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  await page.getByRole('button', { name: 'Sửa tiếp' }).click(); // a draft on top of the confirmed version, nothing saved yet
  await expect(page.getByText('Dàn ý nháp', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Bản để học')).toHaveCount(0); // one confirmed version: nothing to choose
  await openLearn();
  await expect(learn.getByLabel('Bản đang học')).toContainText('Bản 1');
  await expect(learn.getByText('Bước 2/2')).toBeVisible();
  await expect(hint).toBeVisible(); // the history of the confirmed version is the one that opens
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  await page.getByLabel('Tiêu đề Mục 1').fill('Sự biến thiên (bản hai)');
  await page.getByRole('button', { name: 'Xác nhận Dàn ý' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  const choice = page.getByLabel('Bản để học');
  await expect(choice.locator('option')).toHaveCount(2);

  await openLearn(); // the newest by default, with no history yet
  await expect(learn.getByLabel('Bản đang học')).toContainText('Bản 2 (mới nhất)');
  await expect(learn.getByText('Bước 1/2')).toBeVisible();
  await learn.getByRole('button', { name: 'Về workspace' }).click();

  await choice.selectOption({ index: 1 }); // the older version, by the person's choice
  await openLearn();
  await expect(learn.getByLabel('Bản đang học')).toContainText('Bản 1 ·');
  await expect(learn.getByText('Bước 2/2')).toBeVisible();
  await expect(hint).toBeVisible(); // its history was neither overwritten nor moved to the other version
});

// FF1.2 (S6): a machine proof issued under an earlier rule and carried in a Backup is judged again by the server's CURRENT rule when Learn opens.
const canonicalJson = value => JSON.stringify(value, (key, nested) => (nested && typeof nested === 'object' && !Array.isArray(nested) ? Object.fromEntries(Object.keys(nested).sort().map(name => [name, nested[name]])) : nested));
const fingerprintOf = question => createHash('sha256').update(canonicalJson({
  prompt: question.prompt, conditions: question.conditions, options: question.options ?? null, answer_option_id: question.answer_option_id ?? null, solution_steps: question.solution_steps,
}), 'utf8').digest('hex');
const rowsOf = (page, database, store) => page.evaluate(([name, table]) => new Promise((resolve, reject) => {
  const open = indexedDB.open(name);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const all = open.result.transaction(table).objectStore(table).getAll(); all.onsuccess = () => { open.result.close(); resolve(JSON.stringify(all.result)); }; };
}), [database, store]);

test('FF1.2 (S6): bằng chứng máy theo quy tắc cũ trong Backup nhập vào không được công nhận; nội dung, lịch sử học và duyệt còn nguyên', async ({ page, browser }) => {
  await lessonWithScenes(page);
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  const quiz = learn.getByRole('region', { name: 'Câu hỏi' });
  await expect(quiz.getByText('Đánh giá: đáp án đã được Cổng toán kiểm chứng.')).toBeVisible(); // control: a proof the current rule accepts still counts
  await quiz.getByLabel('Phương án B').check();
  await quiz.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(quiz.getByText(/Lượt 1: Phương án B: \$\S+\$ — tự giải, chưa xem lời giải · Đúng/)).toBeVisible();
  await learn.getByRole('button', { name: 'Về workspace' }).click();
  await page.getByRole('button', { name: 'Danh sách' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải sao lưu đầy đủ' }).click()]);
  const backup = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));

  // what an older server could have issued: the proof is the same, but the question asks the derivative AT A POINT, which the old rule accepted
  let changed = 0;
  for (const version of backup.lesson_versions) for (const scene of version.scenes) for (const block of scene.blocks) {
    const question = block.kind === 'question' ? block.question : null;
    if (!question?.evidence?.some(entry => entry.kind === 'machine_proof')) continue;
    question.prompt = 'Cho hàm số $y=x^2$. Đạo hàm của hàm số tại $x=1$ là';
    question.question_fingerprint = fingerprintOf(question);
    for (const entry of question.evidence) entry.question_fingerprint = question.question_fingerprint;
    for (const attempt of backup.attempts.filter(entry => entry.question_id === question.question_id)) attempt.question_fingerprint = question.question_fingerprint;
    changed += 1;
  }
  expect(changed).toBe(1);

  const context = await browser.newContext();
  const fresh = await context.newPage();
  await fresh.goto('/');
  await fresh.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await fresh.getByLabel('Nhập tệp sao lưu JSON').setInputFiles({ name: 'sao-luu.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await fresh.getByRole('button', { name: 'Khảo sát hàm số' }).click();
  const lessonsBefore = await rowsOf(fresh, 'lessonai-self-study', 'lessons');
  const historyBefore = JSON.parse(await rowsOf(fresh, 'lessonai-self-study-history', 'history'));
  expect(historyBefore.flatMap(row => row.attempts)).toHaveLength(1);

  await fresh.getByRole('button', { name: 'Học', exact: true }).click();
  const imported = fresh.getByLabel('Học', { exact: true });
  await expect(imported.getByText('Bước 2/2')).toBeVisible(); // reopens on the question step, where the history was left
  await expect(imported.getByText('Cho hàm số')).toBeVisible();
  await expect(imported.getByText('Luyện tập · Đáp án chưa xác minh')).toBeVisible();      // not counted: the server answered unknown
  await expect(imported.getByText('Đánh giá: đáp án đã được Cổng toán kiểm chứng.')).toHaveCount(0);
  const summary = imported.getByRole('region', { name: 'Đánh giá và Luyện tập' });
  await expect(summary.getByText('Chưa đủ dữ liệu đánh giá')).toBeVisible();
  await expect(summary.getByText('Luyện tập: 1 lượt làm')).toBeVisible();                    // the answer given before is kept, as practice
  await expect(imported.getByText(/Lượt 1: Phương án B: \$\S+\$ — tự giải, chưa xem lời giải · Đúng/)).toBeVisible(); // and still says what it was marked at submission
  await imported.getByRole('button', { name: 'Về workspace' }).click();

  expect(await rowsOf(fresh, 'lessonai-self-study', 'lessons')).toBe(lessonsBefore);        // opening Learn rewrote no content, evidence or confirmation
  const historyAfter = JSON.parse(await rowsOf(fresh, 'lessonai-self-study-history', 'history'));
  expect(historyAfter.flatMap(row => row.attempts)).toEqual(historyBefore.flatMap(row => row.attempts));
  await context.close();
});

// #98: the Workspace's machine label is the server's answer now, not the stored evidence. It is asked per opened Cảnh, one request at a time.
test('#98: Workspace chỉ hiện "đã kiểm bằng máy" sau khi máy chủ kiểm lại; Cảnh chưa mở không gọi máy chủ; mất kết nối không cấp nhãn', async ({ page }) => {
  await lessonWithScenes(page);
  const verifies = [];
  page.on('request', request => { if (request.url().includes('/assessment/verify')) verifies.push(request.postData()); });
  await page.reload();
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: 'Khảo sát hàm số' }).click();
  const card = page.getByRole('listitem', { name: 'Cảnh Cảnh: Sự biến thiên' });
  const basis = card.getByLabel('Căn cứ đáp án').first(); // the Cảnh's other question carries no machine proof
  await expect(basis).toContainText('chưa kiểm lại với máy chủ');
  await expect(card.getByText('Câu trắc nghiệm · đã kiểm bằng máy')).toHaveCount(0);
  expect(verifies).toHaveLength(0); // nothing is asked for a Cảnh nobody opened

  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/v1/self-study/assessment/verify', async route => { await gate; await route.abort(); });
  await card.getByLabel('Tên Cảnh').focus();
  await expect(basis).toContainText('đang kiểm lại bằng Cổng toán');
  await expect(card.getByText('Câu trắc nghiệm · đã kiểm bằng máy')).toHaveCount(0);
  release();
  await expect(basis).toContainText('chưa kiểm lại được với máy chủ');           // the server could not be reached: stays unverified, never the label
  await expect(card.getByText('Câu trắc nghiệm · đã kiểm bằng máy')).toHaveCount(0);
  await page.unroute('**/api/v1/self-study/assessment/verify');

  await card.getByLabel('Tên Cảnh').blur();
  await card.getByLabel('Tên Cảnh').focus();                                      // opening again retries
  await expect(card.getByText('Câu trắc nghiệm · đã kiểm bằng máy')).toBeVisible({ timeout: SERVER_FIGURE_TIMEOUT });
  await expect(basis).toContainText('Cổng toán kiểm chứng');
  const asked = verifies.filter(Boolean).map(body => JSON.parse(body));
  expect(asked.every(body => body.evidence.every(entry => entry.kind === 'machine_proof'))).toBe(true); // a teacher's signature never goes with it
});

test('#98: bằng chứng máy theo quy tắc cũ trong Backup không được Workspace gắn nhãn đã kiểm; Learn cùng kết luận; không ghi gì vào kho', async ({ page, browser }) => {
  await lessonWithScenes(page);
  await page.getByRole('button', { name: 'Danh sách' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải sao lưu đầy đủ' }).click()]);
  const backup = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  let changed = 0;
  for (const version of backup.lesson_versions) for (const scene of version.scenes) for (const block of scene.blocks) {
    const question = block.kind === 'question' ? block.question : null;
    if (!question?.evidence?.some(entry => entry.kind === 'machine_proof')) continue;
    question.prompt = 'Cho hàm số $y=x^2$. Đạo hàm của hàm số tại $x=1$ là'; // what an older rule accepted
    question.question_fingerprint = fingerprintOf(question);
    for (const entry of question.evidence) entry.question_fingerprint = question.question_fingerprint;
    changed += 1;
  }
  expect(changed).toBe(1);

  const context = await browser.newContext();
  const fresh = await context.newPage();
  await fresh.goto('/');
  await fresh.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await fresh.getByLabel('Nhập tệp sao lưu JSON').setInputFiles({ name: 'sao-luu.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await fresh.getByRole('button', { name: 'Khảo sát hàm số' }).click();
  const before = await rowsOf(fresh, 'lessonai-self-study', 'lessons');
  const card = fresh.getByRole('listitem', { name: 'Cảnh Cảnh: Sự biến thiên' });
  const basis = card.getByLabel('Căn cứ đáp án').first(); // the Cảnh's other question carries no machine proof
  await card.getByLabel('Tên Cảnh').focus();
  await expect(basis).toContainText('không còn hợp lệ với quy tắc hiện hành', { timeout: SERVER_FIGURE_TIMEOUT });
  await expect(card.getByText('Câu trắc nghiệm · đáp án chưa xác minh').first()).toBeVisible();
  await expect(card.getByText('Câu trắc nghiệm · đã kiểm bằng máy')).toHaveCount(0);
  await expect(basis).not.toContainText('Cổng toán kiểm chứng');

  await fresh.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = fresh.getByLabel('Học', { exact: true });
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByText('Luyện tập · Đáp án chưa xác minh')).toBeVisible({ timeout: SERVER_FIGURE_TIMEOUT }); // the same verdict on the other screen
  await learn.getByRole('button', { name: 'Về workspace' }).click();
  expect(await rowsOf(fresh, 'lessonai-self-study', 'lessons')).toBe(before);       // the check wrote nothing: evidence, approvals and confirmations stay as stored
  await context.close();
});

// Lời giảng: AI viết cho từng khối, hiện dưới nội dung ở Học kiểu lớp học, sửa tay được và sửa thì thu hồi xác nhận như mọi lần sửa Cảnh.
test('Lời giảng: hiện dưới khối đang học, ghi rõ AI tạo, sửa tay được, khối không có lời giảng thì không hiện khung', async ({ page }) => {
  await lessonWithScenes(page, 'Sự biến thiên có lời giảng');
  const panel = page.getByRole('region', { name: 'Cảnh học' });
  const narration = panel.getByLabel(/^Lời giảng cho nội dung 1 của Cảnh/);
  await expect(narration).toHaveValue(/^Lời giảng thử cho Sự biến thiên có lời giảng/);
  await narration.fill('Em nhớ $(x^2)\' = 2x$ trước khi làm câu hỏi nhé.');
  await expect(panel.getByText('Đã sửa tay', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Lưu', exact: true }).click(); // sửa tay không tự lưu
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText('Bước 1/2')).toBeVisible();
  const said = learn.getByRole('complementary', { name: 'Lời giảng' });
  await expect(said.getByText('AI tạo · chưa có giáo viên duyệt')).toBeVisible();
  await expect(said.getByText(/Em nhớ .* trước khi làm câu hỏi nhé\./)).toBeVisible();
  await expect(said.locator('.katex')).toHaveCount(1); // công thức trong lời giảng được dàn chữ toán
  await expect(said.getByRole('button', { name: /Đọc to|Dừng đọc/ })).toBeVisible();

  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByText('Bước 2/2')).toBeVisible();
  // lời giảng của câu hỏi có thể lộ đáp án: chỉ hiện sau lượt nộp đầu hoặc khi đã mở lời giải
  await expect(learn.getByRole('complementary', { name: 'Lời giảng' })).toHaveCount(0);
  await expect(learn.getByText('Lời giảng của câu này sẽ hiện sau khi bạn nộp lượt trả lời hoặc mở lời giải.')).toBeVisible();
  const quiz = learn.getByRole('region', { name: 'Câu hỏi' });
  await quiz.getByLabel('Phương án A').check();
  await quiz.getByRole('button', { name: 'Nộp câu trả lời' }).click();
  await expect(learn.getByRole('complementary', { name: 'Lời giảng' }).getByText('Lời giảng câu hỏi thử: hạ số mũ xuống làm hệ số.')).toBeVisible();
});
