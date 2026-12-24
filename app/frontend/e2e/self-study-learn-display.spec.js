import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';
import { SERVER_FIGURE_TIMEOUT } from './serverFigure.js';
import { createHash } from 'node:crypto';

// Demo Fix (project-management/handoffs/demo-fix-2026-12-19.md): what a learner SEES on the Learn screen.
//  DR-H2/H3: Toán in a Cảnh's title and in a formula's or question's "Điều kiện" is drawn by the shared Math renderer (MathText), not printed as source.
//  DR-H7:    at 1280×720 (a projector) every step is operable without hunting: the step bar, the Cảnh title and a question's "Nộp câu trả lời" are
//            inside the window when the learner arrives at the step, and arriving from a scrolled step shows the new step's top.
// Backend and renderer are real; the lessons are written straight into the browser store the app reads (like `self-study-render.spec.js`).
// No LLM call, no recording replayed here (the recorded answers are covered by `test_self_study_real_llm_fixtures.py`).

const canonical = value => JSON.stringify(value, (key, nested) => (nested && typeof nested === 'object' && !Array.isArray(nested)
  ? Object.fromEntries(Object.keys(nested).sort().map(name => [name, nested[name]])) : nested));
const sha = text => createHash('sha256').update(text).digest('hex');

const text = body => ({ kind: 'text', text: body });
const formula = (latex, conditions = []) => ({ kind: 'formula', latex, conditions });
const example = (problem, steps) => ({ kind: 'worked_example', problem, steps });
const graph = expression => ({ kind: 'visual', visual: { kind: 'graph', data: { expression, domain: '' } } });
const question = (id, prompt, options, extra = {}) => ({
  kind: 'question', question: {
    question_id: id, kind: 'single_choice', prompt, conditions: [], hints: ['Nhớ quy tắc lũy thừa.'], solution_steps: ['Áp dụng quy tắc rồi rút gọn.'], evidence: [],
    options: options.map((optionText, at) => ({ option_id: `${id}-${'abcd'[at]}`, text: optionText })), answer_option_id: `${id}-a`,
    question_fingerprint: 'x'.repeat(64), ...extra,
  },
});
const blockedQuestion = question('q-blocked', 'Đạo hàm bậc hai của $y=x^5$ là', ['$20x^3$', '$5x^4$', '$x^4$', '$20x^4$'],
  { blocked: true, problems: ['Đáp án: Cổng toán chứng minh là sai.'] });
const scene = (id, title, blocks) => ({ id, title, blocks, status: 'needs_review' });

/** A confirmed Dàn ý with the given scenes, written straight into the browser store the app reads. */
async function seed(page, title, scenes) {
  const lessonId = `lesson-${sha(title).slice(0, 8)}`;
  const versionId = `version-${lessonId}`;
  const item = { item_id: `item-${lessonId}`, title: 'Mục thử', points: ['Ý chính'], source_refs: [] };
  const record = {
    lesson_id: lessonId,
    lesson: { lesson_id: lessonId, revision: 1, title, goals: [], prerequisite_notes: [], active_version_id: versionId },
    versions: [{
      version_id: versionId, lesson_id: lessonId, created_at: '2026-12-19T00:00:00.000Z', outline_status: 'confirmed',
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
  await expect(learn.getByText(/Phần 1\/\d/)).toBeVisible();
  return learn;
}

/** Text nodes on the Learn screen that still show TeX source: a `$` or a backslash outside KaTeX's own output (whose MathML keeps the source). */
const rawTex = page => page.evaluate(() => {
  const root = document.querySelector('[aria-label="Học"]');
  const found = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement.closest('.katex, input, textarea, script, style') && /[$\\]/.test(node.nodeValue)) found.push(node.nodeValue.trim());
  }
  return found;
});

/** True when the control is what a click at its centre would reach: inside the window AND not under something drawn over it (the sticky step bar).
 *  `toBeInViewport` alone cannot tell, because an IntersectionObserver ignores overlap. */
const reachable = locator => locator.evaluate(element => {
  const box = element.getBoundingClientRect();
  const inside = box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth;
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return inside && Boolean(hit) && (hit === element || element.contains(hit));
});

/** The chip of the open part lies inside the list of parts, which is a short scroll box. One pixel of slack: the layout is fractional (KaTeX heights), a person
 *  sees a chip clipped by a tenth of a pixel as whole. */
const shownInList = chip => chip.evaluate(element => {
  const chipBox = element.getBoundingClientRect();
  const listBox = element.closest('ol').getBoundingClientRect();
  return chipBox.top >= listBox.top - 1 && chipBox.bottom <= listBox.bottom + 1 && chipBox.top >= 0 && chipBox.bottom <= window.innerHeight;
});

test('Toán trong tên Cảnh và trong điều kiện được dựng bằng renderer Toán chung, không in chữ nguồn (DR-H2, DR-H3)', async ({ page }) => {
  await seed(page, 'Toán ở tên Cảnh', [
    scene('s-1', 'Ví dụ: Đạo hàm của $x^2$ và $x^3$', [formula("f'(x)=a", ['n \\neq 0', '$x>0$'])]),
    scene('s-2', 'Câu có điều kiện', [question('q-cond', 'Hãy chọn đáp án đúng', ['$2x$', '$x$', '$3x$', '$x^2$'], { conditions: ['$x \\ne 1$'] })]),
  ]);
  const learn = await openLearn(page, 'Toán ở tên Cảnh');
  const toc = learn.getByRole('navigation', { name: 'Các phần' });

  // the title in the list of parts and in the heading of the open Cảnh: two formulas each, no `$` left
  await expect(toc.getByRole('button').first().locator('.katex')).toHaveCount(2);
  await expect(learn.locator('article h2 .katex')).toHaveCount(2);
  // the formula step: both conditions are drawn, the delimited one and the one written with a TeX command (`n \neq 0`, the recorded answer's own)
  const conditions = learn.locator('p.ss-note', { hasText: 'Điều kiện' });
  await expect(conditions.locator('.katex')).toHaveCount(2);
  expect(await rawTex(page)).toEqual([]);

  // the same for the "Điều kiện" of a question, in the next Cảnh
  await toc.getByRole('button', { name: 'Câu có điều kiện' }).click();
  await expect(learn.getByRole('region', { name: 'Câu hỏi' })).toBeVisible();
  await expect(learn.locator('p.ss-note', { hasText: 'Điều kiện' }).locator('.katex')).toHaveCount(1);
  expect(await rawTex(page)).toEqual([]);
});

test('Toán trong ô của bảng được dựng, không in chữ nguồn', async ({ page }) => {
  await seed(page, 'Toán trong bảng', [scene('s-1', 'Đạo hàm thường gặp', [{ kind: 'table', header: ['Hàm số $f(x)$', "$f'(x)$"], rows: [['$x^n$', '$n x^{n-1}$'], ['$\\sin x$', '$\\cos x$']] }])]);
  const table = (await openLearn(page, 'Toán trong bảng')).getByRole('table');
  await expect(table.locator('th .katex')).toHaveCount(2);
  await expect(table.locator('td .katex')).toHaveCount(4);
  expect(await rawTex(page)).toEqual([]);
});

// The lesson of the readiness walkthrough in shape: 11 Cảnh and 17 steps, a list of parts with long titles, two graphs, practice questions with four
// options and a blocked one. Titles and counts are those of the recorded answers' lesson; the content is deterministic.
const FOUR = ['$2x$', '$x$', '$3x$', '$x^2$'];
const LESSON_11 = [
  scene('s-01', 'Đạo hàm hàm bậc nhất – Định nghĩa', [text('Đối với hàm số dạng f(x)=ax+b (a,b là hằng số), đạo hàm luôn bằng hệ số a.'), formula("f'(x)=a")]),
  scene('s-02', 'Nhận dạng hàm lũy thừa – Định nghĩa', [text('Hàm lũy thừa có dạng y=x^n với n là số thực.'), formula('\\frac{d}{dx}x^{n}=n x^{n-1}', ['n \\neq 0'])]),
  scene('s-03', 'Đạo hàm hàm bậc nhất – Ví dụ có hướng dẫn', [example('Tính đạo hàm của $f(x)=3x+2$.', ["Hệ số của $x$ là $3$, nên $f'(x)=3$."])]),
  scene('s-04', 'Nhận dạng hàm lũy thừa – Ví dụ', [example('Nhận dạng $y=x^5$ và $y=2^x$.', ['$y=x^5$ là hàm lũy thừa.', '$y=2^x$ là hàm mũ.'])]),
  scene('s-05', 'Kiểm tra giới hạn cơ bản – Luyện tập', [question('q-05', 'Tính giới hạn khi x tiến tới 2 của 3x-6', ['0', '2', '6', '12'])]),
  scene('s-06', 'Trực quan hàm số lũy thừa và đạo hàm', [graph('x^2'), graph('x^3')]),
  scene('s-07', 'Công thức đạo hàm hàm số lũy thừa', [formula('\\frac{d}{dx}x^{n}=n\\,x^{n-1}')]),
  scene('s-08', 'Ví dụ: Đạo hàm của $x^2$ và $x^3$', [example('Tính đạo hàm của $x^2$ và $x^3$.', ["$(x^2)'=2x$.", "$(x^3)'=3x^2$."])]),
  scene('s-09', 'Luyện tập cơ bản', [question('q-09', 'Cho hàm số $y=x^2$. Đạo hàm của hàm số là', FOUR, { conditions: ['$x \\in \\mathbb{R}$'] }), question('q-10', 'Cho hàm số $y=x^3$. Đạo hàm của hàm số là', ['$3x^2$', '$x^2$', '$3x$', '$x^3$'])]),
  scene('s-10', 'Ứng dụng: Tốc độ biến thiên', [text('Đạo hàm cho biết tốc độ biến thiên tức thời của đại lượng.'), text('Ví dụ: vận tốc là đạo hàm của quãng đường theo thời gian.')]),
  scene('s-11', 'Nâng cao: Đạo hàm bậc hai của hàm lũy thừa', [formula('\\frac{d^{2}}{dx^{2}}x^{n}=n\\,(n-1)\\,x^{n-2}'), blockedQuestion]),
];

test.describe('ở 1280×720 (máy chiếu)', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('mọi bước của Học: thanh Trước/Tiếp, tên Cảnh và nút Nộp nằm trong khung khi vừa tới bước (DR-H7)', async ({ page }) => {
    await seed(page, 'Bài 11 Cảnh ở 720p', LESSON_11);
    const learn = await openLearn(page, 'Bài 11 Cảnh ở 720p');
    const next = learn.getByRole('button', { name: 'Tiếp' });
    const seen = { steps: 0, graphs: 0, questions: 0 };
    // what the learner needs without touching the scrollbar: where they are (the heading), the way on and back (the step bar), and, on a question, "Nộp"
    const operable = async where => {
      await expect(learn.locator('article h2'), `tên Cảnh ở ${where}`).toBeInViewport({ ratio: 1 });
      await expect.poll(() => shownInList(learn.getByRole('navigation', { name: 'Các phần' }).locator('[aria-current="step"]')), { message: `phần đang học không hiện trong mục lục ở ${where}` }).toBe(true);
      await expect(next, `Tiếp ở ${where}`).toBeInViewport({ ratio: 1 });
      await expect(learn.getByRole('button', { name: 'Trước' }), `Trước ở ${where}`).toBeInViewport({ ratio: 1 });
      const submit = learn.getByRole('button', { name: 'Nộp câu trả lời' });
      if (await submit.count()) await expect.poll(() => reachable(submit), { message: `Nộp câu trả lời bị che hoặc ngoài khung ở ${where}` }).toBe(true);
    };
    for (let guard = 0; guard < 40; guard += 1) {
      const where = `${await learn.locator('article h2').innerText()} · ${await learn.getByText(/Bước \d+\/\d+/).innerText()}`;
      await operable(where); // on arrival: nothing has been scrolled by the test
      if (await learn.getByRole('region', { name: 'Kiểm tra bằng máy' }).count()) {
        // a graph step: the first one asks for the browser's recovery right before any figure is drawn (#79); measure again with the real figure on screen
        await allowRecovery(page);
        await expect(learn.getByRole('img', { name: /Đồ thị hàm số/ })).toBeVisible({ timeout: SERVER_FIGURE_TIMEOUT });
        await operable(`${where} (đã vẽ hình)`);
        seen.graphs += 1;
      }
      if (await learn.getByRole('button', { name: 'Nộp câu trả lời' }).count()) seen.questions += 1;
      seen.steps += 1;
      if (!(await next.isEnabled())) break;
      await next.click();
    }
    expect(seen).toEqual({ steps: 17, graphs: 2, questions: 3 });
  });

  // A step taller than the window (a long worked example), read to its end, then "Tiếp": the next one must open at its top. The scroller is the Learn
  // main column (`.ss-learn-main`), so a scroll offset left over from the step just read would hide the new step's heading.
  test('đọc tới cuối một bước dài rồi bấm Tiếp: bước kế mở từ đầu, tên Cảnh hiện trong khung (DR-H7)', async ({ page }) => {
    const long = label => example(`Tính theo ${label}.`, Array.from({ length: 40 }, (_, at) => `Bước tính ${at + 1} của ${label}.`));
    await seed(page, 'Bài ví dụ dài', [scene('s-long', 'Ví dụ dài', [long('cách một'), long('cách hai')])]);
    const learn = await openLearn(page, 'Bài ví dụ dài');
    const offset = () => page.evaluate(() => document.querySelector('[aria-label="Học"] .ss-learn-main').scrollTop);
    const headingBottom = await learn.locator('article h2').evaluate(element => element.getBoundingClientRect().bottom); // at offset 0
    await page.evaluate(() => { const element = document.querySelector('[aria-label="Học"] .ss-learn-main'); element.scrollTop = element.scrollHeight; });
    await expect.poll(offset).toBeGreaterThan(headingBottom); // really read to the end: the heading is above the window now
    await learn.getByRole('button', { name: 'Tiếp' }).click();
    await expect(learn.getByText('Bước 2/2')).toBeVisible();
    await expect(learn.locator('article h2')).toBeInViewport({ ratio: 1 });
  });
});
