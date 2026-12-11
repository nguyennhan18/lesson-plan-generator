import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';
import { SERVER_FIGURE_TIMEOUT } from './serverFigure.js';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { craftedPng } from '../tests/helpers/userImages.js';

// #90: Learn draws graph / Bảng biến thiên / khối đa diện / Oxyz through the self-study render API and the shared figure
// components. Backend, renderer and Learn are real. The graph scene is a RECORDED real LLM response (Recorded Fixtures,
// 2026-12-03); BBT, solids, Oxyz and the error cases have no recording, so they use deterministic data. Offline runs
// are no evidence of LLM quality (that is #76).
const RECORDING = JSON.parse(fs.readFileSync(path.resolve('../backend/tests/fixtures/self_study_real_llm_2026-12-03.json'), 'utf8'));
const recordedGraphs = JSON.parse(RECORDING.responses.find(entry => entry.call === 'v2-1').raw).scenes[0]; // two graph blocks: x^2 and x^3

const canonical = value => JSON.stringify(value, (key, nested) => (nested && typeof nested === 'object' && !Array.isArray(nested)
  ? Object.fromEntries(Object.keys(nested).sort().map(name => [name, nested[name]])) : nested));
const sha = text => createHash('sha256').update(text).digest('hex');
const visual = (kind, data) => ({ kind: 'visual', visual: { kind, data } });
const graph = expression => visual('graph', { expression, domain: '' });
const scene = (id, title, blocks, status = 'needs_review') => ({ id, title, blocks, status });
const blockedQuestion = {
  kind: 'question', question: {
    question_id: 'q-blocked', kind: 'single_choice', prompt: 'Đạo hàm của $x^2$ là $3x$?', conditions: [], hints: [], solution_steps: [], evidence: [],
    options: ['A', 'B', 'C', 'D'].map(letter => ({ option_id: `o-${letter}`, text: `Phương án ${letter}` })), answer_option_id: 'o-A',
    blocked: true, problems: ['Đáp án sai: đạo hàm của x^2 là 2x.'], question_fingerprint: 'x'.repeat(64),
  },
};

/** A confirmed Dàn ý with the given scenes, written straight into the browser store the app reads. */
async function seed(page, title, scenes) {
  const lessonId = `lesson-${sha(title).slice(0, 8)}`;
  const versionId = `version-${lessonId}`;
  const item = { item_id: `item-${lessonId}`, title: 'Mục thử', points: ['Ý chính'], source_refs: [] };
  const record = {
    lesson_id: lessonId,
    lesson: { lesson_id: lessonId, revision: 1, title, goals: [], prerequisite_notes: [], active_version_id: versionId },
    versions: [{
      version_id: versionId, lesson_id: lessonId, created_at: '2026-12-04T00:00:00.000Z', outline_status: 'confirmed',
      items: [{ ...item, input_fingerprint: sha(canonical({ rules: 1, title: item.title, points: item.points, source_refs: [] })) }],
      scenes: scenes.map(entry => ({
        scene_id: entry.id, item_id: item.item_id, title: entry.title, stage: 'visual', blocks: entry.blocks, source_refs: [], input_fingerprint: '',
        status: entry.status, origin: 'ai', problems: [], confirmation: null, confirmation_history: [],
      })),
    }],
  };
  await page.goto('/');
  await page.evaluate(stored => new Promise((resolve, reject) => {
    const open = indexedDB.open('lessonai-self-study', 2);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains('lessons')) open.result.createObjectStore('lessons', { keyPath: 'lesson_id' });
      if (!open.result.objectStoreNames.contains('courses')) open.result.createObjectStore('courses', { keyPath: 'course_id' });
    };
    open.onsuccess = () => {
      const tx = open.result.transaction('lessons', 'readwrite');
      tx.objectStore('lessons').put(stored);
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), record);
}

async function openLearn(page, title) {
  await page.getByRole('button', { name: 'Soạn Dàn ý tự học' }).click();
  await page.getByRole('button', { name: title, exact: true }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  const learn = page.getByLabel('Học', { exact: true });
  await expect(learn.getByText(/Phần 1\/\d/)).toBeVisible(); // Learn is open (history loaded) before asking for permission
  return learn;
}

const watchVisualCalls = page => {
  const calls = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/v1\/self-study\/visuals\/(authorize|render)$/.test(request.url())) {
      calls.push({ step: request.url().split('/').pop(), body: request.postDataJSON() });
    }
  });
  return calls;
};
const forbiddenCalls = page => {
  const calls = [];
  page.on('request', request => { if (/\/visuals\/confirm|\/confirmations|\/assessment\/verify/.test(request.url()) && request.method() === 'POST') calls.push(request.url()); });
  return calls;
};

test('đồ thị từ phản hồi LLM thật đã ghi: hiện đúng block và bước, xin quyền sau khi cho phép, không tạo xác nhận, mở lại đúng bước', async ({ page }) => {
  const calls = watchVisualCalls(page);
  const forbidden = forbiddenCalls(page);
  await seed(page, 'Fixture hai đồ thị', [scene('s-rec', recordedGraphs.title, recordedGraphs.blocks)]);
  const learn = await openLearn(page, 'Fixture hai đồ thị');
  await expect(learn.getByText('Phần 1/1')).toBeVisible();

  // chưa có quyền khôi phục: hỏi trước, không tự enroll và chưa có yêu cầu dựng hình nào
  await expect(learn.getByRole('button', { name: 'Cho phép khôi phục tác vụ' })).toBeVisible();
  expect(calls).toHaveLength(0);
  await allowRecovery(page);

  const first = learn.getByRole('img', { name: 'Đồ thị hàm số y = x^2' });
  await expect(first).toBeVisible();
  await expect(learn.getByTestId('wb-graph-curve').first()).toBeVisible();
  const d = await learn.getByTestId('wb-graph-curve').first().getAttribute('d');
  expect((d.match(/[ML]/g) ?? []).length).toBeGreaterThan(20); // đường cong thật do renderer lấy mẫu
  await expect(learn.getByText('Bước 1/2')).toBeVisible();
  await expect(learn.getByText(/Bản nháp, chưa được kiểm hết/)).toBeVisible();
  await expect(learn.getByText('Nguồn: AI tạo · chưa có giáo viên duyệt')).toBeVisible();

  const authorizeCalls = calls.filter(call => call.step === 'authorize');
  const renderCalls = calls.filter(call => call.step === 'render');
  expect(authorizeCalls).toHaveLength(1);
  expect(authorizeCalls[0].body.block_index).toBe(0);
  expect(authorizeCalls[0].body.scene_id).toBe('s-rec');
  expect(Object.keys(authorizeCalls[0].body.scene).sort()).toEqual(['blocks', 'stage', 'status', 'title']); // snapshot, không phải cả bản ghi
  expect(renderCalls[0].body.content_fingerprint).toBe(authorizeCalls[0].body.content_fingerprint);
  expect(renderCalls[0].body.render_token).toBeTruthy();

  await learn.getByRole('button', { name: 'Phóng to' }).click(); // khung nhìn đổi, nội dung và dấu vân tay không đổi
  await expect.poll(() => calls.filter(call => call.step === 'render').length).toBeGreaterThan(1);
  const zoomed = calls.filter(call => call.step === 'render').at(-1).body;
  expect(zoomed.viewport).toBeTruthy();
  expect(zoomed.content_fingerprint).toBe(authorizeCalls[0].body.content_fingerprint);
  expect(zoomed.scene).toEqual(authorizeCalls[0].body.scene);

  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByText('Bước 2/2')).toBeVisible();
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^3' })).toBeVisible();
  await expect(first).toHaveCount(0); // không còn hình của bước trước
  expect(calls.filter(call => call.step === 'authorize').at(-1).body.block_index).toBe(1);

  // vẽ hình không làm thành xác nhận, kiểm chứng hay nhãn chuyên môn
  await expect(learn.getByText(/Kết quả đã được máy kiểm chứng/)).toHaveCount(0);
  await expect(learn.getByText(/Đã xác nhận chuyên môn|giáo viên đã duyệt/)).toHaveCount(0);
  expect(forbidden).toEqual([]);

  await learn.getByRole('button', { name: 'Về workspace' }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(learn.getByText('Bước 2/2')).toBeVisible(); // mở lại đúng bước đã lưu
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^3' })).toBeVisible();
});

test('bảng biến thiên, khối đa diện và Oxyz hiện qua renderer thật theo thứ tự học', async ({ page }) => {
  await seed(page, 'Bốn loại hình', [
    scene('s-bbt', 'Bảng biến thiên', [visual('bbt', { expression: 'x^3-3*x', domain: '' })]),
    scene('s-solid', 'Khối lập phương', [visual('solid', { polyhedron_type: 'cube', base_edge: 2, height: 2 })]),
    scene('s-oxyz', 'Điểm trong Oxyz', [visual('oxyz', { objects: [{ type: 'point', label: 'A', coords: [1, 2, 3] }] })]),
  ]);
  const learn = await openLearn(page, 'Bốn loại hình');
  await allowRecovery(page);
  const table = learn.getByRole('table', { name: 'Bảng biến thiên' });
  await expect(table).toBeVisible({ timeout: SERVER_FIGURE_TIMEOUT }); // the server computes it (see serverFigure.js)
  await expect(table.getByTestId('wb-bbt-row-yp')).toContainText('0'); // hai điểm dừng x = −1 và x = 1
  await expect(table.getByTestId('wb-bbt-row-x')).toContainText('−1');
  await learn.getByRole('navigation', { name: 'Các phần' }).getByRole('button', { name: 'Khối lập phương' }).click();
  await expect(learn.getByTestId('wb-solid-widget')).toBeVisible();
  await expect(learn.getByTestId('wb-solid-3d')).toBeVisible();
  await learn.getByRole('navigation', { name: 'Các phần' }).getByRole('button', { name: 'Điểm trong Oxyz' }).click();
  await expect(learn.getByTestId('wb-oxyz-widget')).toBeVisible();
  await expect(learn.getByTestId('wb-oxyz-point-A')).toBeVisible();
  await expect(learn.getByTestId('wb-solid-widget')).toHaveCount(0);
});

// #97/S7.1: the table is computed by the server and a loaded machine can take longer than the default 5 s assertion wait. The
// answer is slowed by 7 s here (route, real backend behind it) so the wait is the dedicated one, not luck with the machine.
test('bảng biến thiên do máy chủ dựng chậm hơn 5 s vẫn hiện đúng, không báo lỗi', async ({ page }) => {
  await page.route('**/api/v1/self-study/visuals/render', async route => {
    await new Promise(resolve => setTimeout(resolve, 7000));
    await route.continue();
  });
  await seed(page, 'Bảng biến thiên chậm', [scene('s-bbt-slow', 'Bảng biến thiên', [visual('bbt', { expression: 'x^3-3*x', domain: '' })])]);
  const learn = await openLearn(page, 'Bảng biến thiên chậm');
  await allowRecovery(page);
  await expect(learn.getByText(/Đang dựng Bảng biến thiên/)).toBeVisible();
  const table = learn.getByRole('table', { name: 'Bảng biến thiên' });
  await expect(table).toBeVisible({ timeout: SERVER_FIGURE_TIMEOUT });
  await expect(table.getByTestId('wb-bbt-row-x')).toContainText('−1');
  await expect(learn.getByRole('alert')).toHaveCount(0);
});

test('Cảnh blocked không mount renderer và không gửi yêu cầu; câu bị chặn riêng vẫn bị chặn, hình độc lập vẫn dựng', async ({ page }) => {
  const calls = watchVisualCalls(page);
  await seed(page, 'Chặn đúng phần hình', [
    scene('s-blocked', 'Cảnh bị chặn', [graph('x^2')], 'blocked'),
    scene('s-mixed', 'Hình và câu sai', [graph('x^2'), blockedQuestion]),
  ]);
  const learn = await openLearn(page, 'Chặn đúng phần hình');
  await allowRecovery(page);
  await expect(learn.getByRole('navigation', { name: 'Các phần' }).getByRole('button')).toHaveCount(1); // Cảnh blocked không vào Learn
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^2' })).toBeVisible();
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  const blocked = learn.getByRole('status', { name: 'Câu hỏi bị chặn' });
  await expect(blocked).toContainText('Câu hỏi bị chặn vì lỗi Toán');
  await expect(blocked.getByRole('radio')).toHaveCount(0); // không có phương án để chọn hay chấm
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^2' })).toHaveCount(0);
  expect(calls.filter(call => call.body.scene_id === 's-blocked')).toEqual([]);
  expect(calls.every(call => call.body.scene_id === 's-mixed')).toBe(true);
});

test('lỗi dựng hình: thông báo và thử lại, giữ vị trí học, không hiện hình cũ hay hình thay thế', async ({ page }) => {
  await seed(page, 'Lỗi dựng hình', [
    scene('s-bad', 'Miền chưa hỗ trợ', [visual('graph', { expression: 'x^2', domain: '[0, 1]' }), { kind: 'text', text: 'Phần chữ vẫn học được.' }]),
    scene('s-ok', 'Đồ thị bình thường', [graph('x^3')]),
  ]);
  const learn = await openLearn(page, 'Lỗi dựng hình');
  await allowRecovery(page);
  await expect(learn.getByRole('alert').filter({ hasText: 'renderer tự học' })).toBeVisible(); // lỗi của máy chủ hiện nguyên văn
  await expect(learn.getByTestId('wb-graph-widget')).toHaveCount(0); // không có hình thay thế
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByText('Phần chữ vẫn học được.')).toBeVisible(); // lỗi hình không chặn phần còn lại
  await learn.getByRole('button', { name: 'Về workspace' }).click();
  await page.getByRole('button', { name: 'Học', exact: true }).click();
  await expect(learn.getByText('Bước 2/2')).toBeVisible(); // vị trí học còn nguyên

  // mạng đứt đúng một lần: có thông báo và nút Thử lại; thử lại thì vẽ được
  let failed = false;
  await page.route('**/api/v1/self-study/visuals/render', route => {
    if (!failed) { failed = true; return route.abort('connectionreset'); }
    return route.continue();
  });
  await learn.getByRole('navigation', { name: 'Các phần' }).getByRole('button', { name: 'Đồ thị bình thường' }).click();
  await expect(learn.getByRole('alert').filter({ hasText: 'Mất kết nối' })).toBeVisible();
  await expect(learn.getByTestId('wb-graph-widget')).toHaveCount(0);
  await learn.getByRole('button', { name: 'Thử lại' }).click();
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^3' })).toBeVisible();
  await expect(learn.getByRole('alert').filter({ hasText: 'Mất kết nối' })).toHaveCount(0);
});

test('phản hồi tới muộn của bước cũ bị bỏ: hình của bước mới không bị ghi đè', async ({ page }) => {
  await seed(page, 'Phản hồi muộn', [scene('s-late', recordedGraphs.title, recordedGraphs.blocks)]);
  const learn = await openLearn(page, 'Phản hồi muộn');
  await allowRecovery(page);
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^2' })).toBeVisible();
  let held = false;
  await page.route('**/api/v1/self-study/visuals/render', async route => {
    if (!held) { held = true; await new Promise(resolve => setTimeout(resolve, 2500)); } // câu trả lời của x^2 (viewport mới) đến sau
    return route.continue();
  });
  await learn.getByRole('button', { name: 'Phóng to' }).click(); // yêu cầu x^2 đang treo
  await learn.getByRole('button', { name: 'Tiếp' }).click();
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^3' })).toBeVisible();
  await page.waitForTimeout(3500);
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^3' })).toBeVisible();
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^2' })).toHaveCount(0);
});

// #90 guards inside SelfStudyVisual that no server bug normally reaches: the answer is altered in flight.
for (const [name, route, alter, message] of [
  ['quyền', 'authorize', body => ({ ...body, content_fingerprint: 'f'.repeat(64) }), 'Quyền dựng hình không thuộc nội dung này.'],
  ['hình (dấu vân tay)', 'render', body => ({ ...body, content_fingerprint: 'f'.repeat(64) }), 'Hình máy chủ trả về không thuộc nội dung này.'],
  ['hình (block)', 'render', body => ({ ...body, block_index: body.block_index + 1 }), 'Hình máy chủ trả về không thuộc nội dung này.'],
]) {
  test(`phản hồi sai ngữ cảnh bị bỏ, không vẽ: ${name}`, async ({ page }) => {
    await seed(page, `Sai ngữ cảnh ${name}`, [scene('s-ctx', recordedGraphs.title, recordedGraphs.blocks)]);
    const learn = await openLearn(page, `Sai ngữ cảnh ${name}`);
    await page.route(`**/api/v1/self-study/visuals/${route}`, async handler => {
      const reply = await handler.fetch();
      await handler.fulfill({ response: reply, json: alter(await reply.json()) });
    });
    await allowRecovery(page);
    await expect(learn.getByRole('alert').filter({ hasText: message })).toBeVisible();
    await expect(learn.getByTestId('wb-graph-widget')).toHaveCount(0);
    await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^2' })).toHaveCount(0);
  });
}

// #93 / backlog payload: the render request carries the whole scene, so migrated images travel with it. No contract change.
const migratedImage = (id, bytes) => {
  const data = craftedPng({ bytes });
  return { kind: 'user_image', image: { mime_type: 'image/png', data_base64: data, sha256: sha(Buffer.from(data, 'base64')), width: 12, height: 8, alt: id },
    legacy_origin: { schema_version: 3, project_id: 'p', slide_id: 's', element_id: id, source_path: '/deck/slides/0/elements/0' } };
};
const MIB = 1024 * 1024;
const requestSizes = page => {
  const sizes = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /\/visuals\/(authorize|render)$/.test(request.url())) sizes.push({ step: request.url().split('/').pop(), bytes: Buffer.byteLength(request.postData() ?? '') });
  });
  return sizes;
};

test('payload lớn trong giới hạn hiện hành: Bài học có 4 ảnh ≈ 7,6 MiB cùng đồ thị vẫn dựng được, yêu cầu dưới 16 MiB', async ({ page }, info) => {
  const sizes = requestSizes(page);
  const images = [1, 2, 3, 4].map(at => migratedImage(`img${at}`, Math.floor(1.9 * MIB)));
  await seed(page, 'Payload lớn', [scene('s-big', 'Cảnh nặng', [graph('x^2'), ...images], 'needs_review')]);
  const learn = await openLearn(page, 'Payload lớn');
  await allowRecovery(page);
  await expect(learn.getByRole('img', { name: 'Đồ thị hàm số y = x^2' })).toBeVisible();
  const biggest = Math.max(...sizes.map(entry => entry.bytes));
  info.annotations.push({ type: 'payload', description: `${sizes.map(entry => `${entry.step}=${entry.bytes}`).join(', ')}` });
  console.log('RENDER_PAYLOAD_BYTES', JSON.stringify(sizes));
  expect(sizes.map(entry => entry.step)).toEqual(expect.arrayContaining(['authorize', 'render']));
  expect(biggest).toBeGreaterThan(7 * MIB);
  expect(biggest).toBeLessThan(16 * MIB);
});

test('yêu cầu vượt 16 MiB bị máy chủ từ chối 413: Learn hiện thông báo nguyên văn kèm Thử lại, không có hình thay thế, không tạo xác nhận', async ({ page }) => {
  const forbidden = forbiddenCalls(page);
  const statuses = [];
  page.on('response', response => { if (/\/visuals\/authorize$/.test(response.url())) statuses.push(response.status()); });
  const images = [1, 2, 3, 4].map(at => migratedImage(`img${at}`, Math.floor(1.9 * MIB)));
  const oversized = { kind: 'text', text: 'x'.repeat(7 * 1000 * 1000) }; // cùng Cảnh: 4 ảnh + chữ khiến thân yêu cầu > 16 MiB
  await seed(page, 'Quá 16 MiB', [scene('s-413', 'Cảnh quá lớn', [graph('x^2'), ...images, oversized], 'needs_review')]);
  const learn = await openLearn(page, 'Quá 16 MiB');
  await allowRecovery(page);
  await expect(learn.getByRole('alert').filter({ hasText: 'Yêu cầu vượt giới hạn 16 MiB' })).toBeVisible();
  expect(statuses).toContain(413);
  await expect(learn.getByTestId('wb-graph-widget')).toHaveCount(0);
  await expect(learn.getByRole('button', { name: 'Thử lại' })).toBeVisible();
  expect(forbidden).toEqual([]);
});
