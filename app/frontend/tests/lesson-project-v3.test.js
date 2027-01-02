import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addItemVisual,
  addSlideElement,
  convertLegacyProjectToV3,
  detectElementOverflow,
  listLessons,
  loadLesson,
  measureElementTextFit,
  normalizeLesson,
  placeVisualOnItemSlide,
  readLessonFile,
  removeSlideElement,
  replaceItemSlides,
  saveLesson,
  updateItemVisual,
  updateSlideElement,
  updateSlidePoll,
} from '../src/shared/storage/lessonProject.js';
import { convertLessonToSelfStudy } from '../src/shared/storage/legacyLesson.js';
import { assertLegacyProject, restoreProject, saveProject } from '../src/shared/storage/projectStore.js';
import { createWorkbenchActions, emptyWorkbench, exportFileName, proposedChanges } from '../src/features/workbench/workbenchActions.js';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';

// projectStore remembers the versions this tab has seen, so every test uses its own Bài giảng IDs.
let saved = 0;
const storedLesson = overrides => normalizeLesson(lessonFile({ project_id: `luu-${++saved}`, ...overrides }));

// A Bài giảng bản 3 as a teacher's JSON file would hold it.
const lessonFile = (overrides = {}) => ({
  schema_version: 3,
  project_id: 'bai-giang-test',
  title: 'Khảo sát hàm số bậc ba $y = x^3 - 3x + 1$',
  sgk: 'Toán 12, Chương I, Bài 4',
  level: 'Trung bình',
  outline: {
    items: [
      { item_id: 'm1', activity: 'Khởi động', kind: 'Mở đầu', title: 'Khảo sát hàm số bậc ba', points: ['Toán 12, Chương I, Bài 4'], slide_count: 1, minutes: 2 },
      { item_id: 'm2', activity: 'Khởi động', kind: 'Tình huống khởi động', title: 'Hai bạn vẽ cùng một đồ thị', points: ['An chấm điểm, Bình xét dấu đạo hàm.'], slide_count: 1, minutes: 5 },
      {
        item_id: 'm3', activity: 'Hình thành kiến thức', kind: 'Ví dụ', title: 'Ví dụ 1. Khảo sát $y = x^3 - 3x + 1$',
        points: ['Đạo hàm và cực trị', 'Bảng biến thiên'], slide_count: 2, minutes: 15,
        visuals: [
          { visual_id: 'v-graph', kind: 'graph', origin: 'ai', status: 'confirmed', requirement_token: 'token-ky-tu-may-chu', data: { expression: 'x^3 - 3x + 1', x_min: -3, x_max: 3 } },
          { visual_id: 'v-bbt', kind: 'bbt', origin: 'ai', status: 'proposed', data: { expression: 'x^3 - 3x + 1' } }
        ]
      },
      { item_id: 'm4', activity: 'Luyện tập', kind: 'Bài luyện tập', title: 'Khảo sát $y = -x^3 + 3x^2 - 4$', points: ['Mức độ: thông hiểu'], slide_count: 1, minutes: 15, needs_review: true },
      { item_id: 'm5', activity: 'Vận dụng', kind: 'Tổng kết', title: 'Tổng kết', points: ['Ba bước khảo sát hàm số'], slide_count: 1, minutes: 8 }
    ]
  },
  deck: {
    slides: [
      { slide_id: 's1', item_id: 'm1', layout: 'Mở đầu', elements: [{ element_id: 'e1', type: 'title', x: 120, y: 280, w: 1360, h: 220, text: 'Khảo sát hàm số bậc ba' }] },
      { slide_id: 's3', item_id: 'm3', layout: 'Chữ trái, hình phải', elements: [{ element_id: 'e3', type: 'graph', x: 700, y: 140, w: 820, h: 680, visual_id: 'v-graph' }] }
    ]
  },
  ...overrides
});

test('chuẩn hóa bản 3 ghi rõ các giá trị mặc định của Mục, slide và phần tử', () => {
  const lesson = normalizeLesson(lessonFile());
  assert.equal(lesson.schema_version, 3);
  assert.deepEqual(lesson.outline.items[0].visuals, []);
  assert.equal(lesson.outline.items[0].needs_review, false);
  assert.equal(lesson.outline.items[3].needs_review, true);
  assert.equal(lesson.deck.revision, 0);
  assert.equal(lesson.deck.slides[0].notes, '');
  assert.deepEqual(lesson.deck.slides[0].elements[0], {
    element_id: 'e1', type: 'title', x: 120, y: 280, w: 1360, h: 220, text: 'Khảo sát hàm số bậc ba', reveal: 0, parts: 1
  });
  assert.equal(lesson.plan, null);
  assert.deepEqual(lesson.annotations, {});
  assert.deepEqual(lesson.polls, {});
});

test('chuẩn hóa giữ trường lạ, bỏ dấu phiên bản lưu trữ và không sửa dữ liệu gốc', () => {
  const input = lessonFile({ _storage_revision: 4, sources_used: [] });
  input.outline.items[2].visuals[0].label = '$y = x^3 - 3x + 1$';
  const before = structuredClone(input);
  const lesson = normalizeLesson(input);
  assert.deepEqual(input, before);
  assert.deepEqual(lesson.sources_used, []);
  assert.equal(lesson.outline.items[2].visuals[0].label, '$y = x^3 - 3x + 1$');
  assert.equal('_storage_revision' in lesson, false);
});

test('Hoạt động và Loại mục gõ ở dạng tổ hợp (NFD) được lưu ở dạng dựng sẵn (NFC)', () => {
  const input = lessonFile();
  input.outline.items[1].activity = 'Khởi động'.normalize('NFD');
  input.outline.items[1].kind = 'Tình huống khởi động'.normalize('NFD');
  const item = normalizeLesson(input).outline.items[1];
  assert.equal(item.activity, 'Khởi động');
  assert.equal(item.kind, 'Tình huống khởi động');
});

test('slide theo thứ tự Dàn ý được giữ nguyên thứ tự, kể cả nhiều slide trong một Mục', () => {
  const input = lessonFile();
  input.deck.slides = [
    { slide_id: 's1', item_id: 'm1', layout: 'Mở đầu', elements: [] },
    { slide_id: 's3b', item_id: 'm3', layout: 'Chữ trái, hình phải', elements: [] },
    { slide_id: 's3a', item_id: 'm3', layout: 'Ví dụ', elements: [] },
    { slide_id: 's5', item_id: 'm5', layout: 'Tổng kết', elements: [] }
  ];
  assert.deepEqual(normalizeLesson(input).deck.slides.map(slide => slide.slide_id), ['s1', 's3b', 's3a', 's5']);
});

const rejects = (mutate, message) => () => {
  const input = lessonFile();
  mutate(input);
  assert.throws(() => normalizeLesson(input), { name: 'LessonDataError', message });
};
const item = (input, n) => input.outline.items[n - 1];

test('dữ liệu sai báo rõ là dữ liệu Bài giảng không hợp lệ', rejects(input => { delete input.project_id; }, /^Dữ liệu Bài giảng không hợp lệ: /));

for (const [rule, mutate, message] of [
  ['tệp không phải một Bài giảng', input => { input.outline = 'Dàn ý'; }, /Dàn ý \(outline\) phải có danh sách Mục/],
  ['thiếu mã Bài giảng', input => { input.project_id = ''; }, /thiếu mã Bài giảng \(project_id\)/],
  ['Mục thiếu ID', input => { delete item(input, 2).item_id; }, /Mục 2: thiếu ID Mục \(item_id\)/],
  ['ID Mục bị trùng', input => { item(input, 2).item_id = 'm1'; }, /Mục 2: ID Mục «m1» bị trùng/],
  ['Hoạt động lạ', input => { item(input, 3).activity = 'Củng cố'; }, /Mục 3 \(«m3»\): Hoạt động «Củng cố» không hợp lệ; chỉ nhận Khởi động, Hình thành kiến thức, Luyện tập, Vận dụng/],
  ['Hoạt động sai thứ tự', input => { item(input, 4).activity = 'Khởi động'; item(input, 4).kind = 'Tình huống khởi động'; }, /Mục 4 \(«m4»\): Mục thuộc Khởi động đứng sau Mục thuộc Hình thành kiến thức/],
  ['Loại mục lạ', input => { item(input, 4).kind = 'Bài tập'; }, /Mục 4 \(«m4»\): Loại mục «Bài tập» không hợp lệ/],
  ['Mở đầu ngoài Khởi động', input => { item(input, 3).kind = 'Mở đầu'; }, /Mục 3 \(«m3»\): Mục Mở đầu phải thuộc Hoạt động Khởi động/],
  ['Tổng kết ngoài Vận dụng', input => { item(input, 4).kind = 'Tổng kết'; }, /Mục 4 \(«m4»\): Mục Tổng kết phải thuộc Hoạt động Vận dụng/],
  ['thiếu tiêu đề Mục', input => { item(input, 2).title = '   '; }, /Mục 2 \(«m2»\): thiếu tiêu đề/],
  ['các ý không phải chữ', input => { item(input, 2).points = ['Ý một', 2]; }, /Mục 2 \(«m2»\): các ý \(points\) phải là danh sách chữ/],
  ['số slide 0', input => { item(input, 1).slide_count = 0; }, /Mục 1 \(«m1»\): số slide phải là số nguyên từ 1 đến 4/],
  ['số slide 5', input => { item(input, 1).slide_count = 5; }, /số slide phải là số nguyên từ 1 đến 4/],
  ['số slide lẻ', input => { item(input, 1).slide_count = 1.5; }, /số slide phải là số nguyên từ 1 đến 4/],
  ['số slide dạng chữ', input => { item(input, 1).slide_count = '2'; }, /số slide phải là số nguyên từ 1 đến 4/],
  ['số phút 0', input => { item(input, 5).minutes = 0; }, /Mục 5 \(«m5»\): số phút phải là số nguyên từ 1 đến 45/],
  ['số phút quá một tiết', input => { item(input, 5).minutes = 46; }, /số phút phải là số nguyên từ 1 đến 45/],
  ['thiếu số phút', input => { delete item(input, 5).minutes; }, /số phút phải là số nguyên từ 1 đến 45/],
  ['dấu Cần xem lại không phải đúng/sai', input => { item(input, 4).needs_review = 'yes'; }, /Mục 4 \(«m4»\): dấu Cần xem lại \(needs_review\) phải là true hoặc false/]
]) test(`từ chối Mục dàn ý sai: ${rule}`, rejects(mutate, message));

const visual = (input, n) => item(input, 3).visuals[n - 1];
for (const [rule, mutate, message] of [
  ['danh sách hình không phải mảng', input => { item(input, 3).visuals = {}; }, /Mục 3 \(«m3»\): Yêu cầu trực quan \(visuals\) phải là danh sách/],
  ['hình thiếu ID', input => { delete visual(input, 2).visual_id; }, /Mục 3 \(«m3»\), Yêu cầu trực quan 2: thiếu ID \(visual_id\)/],
  ['ID hình trùng giữa hai Mục', input => { item(input, 4).visuals = [{ ...structuredClone(visual(input, 1)), status: 'proposed' }]; }, /Mục 4 \(«m4»\), Yêu cầu trực quan 1: ID «v-graph» bị trùng/],
  ['loại hình lạ', input => { visual(input, 2).kind = 'chart'; }, /Mục 3 \(«m3»\), Yêu cầu trực quan 2 \(«v-bbt»\): loại hình «chart» không hợp lệ; chỉ nhận graph, bbt, oxyz, solid/],
  ['nguồn đề xuất lạ', input => { visual(input, 2).origin = 'llm'; }, /Yêu cầu trực quan 2 \(«v-bbt»\): nguồn «llm» không hợp lệ; chỉ nhận ai, teacher/],
  ['trạng thái lạ', input => { visual(input, 2).status = 'approved'; }, /Yêu cầu trực quan 2 \(«v-bbt»\): trạng thái «approved» không hợp lệ; chỉ nhận proposed, confirmed/],
  ['thiếu dữ kiện', input => { delete visual(input, 2).data; }, /Yêu cầu trực quan 2 \(«v-bbt»\): thiếu dữ kiện \(data\)/],
  ['đã xác nhận mà không có token', input => { delete visual(input, 1).requirement_token; }, /Yêu cầu trực quan 1 \(«v-graph»\): ghi đã xác nhận nhưng không có token xác nhận \(requirement_token\)/],
  ['nhãn hình không phải chữ', input => { visual(input, 2).label = { text: 'y' }; }, /Yêu cầu trực quan 2 \(«v-bbt»\): nhãn hình \(label\) phải là chữ/],
  ['đồ thị thiếu biểu thức', input => { visual(input, 1).data = { x_min: -3, x_max: 3 }; }, /Yêu cầu trực quan 1 \(«v-graph»\): Đồ thị hàm số cần biểu thức \(data\.expression\)/],
  ['bảng biến thiên thiếu biểu thức', input => { visual(input, 2).data = { expression: '  ' }; }, /Yêu cầu trực quan 2 \(«v-bbt»\): Bảng biến thiên cần biểu thức \(data\.expression\)/]
]) test(`từ chối Yêu cầu trực quan sai: ${rule}`, rejects(mutate, message));

const slide = (input, n) => input.deck.slides[n - 1];
const element = (input, n) => slide(input, n).elements[0];
for (const [rule, mutate, message] of [
  ['Bộ slide không phải đối tượng', input => { input.deck = []; }, /Bộ slide \(deck\) không đúng cấu trúc/],
  ['Bộ slide thiếu danh sách slide', input => { delete input.deck.slides; }, /Bộ slide phải có danh sách slide \(deck\.slides\)/],
  ['số phiên bản Bộ slide âm', input => { input.deck.revision = -1; }, /số phiên bản Bộ slide \(deck\.revision\) phải là số nguyên không âm/],
  ['slide thiếu ID', input => { delete slide(input, 1).slide_id; }, /Slide 1: thiếu ID slide \(slide_id\)/],
  ['ID slide bị trùng', input => { slide(input, 2).slide_id = 's1'; }, /Slide 2: ID slide «s1» bị trùng/],
  ['slide không thuộc Mục nào', input => { delete slide(input, 2).item_id; }, /Slide 2 \(«s3»\): thiếu ID Mục \(item_id\); mọi slide phải thuộc một Mục dàn ý/],
  ['slide trỏ tới Mục không có', input => { slide(input, 2).item_id = 'm9'; }, /Slide 2 \(«s3»\): ID Mục «m9» không có trong Dàn ý/],
  ['slide thiếu Bố cục mẫu', input => { delete slide(input, 1).layout; }, /Slide 1 \(«s1»\): thiếu tên Bố cục mẫu \(layout\)/],
  ['ghi chú giáo viên không phải chữ', input => { slide(input, 1).notes = ['ghi chú']; }, /Slide 1 \(«s1»\): ghi chú giáo viên \(notes\) phải là chữ/],
  ['danh sách phần tử không phải mảng', input => { slide(input, 1).elements = null; }, /Slide 1 \(«s1»\): danh sách phần tử \(elements\) phải là mảng/],
  ['phần tử thiếu ID', input => { delete element(input, 1).element_id; }, /Slide 1 \(«s1»\), phần tử 1: thiếu ID phần tử \(element_id\)/],
  ['ID phần tử bị trùng', input => { element(input, 2).element_id = 'e1'; }, /Slide 2 \(«s3»\), phần tử 1: ID phần tử «e1» bị trùng/],
  ['loại phần tử lạ', input => { element(input, 1).type = 'video'; }, /Slide 1 \(«s1»\), phần tử 1 \(«e1»\): loại phần tử «video» không hợp lệ/],
  ['vị trí không phải số', input => { element(input, 1).x = '120'; }, /phần tử 1 \(«e1»\): vị trí và kích thước \(x, y, w, h\) phải là số/],
  ['kích thước bằng 0', input => { element(input, 1).h = 0; }, /phần tử 1 \(«e1»\): kích thước \(w, h\) phải lớn hơn 0/],
  ['tràn mép phải khung 1600', input => { element(input, 1).w = 1481; }, /phần tử 1 \(«e1»\): nằm ngoài khung slide 1600 × 900/],
  ['tràn mép dưới khung 900', input => { element(input, 2).y = 221; }, /Slide 2 \(«s3»\), phần tử 1 \(«e3»\): nằm ngoài khung slide 1600 × 900/],
  ['vị trí âm', input => { element(input, 1).y = -1; }, /nằm ngoài khung slide 1600 × 900/],
  ['bước bắt đầu hiện âm', input => { element(input, 1).reveal = -1; }, /phần tử 1 \(«e1»\): bước bắt đầu hiện \(reveal\) phải là số nguyên không âm/],
  ['số bước hiện dần bằng 0', input => { element(input, 1).parts = 0; }, /phần tử 1 \(«e1»\): số bước hiện dần \(parts\) phải là số nguyên dương/],
  ['phần tử hình không trỏ tới Yêu cầu trực quan', input => { delete element(input, 2).visual_id; }, /Slide 2 \(«s3»\), phần tử 1 \(«e3»\): phần tử hình phải trỏ tới một Yêu cầu trực quan \(visual_id\) của Mục/],
  ['phần tử hình trỏ tới hình không có', input => { element(input, 2).visual_id = 'v-x'; }, /phần tử 1 \(«e3»\): Yêu cầu trực quan «v-x» không có trong Dàn ý/],
  ['hình đặt trên slide của Mục khác', input => { slide(input, 1).elements.push({ element_id: 'e9', type: 'graph', x: 0, y: 0, w: 800, h: 450, visual_id: 'v-graph' }); }, /Slide 1 \(«s1»\), phần tử 2 \(«e9»\): hình «v-graph» thuộc Mục «m3», không được đặt trên slide của Mục «m1»/],
  ['loại phần tử khác loại hình', input => { element(input, 2).type = 'bbt'; }, /phần tử 1 \(«e3»\): phần tử loại bbt không khớp loại hình graph của «v-graph»/],
  ['phần tử chữ trỏ tới hình', input => { element(input, 1).visual_id = 'v-graph'; }, /phần tử 1 \(«e1»\): chỉ phần tử hình \(graph, bbt, oxyz, solid\) mới trỏ tới Yêu cầu trực quan/],
  ['tiêu đề Bài giảng không phải chữ', input => { input.title = 42; }, /tiêu đề Bài giảng \(title\) phải là chữ/],
  ['bài SGK không phải chữ', input => { input.sgk = 12; }, /bài SGK \(sgk\) phải là chữ/],
  ['trình độ lớp không phải chữ', input => { input.level = 2; }, /trình độ lớp \(level\) phải là chữ/],
  ['slide sai thứ tự Dàn ý', input => { input.deck.slides.reverse(); }, /Slide 2 \(«s1»\): thuộc Mục 1 \(«m1»\) nhưng đứng sau slide của Mục 3; Bộ slide phải theo thứ tự Dàn ý/],
  ['Kế hoạch bài dạy sai cấu trúc', input => { input.plan = 'giáo án'; }, /Kế hoạch bài dạy \(plan\) không đúng cấu trúc/],
  ['chú thích bút sai cấu trúc', input => { input.annotations = []; }, /chú thích bút \(annotations\) không đúng cấu trúc/],
  ['phiếu trắc nghiệm sai cấu trúc', input => { input.polls = 'A'; }, /phiếu trắc nghiệm \(polls\) không đúng cấu trúc/]
]) test(`từ chối Bộ slide sai: ${rule}`, rejects(mutate, message));

test('nhập tệp bản 3 trả về Bài giảng đã chuẩn hóa', () => {
  const lesson = readLessonFile(JSON.stringify(lessonFile()));
  assert.equal(lesson.project_id, 'bai-giang-test');
  assert.equal(lesson.deck.slides[0].elements[0].parts, 1);
});

for (const [file, message] of [
  ['{"schema_version": 3,', /^Tệp không phải JSON hợp lệ/],
  [JSON.stringify({ schema_version: 2, project_id: 'cu', deck: { slides: [] } }), /^Phiên bản chưa hỗ trợ: tệp là dự án bản 2 của giao diện cũ\. Bàn làm việc chưa chuyển được dự án bản 2; hãy tắt Bàn làm việc để mở bằng giao diện cũ\./],
  [JSON.stringify({ ...lessonFile(), schema_version: 4 }), /^Phiên bản chưa hỗ trợ: tệp ghi bản 4; Bàn làm việc chỉ mở được Bài giảng bản 3\./],
  [JSON.stringify({ project_id: 'khong-ro' }), /^Phiên bản chưa hỗ trợ: tệp không ghi phiên bản; Bàn làm việc chỉ mở được Bài giảng bản 3\./],
  ['[]', /^Phiên bản chưa hỗ trợ: tệp không ghi phiên bản/]
]) test(`nhập tệp bị từ chối: ${message.source.slice(1, 40)}`, () => {
  assert.throws(() => readLessonFile(file), { name: 'LessonDataError', message });
});

test('giao diện cũ không mở Bài giảng bản 3 mà báo phiên bản chưa hỗ trợ', () => {
  assert.throws(() => assertLegacyProject(lessonFile()), { message: /^Phiên bản chưa hỗ trợ: đây là Bài giảng bản 3, chỉ mở được trong Bàn làm việc\./ });
  assert.throws(() => assertLegacyProject({ schema_version: 7, project_id: 'moi' }), { message: /^Phiên bản chưa hỗ trợ: dự án ghi bản 7\./ });
});

test('giao diện cũ vẫn mở dự án bản 2 như trước', () => {
  const project = { schema_version: 2, project_id: 'cu', deck: { slides: [] } };
  assert.equal(assertLegacyProject(project), project);
  for (const broken of [null, { schema_version: 2 }, { schema_version: 1, project_id: 'rat-cu' }])
    assert.throws(() => assertLegacyProject(broken), { message: 'Dự án không đúng định dạng' });
});

test('Bài giảng bản 3 lưu vào IndexedDB rồi mở lại đúng như đã lưu', async () => {
  installFakeIndexedDB();
  const lesson = storedLesson();
  await saveLesson(lesson);
  assert.deepEqual(await loadLesson(lesson.project_id), lesson);
});

test('danh sách Bài giảng chỉ gồm bản 3, xếp theo tiêu đề, và đếm riêng dự án bản 2', async () => {
  installFakeIndexedDB();
  await saveProject({ schema_version: 2, project_id: `cu-${++saved}`, title: 'Dự án cũ', deck: null });
  const b = storedLesson({ title: 'Bài B' }), a = storedLesson({ title: 'Bài A', deck: { review_token: 'duyet', slides: storedLesson().deck.slides } });
  await saveLesson(b);
  await saveLesson(a);
  const { lessons, legacyCount } = await listLessons();
  assert.equal(legacyCount, 1);
  assert.deepEqual(lessons, [
    { project_id: a.project_id, title: 'Bài A', sgk: 'Toán 12, Chương I, Bài 4', items: 5, slides: 2, expert_confirmed: true },
    { project_id: b.project_id, title: 'Bài B', sgk: 'Toán 12, Chương I, Bài 4', items: 5, slides: 2, expert_confirmed: false }
  ]);
});

test('lưu thất bại vì hết dung lượng thì báo lỗi và giữ bản đã lưu trước đó', async () => {
  const database = installFakeIndexedDB();
  const lesson = storedLesson({ title: 'Bản đã lưu' });
  await saveLesson(lesson);
  database.failNextCommit(new DOMException('Quota exceeded', 'QuotaExceededError'));
  await assert.rejects(saveLesson({ ...lesson, title: 'Bản mới' }), { name: 'QuotaExceededError' });
  assert.equal((await loadLesson(lesson.project_id)).title, 'Bản đã lưu');
});

test('dữ liệu sai không được ghi vào IndexedDB', async () => {
  installFakeIndexedDB();
  const lesson = storedLesson();
  lesson.outline.items[0].slide_count = 9;
  await assert.rejects(saveLesson(lesson), { name: 'LessonDataError', message: /số slide phải là số nguyên từ 1 đến 4/ });
  await assert.rejects(loadLesson(lesson.project_id), { name: 'LessonDataError', message: 'Không tìm thấy Bài giảng trên máy.' });
});

test('mở dự án đã lưu không phải bản 3 hoặc đã hỏng thì báo rõ lý do', async () => {
  installFakeIndexedDB();
  const old = `cu-${++saved}`, broken = storedLesson();
  await saveProject({ schema_version: 2, project_id: old, deck: null });
  await saveProject({ ...broken, outline: { items: 'hỏng' } });
  await assert.rejects(loadLesson(old), { message: /^Phiên bản chưa hỗ trợ: dự án đã lưu là dự án bản 2 của giao diện cũ/ });
  await assert.rejects(loadLesson(broken.project_id), { message: /^Dữ liệu Bài giảng không hợp lệ: Dàn ý \(outline\)/ });
});

test('dự án bản 2 không ghi đè được Bài giảng bản 3 cùng mã', async () => {
  installFakeIndexedDB();
  const lesson = storedLesson();
  await saveLesson(lesson);
  await assert.rejects(saveProject({ schema_version: 2, project_id: lesson.project_id, deck: null }),
    { message: /^Phiên bản chưa hỗ trợ: không ghi đè Bài giảng bản 3 bằng dự án bản 2/ });
  assert.deepEqual(await loadLesson(lesson.project_id), lesson);
});

// The session lives in App.jsx; here it is a plain variable with the same getter/updater contract.
function workbench(observe = () => {}) {
  let session = emptyWorkbench();
  const downloads = [];
  const actions = createWorkbenchActions({
    getSession: () => session,
    setSession: update => { session = typeof update === 'function' ? update(session) : update; observe(session); },
    download: (name, text) => downloads.push({ name, text })
  });
  return { actions, downloads, get session() { return session; } };
}
const quotaExceeded = () => new DOMException('Quota exceeded', 'QuotaExceededError');
const newFile = overrides => lessonFile({ project_id: `nhap-${++saved}`, ...overrides });

test('nhập tệp bản 3 thì mở Bài giảng, lưu vào máy và hiện trong danh sách', async () => {
  installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  await desk.actions.importFile(JSON.stringify(file));
  assert.deepEqual(desk.session.lesson, normalizeLesson(file));
  assert.equal(desk.session.saveState, 'saved');
  assert.equal(desk.session.notice, null);
  assert.deepEqual(desk.session.lessons.map(lesson => lesson.project_id), [file.project_id]);
  assert.deepEqual(await loadLesson(file.project_id), normalizeLesson(file));
});

test('nhập tệp sai thì báo rõ lỗi và giữ nguyên Bài giảng đang mở', async () => {
  installFakeIndexedDB();
  const desk = workbench(), open = newFile(), broken = newFile();
  broken.outline.items[2].slide_count = 6;
  await desk.actions.importFile(JSON.stringify(open));
  await desk.actions.importFile(JSON.stringify(broken));
  assert.equal(desk.session.lesson.project_id, open.project_id);
  assert.equal(desk.session.notice.kind, 'error');
  assert.match(desk.session.notice.message, /Mục 3 \(«m3»\): số slide phải là số nguyên từ 1 đến 4/);
});

test('lưu thất bại vì hết dung lượng vẫn giữ Bản soạn và báo lỗi', async () => {
  const database = installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  database.failNextCommit(quotaExceeded());
  await desk.actions.importFile(JSON.stringify(file));
  assert.deepEqual(desk.session.lesson, normalizeLesson(file));
  assert.equal(desk.session.saveState, 'unsaved');
  assert.equal(desk.session.notice.kind, 'save-failed');
  assert.match(desk.session.notice.message, /^Chưa lưu: bộ nhớ trình duyệt đã hết dung lượng\. Bản soạn vẫn đang mở/);
  desk.actions.exportLesson();
  assert.deepEqual(JSON.parse(desk.downloads[0].text), normalizeLesson(file));
});

test('Bản soạn chưa lưu không bị thay khi mở hay nhập bài khác, và lưu lại được', async () => {
  const database = installFakeIndexedDB();
  const desk = workbench(), other = storedLesson({ title: 'Bài khác' }), file = newFile();
  await saveLesson(other);
  database.failNextCommit(quotaExceeded());
  await desk.actions.importFile(JSON.stringify(file));
  await desk.actions.openLesson(other.project_id);
  await desk.actions.importFile(JSON.stringify(newFile()));
  await desk.actions.closeLesson();
  assert.equal(desk.session.lesson.project_id, file.project_id);
  assert.match(desk.session.notice.message, /^Bản soạn đang mở chưa được lưu\./);
  await desk.actions.retrySave();
  assert.equal(desk.session.saveState, 'saved');
  assert.equal(desk.session.notice, null);
  assert.deepEqual(await loadLesson(file.project_id), normalizeLesson(file));
  await desk.actions.openLesson(other.project_id);
  assert.equal(desk.session.lesson.title, 'Bài khác');
});

test('mở Bài giảng đã hỏng thì báo lỗi và giữ bài đang mở', async () => {
  installFakeIndexedDB();
  const desk = workbench(), open = newFile(), broken = storedLesson();
  await saveProject({ ...broken, deck: { slides: [{ slide_id: 'x', item_id: 'không-có', layout: 'Nội dung', elements: [] }] } });
  await desk.actions.importFile(JSON.stringify(open));
  await desk.actions.openLesson(broken.project_id);
  assert.equal(desk.session.lesson.project_id, open.project_id);
  assert.match(desk.session.notice.message, /Slide 1 \(«x»\): ID Mục «không-có» không có trong Dàn ý/);
});

test('nhập lại đúng tệp đã có trên máy thì mở bài, không hỏi lại', async () => {
  installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  await desk.actions.importFile(JSON.stringify(file));
  await desk.actions.closeLesson();
  await desk.actions.importFile(JSON.stringify(file));
  assert.equal(desk.session.lesson.project_id, file.project_id);
  assert.equal(desk.session.notice, null);
});

test('tệp cùng mã nhưng khác nội dung: hỏi trước, giữ được bản trên máy', async () => {
  installFakeIndexedDB();
  const desk = workbench(), stored = newFile({ title: 'Bản trên máy' });
  await desk.actions.importFile(JSON.stringify(stored));
  await desk.actions.importFile(JSON.stringify({ ...stored, title: 'Bản trong tệp' }));
  assert.equal(desk.session.notice.kind, 'conflict');
  assert.match(desk.session.notice.message, /^Trên máy đã có Bài giảng «Bản trên máy» cùng mã với tệp vừa nhập nhưng nội dung khác\./);
  assert.equal(desk.session.lesson.title, 'Bản trên máy');
  await desk.actions.keepStored();
  assert.equal(desk.session.notice, null);
  assert.equal(desk.session.lesson.title, 'Bản trên máy');
  assert.equal((await loadLesson(stored.project_id)).title, 'Bản trên máy');
});

test('tệp cùng mã nhưng khác nội dung: thay bản trên máy khi giáo viên đồng ý', async () => {
  installFakeIndexedDB();
  const desk = workbench(), stored = newFile({ title: 'Bản trên máy' });
  await desk.actions.importFile(JSON.stringify(stored));
  await desk.actions.importFile(JSON.stringify({ ...stored, title: 'Bản trong tệp' }));
  await desk.actions.replaceStored();
  assert.equal(desk.session.notice, null);
  assert.equal(desk.session.lesson.title, 'Bản trong tệp');
  assert.equal((await loadLesson(stored.project_id)).title, 'Bản trong tệp');
});

test('xuất tệp JSON của Bài giảng đang mở rồi nhập lại được đúng bài đó', async () => {
  installFakeIndexedDB();
  const desk = workbench();
  await desk.actions.importFile(JSON.stringify(newFile()));
  desk.actions.exportLesson();
  assert.equal(desk.downloads[0].name, 'bai-giang-khao-sat-ham-so-bac-ba-y-x-3-3x-1.json');
  assert.deepEqual(readLessonFile(desk.downloads[0].text), desk.session.lesson);
});

test('nhập được tệp giáo viên chọn từ máy, và báo rõ khi không đọc được tệp', async () => {
  installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  await desk.actions.importFile(new Blob([JSON.stringify(file)], { type: 'application/json' }));
  assert.equal(desk.session.lesson.project_id, file.project_id);
  await desk.actions.importFile({ text: () => Promise.reject(new Error('NotReadableError')) });
  assert.equal(desk.session.lesson.project_id, file.project_id);
  assert.equal(desk.session.notice.message, 'Không đọc được tệp: NotReadableError');
});

test('khi lưu thành công, Bản soạn chỉ hiện là đang lưu, không lúc nào hiện là chưa lưu', async () => {
  installFakeIndexedDB();
  const states = [];
  const desk = workbench(session => states.push(session.saveState));
  await desk.actions.importFile(JSON.stringify(newFile()));
  assert.ok(states.includes('saving'));
  assert.equal(states.includes('unsaved'), false);
  assert.equal(states.at(-1), 'saved');
});

test('khi khởi động, giao diện cũ không mở lại Bài giảng bản 3 dù đó là dự án mở gần nhất', async () => {
  installFakeIndexedDB();
  const lesson = storedLesson();
  await saveLesson(lesson);
  const store = values => ({ getItem: key => values[key] ?? null, setItem: (key, value) => { values[key] = String(value); } });
  globalThis.localStorage = store({ 'lessonai-active-project': lesson.project_id });
  globalThis.sessionStorage = store({});
  const project = await restoreProject();
  assert.equal(project.schema_version, 2);
  assert.notEqual(project.project_id, lesson.project_id);
  assert.deepEqual(await loadLesson(lesson.project_id), lesson);
});

test('tệp bản 3 trùng mã với dự án bản 2 trên máy thì không ghi đè dự án đó', async () => {
  installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  const old = { schema_version: 2, project_id: file.project_id, title: 'Dự án cũ', deck: null };
  await saveProject(old);
  await desk.actions.importFile(JSON.stringify(file));
  assert.equal(desk.session.lesson, null);
  assert.equal(desk.session.notice.kind, 'error');
  assert.match(desk.session.notice.message, /^Phiên bản chưa hỗ trợ: trên máy có dự án bản 2 «Dự án cũ» cùng mã với tệp này\./);
  await assert.rejects(loadLesson(file.project_id), { message: /dự án đã lưu là dự án bản 2/ });
});

test('sửa, thêm, đổi thứ tự và xóa Mục rồi mở lại đúng Dàn ý đã lưu', async () => {
  installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  await desk.actions.importFile(JSON.stringify(file));
  const original = desk.session.lesson.outline.items[0];
  await desk.actions.editItem(original.item_id, { title: 'Sửa tiêu đề', points: ['Ý đã sửa'], slide_count: 4, minutes: 8 });
  const newId = await desk.actions.addItem(original.activity, 'Tình huống khởi động');
  assert.ok(newId);
  const initialIndex = desk.session.lesson.outline.items.findIndex(item => item.item_id === newId);
  await desk.actions.moveItem(newId, -1);
  assert.equal(desk.session.lesson.outline.items[initialIndex - 1].item_id, newId);
  await desk.actions.removeItem(newId);
  const saved = await loadLesson(file.project_id);
  assert.deepEqual(saved.outline.items[0], { ...original, title: 'Sửa tiêu đề', points: ['Ý đã sửa'], slide_count: 4, minutes: 8, needs_review: true });
});

test('lỗi lưu Mục giữ Bản soạn vừa sửa để lưu lại', async () => {
  const db = installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  await desk.actions.importFile(JSON.stringify(file));
  const original = desk.session.lesson.outline.items[0];
  db.failNextCommit(quotaExceeded());
  await desk.actions.editItem(original.item_id, { title: 'Sửa khi hết dung lượng' });
  assert.equal(desk.session.saveState, 'unsaved');
  assert.equal(desk.session.lesson.outline.items[0].title, 'Sửa khi hết dung lượng');
  assert.equal((await loadLesson(file.project_id)).outline.items[0].title, original.title);
});

test('sửa dữ kiện trong chữ Mục đưa hình đã xác nhận về đề xuất', async () => {
  installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  await desk.actions.importFile(JSON.stringify(file));
  const item = desk.session.lesson.outline.items.find(item => item.visuals.some(visual => visual.status === 'confirmed'));
  await desk.actions.editItem(item.item_id, { minutes: item.minutes + 1 });
  assert.deepEqual(desk.session.lesson.outline.items.find(current => current.item_id === item.item_id).visuals, item.visuals);
  await desk.actions.editItem(item.item_id, { points: ['Dữ kiện mới'] });
  const revised = desk.session.lesson.outline.items.find(current => current.item_id === item.item_id);
  assert.ok(revised.visuals.length > 0);
  for (const visual of revised.visuals) {
    assert.equal(visual.status, 'proposed');
    assert.equal(visual.requirement_token, undefined);
  }
});

test('kéo thả và đổi cỡ phần tử bám lưới 20, tăng revision, xóa Xác nhận chuyên môn, đánh dấu slide đã sửa tay và giữ nguyên Dàn ý (#42)', async () => {
  installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  file.deck.review_token = 'signed-expert-token';
  await desk.actions.importFile(JSON.stringify(file));
  const beforeOutline = structuredClone(desk.session.lesson.outline);
  const beforeRevision = desk.session.lesson.deck.revision;
  const slideId = desk.session.lesson.deck.slides[0].slide_id;
  const elId = desk.session.lesson.deck.slides[0].elements[0].element_id;

  await desk.actions.changeElement(slideId, elId, { x: 133, y: 247, w: 611, h: 189 });
  const after = desk.session.lesson;
  const movedEl = after.deck.slides[0].elements[0];
  assert.equal(movedEl.x, 140);
  assert.equal(movedEl.y, 240);
  assert.equal(movedEl.w, 620);
  assert.equal(movedEl.h, 180);
  assert.equal(after.deck.revision, beforeRevision + 1);
  assert.equal(after.deck.review_token, undefined);
  assert.equal(after.deck.slides[0].edited, true);
  assert.deepEqual(after.outline, beforeOutline);
});

test('chữ quá dài vượt ngưỡng thu nhỏ tối thiểu 24pt thì phần tử mang dấu tràn (#42)', () => {
  const shortEl = { element_id: 'e1', type: 'paragraph', x: 100, y: 100, w: 800, h: 200, text: 'Hàm số đồng biến trên R.' };
  const longEl = {
    element_id: 'e2',
    type: 'paragraph',
    x: 100,
    y: 100,
    w: 240,
    h: 80,
    text: 'Đoạn văn rất dài vượt quá kích thước hộp chứa sau khi đã thu nhỏ tới cỡ chữ tối thiểu 24pt trên khung trình chiếu 16:9. '.repeat(4),
  };
  assert.equal(detectElementOverflow(shortEl), false);
  assert.equal(detectElementOverflow(longEl), true);
  const file = normalizeLesson(newFile());
  const updated = updateSlideElement(file, file.deck.slides[0].slide_id, file.deck.slides[0].elements[0].element_id, {
    w: 200,
    h: 60,
    text: longEl.text,
  });
  assert.equal(updated.deck.slides[0].elements[0].overflow, true);
});

test('công thức cao hơn ô thì thu nhỏ cho vừa, tới cỡ tối thiểu vẫn không vừa thì mang dấu tràn', () => {
  const fit = (latex, h) => measureElementTextFit({ type: 'formula', w: 1400, h, latex });
  const system = '\\begin{cases} x = 1 + 2t \\\\ y = -t \\\\ z = 3 + t \\end{cases}'; // cao 209 px ở cỡ gốc, đo trong Chrome
  assert.deepEqual(fit('\\frac{x+1}{x-1}', 140), { fontSize: 46, overflow: false });
  assert.deepEqual(fit(system, 140), { fontSize: 30, overflow: false });
  assert.deepEqual(fit(`$$${system}$$`, 140), { fontSize: 30, overflow: false });
  assert.deepEqual(fit(system, 100), { fontSize: 24, overflow: true });
  assert.deepEqual(fit('a = b \\\\ c = d \\\\ e = f', 140), { fontSize: 34, overflow: false });
  assert.deepEqual(fit('\\frac{', 140), { fontSize: 46, overflow: false });
});

test('quy tắc đánh dấu Cần xem lại khi sửa Mục và sinh lại chỉ thay slide của đúng Mục đó (#43)', async () => {
  installFakeIndexedDB();
  const desk = workbench(), file = newFile();
  for (const item of file.outline.items) item.needs_review = false;
  await desk.actions.importFile(JSON.stringify(file));

  const target = desk.session.lesson.outline.items[0];
  // Sửa số phút không đánh dấu Cần xem lại
  await desk.actions.editItem(target.item_id, { minutes: target.minutes + 2 });
  assert.equal(desk.session.lesson.outline.items[0].needs_review, false);

  // Sửa số slide đánh dấu Cần xem lại
  await desk.actions.editItem(target.item_id, { slide_count: 2 });
  assert.equal(desk.session.lesson.outline.items[0].needs_review, true);

  // Sinh lại chỉ thay slide của Mục đó và xóa dấu Cần xem lại
  const otherSlidesBefore = desk.session.lesson.deck.slides.filter(s => s.item_id !== target.item_id);
  const replaced = replaceItemSlides(desk.session.lesson, target.item_id, [
    { slide_id: 's-regen-1', item_id: target.item_id, layout: 'Mở đầu', notes: '', elements: [{ element_id: 'el-r1', type: 'title', x: 120, y: 280, w: 1360, h: 220, text: 'Slide mới 1' }] },
    { slide_id: 's-regen-2', item_id: target.item_id, layout: 'Nội dung', notes: '', elements: [{ element_id: 'el-r2', type: 'title', x: 100, y: 80, w: 1400, h: 100, text: 'Slide mới 2' }] },
  ]);
  assert.equal(replaced.outline.items[0].needs_review, false);
  assert.deepEqual(
    replaced.deck.slides.filter(s => s.item_id === target.item_id).map(s => s.slide_id),
    ['s-regen-1', 's-regen-2'],
  );
  assert.deepEqual(replaced.deck.slides.filter(s => s.item_id !== target.item_id), otherSlidesBefore);
});

test('Cài đặt lưu nhà cung cấp và model, Phân tích lớp học cập nhật trình độ lớp (#46)', () => {
  const desk = workbench();
  desk.actions.updateSettings({ model_provider: 'groq', model_id: 'llama-3.3-70b-versatile' });
  assert.deepEqual(desk.session.settings, { model_provider: 'groq', model_id: 'llama-3.3-70b-versatile' });
  desk.actions.applyClassLevel('advanced');
  assert.equal(desk.session.preferredLevel, 'advanced');
});

test('bỏ phiếu trắc nghiệm lưu vào polls[slide_id] và tự xóa khi sửa câu hỏi hoặc phương án (#47)', () => {
  const base = normalizeLesson({
    ...newFile(),
    deck: {
      revision: 1,
      slides: [
        {
          slide_id: 's-quiz',
          item_id: 'm4',
          layout: 'Câu hỏi trắc nghiệm',
          elements: [
            {
              element_id: 'el-q',
              type: 'quiz',
              x: 100,
              y: 200,
              w: 1400,
              h: 640,
              question: 'Cực đại tại đâu?',
              options: [
                { label: 'A', text: '1', correct: false, why: 'Sai' },
                { label: 'B', text: '-1', correct: true, why: 'Đúng' },
                { label: 'C', text: '0', correct: false, why: 'Sai' },
                { label: 'D', text: '2', correct: false, why: 'Sai' },
              ],
            },
          ],
        },
      ],
    },
  });
  const voted = updateSlidePoll(base, 's-quiz', { A: 3, B: 18, C: 2, D: 1 });
  assert.deepEqual(voted.polls['s-quiz'], { A: 3, B: 18, C: 2, D: 1 });

  // Sửa vị trí phần tử quiz không xóa phiếu
  const moved = updateSlideElement(voted, 's-quiz', 'el-q', { x: 120 });
  assert.deepEqual(moved.polls['s-quiz'], { A: 3, B: 18, C: 2, D: 1 });

  // Sửa nội dung câu hỏi xóa phiếu cũ
  const editedQ = updateSlideElement(moved, 's-quiz', 'el-q', { question: 'Câu hỏi đã đổi?' });
  assert.equal(editedQ.polls['s-quiz'], undefined);
});

test('chọn lại đáp án đúng hay sửa lời giải thích giữ số phiếu và hình đã xác nhận, chỉ Xác nhận chuyên môn phải làm lại; sửa chữ phương án thì mất cả ba', () => {
  const file = lessonFile();
  file.deck.review_token = 'token-chuyen-mon';
  file.deck.slides.push({
    slide_id: 's-quiz', item_id: 'm3', layout: 'Câu hỏi trắc nghiệm', // the Mục that holds the confirmed graph
    elements: [{
      element_id: 'el-q', type: 'quiz', x: 100, y: 200, w: 1400, h: 640, question: 'Cực đại tại đâu?',
      options: ['A', 'B', 'C', 'D'].map((label, i) => ({ label, text: `$x = ${i - 2}$`, correct: label === 'A', why: 'Lời giải thích cũ' })),
    }],
  });
  const lesson = updateSlidePoll(normalizeLesson(file), 's-quiz', { A: 3, B: 18, C: 2, D: 1 });
  const edit = change => updateSlideElement(lesson, 's-quiz', 'el-q', { options: lesson.deck.slides.at(-1).elements[0].options.map(option => ({ ...option, ...change(option) })) });
  const state = ({ polls, outline, deck }) => ({ votes: polls['s-quiz'], graph: outline.items[2].visuals[0].status, confirmed: deck.review_token, edited: deck.slides.at(-1).edited });

  const votes = { A: 3, B: 18, C: 2, D: 1 };
  assert.deepEqual(state(lesson), { votes, graph: 'confirmed', confirmed: 'token-chuyen-mon', edited: undefined });
  for (const change of [option => ({ correct: option.label === 'B' }), () => ({ why: 'Lời giải thích mới' })]) {
    assert.deepEqual(state(edit(change)), { votes, graph: 'confirmed', confirmed: undefined, edited: true });
  }
  assert.deepEqual(state(edit(option => ({ text: `${option.text}.` }))), { votes: undefined, graph: 'proposed', confirmed: undefined, edited: true });
});

test('sửa chữ, công thức, bảng hay câu hỏi trên slide đưa hình đã xác nhận của Mục về đề xuất; kéo thả thì không (#51)', () => {
  for (const [type, content, change] of [
    ['paragraph', { text: 'Cho hàm số bậc ba' }, { text: 'Cho hàm số bậc bốn' }],
    ['steps', { items: ['Tính đạo hàm'] }, { items: ['Tính đạo hàm', 'Xét dấu'] }],
    ['formula', { latex: 'y = x^3' }, { latex: 'y = x^4' }],
    ['table', { headers: ['x', 'y'], rows: [['0', '1']] }, { headers: ['t', 'y'] }],
    ['table', { headers: ['x', 'y'], rows: [['0', '1']] }, { rows: [['0', '2']] }],
    ['quiz', { question: 'Cực đại tại đâu?', options: [] }, { question: 'Cực tiểu tại đâu?' }],
  ]) {
    const file = lessonFile();
    file.deck.slides.push({ slide_id: 's-sua', item_id: 'm3', layout: 'Nội dung', elements: [{ element_id: 'e-sua', type, x: 100, y: 200, w: 1400, h: 640, ...content }] });
    const graph = changes => updateSlideElement(normalizeLesson(file), 's-sua', 'e-sua', changes).outline.items[2].visuals[0];
    assert.equal(graph({ x: 120, h: 600 }).status, 'confirmed', type);
    assert.deepEqual([graph(change).status, graph(change).requirement_token], ['proposed', undefined], `${type} ${Object.keys(change)}`);
  }
});

// A Bài giảng open on the desk whose last slide is a voted question, in the Mục that holds the confirmed graph.
async function deskWithVotedQuestion() {
  const database = installFakeIndexedDB(), desk = workbench(), file = newFile({ polls: { 's-quiz': { A: 3, B: 18, C: 2, D: 1 } } });
  const options = ['A', 'B', 'C', 'D'].map((label, i) => ({ label, text: `$x = ${i - 2}$`, correct: label === 'B', why: 'Lời giải thích cũ' }));
  file.deck.review_token = 'token-chuyen-mon';
  file.deck.slides.push({
    slide_id: 's-quiz', item_id: 'm3', layout: 'Câu hỏi trắc nghiệm',
    elements: [
      { element_id: 'el-t', type: 'title', x: 100, y: 80, w: 1400, h: 100, text: 'Luyện tập' },
      { element_id: 'el-q', type: 'quiz', x: 100, y: 200, w: 1400, h: 640, question: 'Cực đại tại đâu?', options },
    ],
  });
  await desk.actions.importFile(JSON.stringify(file));
  return { database, desk, options, apply: diffs => desk.actions.applyAssistantPatch({ slide_id: 's-quiz', diffs }) };
}

test('«Áp dụng» đề xuất của Trợ giảng AI theo cùng quy tắc sửa tay, và giữ chỗ phần tử giáo viên vừa kéo (#45)', async () => {
  const { desk, options, apply } = await deskWithVotedQuestion();
  const state = () => {
    const { polls, outline, deck } = desk.session.lesson, [title, quiz] = deck.slides.at(-1).elements;
    return { votes: polls['s-quiz']?.B, graph: outline.items[2].visuals[0].status, confirmed: deck.review_token, titleX: title.x, question: quiz.question, why: quiz.options[0].why };
  };
  // Clearer reasons for the same question: votes and figure still hold, only Xác nhận chuyên môn has to be given again.
  await apply([{ element_id: 'el-q', after: { question: 'Cực đại tại đâu?', options: options.map(option => ({ ...option, why: 'Lời giải thích rõ hơn' })) } }]);
  assert.deepEqual(state(), { votes: 18, graph: 'confirmed', confirmed: undefined, titleX: 100, question: 'Cực đại tại đâu?', why: 'Lời giải thích rõ hơn' });

  await desk.actions.changeElement('s-quiz', 'el-t', { x: 200 }); // while the next proposal is open
  await apply([{ element_id: 'el-t', after: { text: 'Luyện tập nhanh' } }, { element_id: 'el-q', after: { question: 'Cực tiểu tại đâu?', options } }]);
  assert.deepEqual(state(), { votes: undefined, graph: 'proposed', confirmed: undefined, titleX: 200, question: 'Cực tiểu tại đâu?', why: 'Lời giải thích cũ' });
  assert.equal(desk.session.lesson.deck.slides.at(-1).elements[0].text, 'Luyện tập nhanh');
  assert.deepEqual(await loadLesson(desk.session.lesson.project_id), desk.session.lesson);
});

test('Trợ giảng AI không đề xuất thay đổi nào thì «Áp dụng» không đụng tới bài, Xác nhận chuyên môn còn nguyên (#45)', async () => {
  const { desk, apply } = await deskWithVotedQuestion(), before = desk.session.lesson;
  assert.equal(await apply([]), true);
  assert.equal(desk.session.lesson, before);
  assert.equal(before.deck.review_token, 'token-chuyen-mon');
});

test('Bản soạn chưa lưu được thì «Áp dụng» báo là chưa áp dụng, lưu lại xong mới áp dụng được (#45)', async () => {
  const { database, desk, apply } = await deskWithVotedQuestion();
  const proposal = [{ element_id: 'el-t', after: { text: 'Luyện tập nhanh' } }], title = () => desk.session.lesson.deck.slides.at(-1).elements[0];
  database.failNextCommit(quotaExceeded());
  await desk.actions.changeElement('s-quiz', 'el-t', { x: 200 });
  assert.equal(await apply(proposal), false);
  assert.equal(title().text, 'Luyện tập');
  await desk.actions.retrySave();
  assert.equal(await apply(proposal), true);
  assert.deepEqual([title().text, title().x], ['Luyện tập nhanh', 200]);
});

test('đề xuất của Trợ giảng AI chỉ nêu phần chữ sẽ đổi so với slide lúc này, theo tên các ô của biểu mẫu sửa (#45)', () => {
  const options = ['A', 'B', 'C', 'D'].map((label, i) => ({ label, text: `$x = ${i - 2}$`, correct: label === 'B', why: 'Lời giải thích cũ' }));
  const slide = { elements: [
    { element_id: 'title', type: 'title', text: 'Luyện tập', items: null },
    { element_id: 'steps', type: 'steps', items: ['Tập xác định', 'Đạo hàm', 'Kết luận'] },
    { element_id: 'formula', type: 'formula', latex: 'x^2' },
    { element_id: 'table', type: 'table', headers: ['x', 'y'], rows: [['0', '1'], ['1', '-1']] },
    { element_id: 'quiz', type: 'quiz', question: 'Cực đại tại đâu?', options },
  ] };
  const rowsOf = diffs => proposedChanges(slide, diffs).map(row => [row.part, row.before, row.after]);
  const changes = (element_id, after, before) => rowsOf([{ element_id, before, after }]);

  assert.deepEqual(changes('title', { text: 'Luyện tập nhanh' }), [['', 'Luyện tập', 'Luyện tập nhanh']]);
  assert.deepEqual(changes('steps', { items: ['Tập xác định', 'Xét dấu đạo hàm', 'Kết luận', 'Vẽ đồ thị'] }), [['Dòng 2', 'Đạo hàm', 'Xét dấu đạo hàm'], ['Dòng 4', '', 'Vẽ đồ thị']]);
  assert.deepEqual(changes('steps', { items: ['Tập xác định', 'Đạo hàm'] }), [['Dòng 3', 'Kết luận', '']]);
  assert.deepEqual(changes('table', { headers: ['x', "y'"], rows: [['0', '1'], ['2', '-1']] }), [['Tiêu đề cột 2', 'y', "y'"], ['Hàng 2, cột 1', '1', '2']]);
  assert.deepEqual(changes('quiz', { question: 'Cực tiểu tại đâu?', options }), [['', 'Cực đại tại đâu?', 'Cực tiểu tại đâu?']]);
  const corrected = options.map(option => ({ ...option, correct: option.label === 'C', text: option.label === 'D' ? '$x = 5$' : option.text, why: option.label === 'B' ? 'Lời giải thích mới' : option.why }));
  assert.deepEqual(changes('quiz', { question: 'Cực đại tại đâu?', options: corrected }), [
    ['Phương án D', '$x = 1$', '$x = 5$'], ['Đáp án đúng', 'B', 'C'], ['Giải thích B', 'Lời giải thích cũ', 'Lời giải thích mới'],
  ]);
  // The teacher rewrote the formula after asking: what «Áp dụng» replaces is what stands on the slide now, not what the AI read.
  assert.deepEqual(changes('formula', { latex: 'x^3' }, { latex: 'x' }), [['', 'x^2', 'x^3']]);
  assert.deepEqual(changes('formula', { latex: 'x^2' }, { latex: 'x' }), []);
  assert.deepEqual(changes('đã xóa khỏi slide', { text: 'Luyện tập nhanh' }), []);
  // The AI can change one element twice; the later answer already holds the earlier one, and the rows follow the slide from top to bottom.
  assert.deepEqual(rowsOf([
    { element_id: 'quiz', after: { question: 'Cực tiểu tại đâu?', options } }, { element_id: 'quiz', after: { question: 'Cực tiểu tại đâu?', options: corrected } }, { element_id: 'title', after: { text: 'Luyện tập nhanh' } },
  ]).map(([part]) => part), ['', '', 'Phương án D', 'Đáp án đúng', 'Giải thích B']);
});

test('thêm và xóa phần tử trên canvas tăng revision, xóa review_token và đánh dấu slide đã sửa tay (#48)', () => {
  const base = normalizeLesson({
    ...newFile(),
    deck: {
      revision: 2,
      review_token: 'token-chuyen-mon',
      slides: [
        {
          slide_id: 's1',
          item_id: 'm1',
          layout: 'Mở đầu',
          elements: [{ element_id: 'e1', type: 'title', x: 120, y: 280, w: 1360, h: 220, text: 'Tiêu đề' }],
        },
      ],
    },
  });
  const withFormula = addSlideElement(base, 's1', { element_id: 'e-f', type: 'formula', latex: 'x^2 + 1 = 0' });
  assert.equal(withFormula.deck.revision, 3);
  assert.equal(withFormula.deck.review_token, undefined);
  assert.equal(withFormula.deck.slides[0].edited, true);
  assert.equal(withFormula.deck.slides[0].elements.length, 2);

  const afterRemove = removeSlideElement(withFormula, 's1', 'e-f');
  assert.equal(afterRemove.deck.revision, 4);
  assert.equal(afterRemove.deck.slides[0].elements.length, 1);
});

test('thêm Yêu cầu trực quan, đặt hình sang slide khác trong cùng Mục và chặn đặt sang Mục khác (#51)', () => {
  const base = normalizeLesson({
    ...newFile(),
    deck: {
      revision: 1,
      slides: [
        { slide_id: 's1', item_id: 'm1', layout: 'Mở đầu', elements: [] },
        { slide_id: 's3a', item_id: 'm3', layout: 'Chữ trái, hình phải', elements: [] },
        { slide_id: 's3b', item_id: 'm3', layout: 'Nội dung', elements: [] },
      ],
    },
  });
  const withVis = addItemVisual(base, 'm3', {
    visual_id: 'v-new-graph',
    kind: 'graph',
    label: '$y = x^3$',
    data: { expression: 'x^3', x_min: -2, x_max: 2 },
  }, 's3a');
  assert.ok(withVis.deck.slides[1].elements.some(el => el.visual_id === 'v-new-graph'));

  // Đặt thêm lên slide s3b cùng thuộc Mục m3 -> thành công
  const duplicated = placeVisualOnItemSlide(withVis, 'v-new-graph', 's3b');
  assert.ok(duplicated.deck.slides[2].elements.some(el => el.visual_id === 'v-new-graph'));

  // Đặt sang slide s1 thuộc Mục m1 -> bị chặn theo ADR 0003
  assert.throws(
    () => placeVisualOnItemSlide(duplicated, 'v-new-graph', 's1'),
    { name: 'LessonDataError', message: /thuộc Mục «m3», không được đặt trên slide của Mục «m1»/ },
  );

  // Sửa dữ kiện của hình đã xác nhận đưa hình về trạng thái proposed
  const resetVis = updateItemVisual(duplicated, 'm3', 'v-graph', { data: { expression: 'x^3 - 3x + 1', x_min: -5, x_max: 5 } });
  const updatedGraph = resetVis.outline.items.find(it => it.item_id === 'm3').visuals.find(v => v.visual_id === 'v-graph');
  assert.equal(updatedGraph.status, 'proposed');
  assert.equal(updatedGraph.requirement_token, undefined);
});

test('chuyển dự án bản 2 sang Bài giảng bản 3 giữ nguyên bản 2 gốc trong IndexedDB, giữ giáo án/trắc nghiệm và lược bỏ hình dãy số/bất phương trình (#58)', async () => {
  installFakeIndexedDB();
  const v2Project = {
    schema_version: 2,
    project_id: 'du-an-ban-2-goc',
    title: 'Khảo sát và hình không gian',
    deck: {
      presentation_title: 'Khảo sát và hình không gian',
      slides: [
        { slide_id: 'old-1', type: 'TITLE_SLIDE', title: 'Mở đầu bài học', bullet_points: ['Giới thiệu'] },
        {
          slide_id: 'old-2',
          type: 'CONCEPT_SLIDE',
          title: 'Đồ thị hàm bậc ba',
          bullet_points: ['Xét $y = x^3 - 3x$'],
          main_definition_latex: "y' = 3x^2 - 3",
          chart_spec: { kind: 'function_plot', expression: 'x^3 - 3*x', x_min: -3, x_max: 3, requirement_token: 'old-tok' },
        },
        {
          slide_id: 'old-3',
          type: 'CONCEPT_SLIDE',
          title: 'Cấp số cộng lớp 11',
          bullet_points: ['Dãy số cộng'],
          chart_spec: { kind: 'arithmetic_sequence', first_term: 1, common_difference: 2, count: 5 },
        },
        {
          slide_id: 'old-4',
          type: 'EXERCISE_SLIDE',
          layout: 'QUIZ_OPTION',
          title: 'Câu hỏi củng cố',
          question: 'Đạo hàm của $x^3$ là?',
          quiz_options: [
            { label: 'A', text: '$3x^2$', is_correct: true, distractor_rationale: 'Đúng' },
            { label: 'B', text: '$x^2$', is_correct: false, distractor_rationale: 'Thiếu hệ số 3' },
            { label: 'C', text: '$3x$', is_correct: false, distractor_rationale: 'Sai số mũ' },
            { label: 'D', text: '$1$', is_correct: false, distractor_rationale: 'Sai' },
          ],
        },
      ],
    },
    plan: {
      lesson_title: 'Khảo sát và hình không gian',
      subject: 'Toán học',
      grade: 12,
      knowledge_goals: ['Nắm khảo sát hàm số'],
      activities: [],
    },
  };
  await saveProject(v2Project);

  const desk = workbench();
  await desk.actions.openLesson('du-an-ban-2-goc');

  const migrated = desk.session.lesson;
  assert.ok(migrated);
  assert.equal(migrated.schema_version, 3);
  assert.equal(migrated.project_id, 'du-an-ban-2-goc-v3');
  assert.equal(migrated.migrated_from_v2, 'du-an-ban-2-goc');
  assert.equal(migrated.outline.items.length, 4);
  assert.equal(migrated.deck.slides.length, 4);
  assert.equal(migrated.plan.lesson_title, 'Khảo sát và hình không gian');

  // Hình đồ thị được chuyển sang proposed để xác nhận lại
  const itemWithGraph = migrated.outline.items.find(it => it.title === 'Đồ thị hàm bậc ba');
  assert.equal(itemWithGraph.visuals.length, 1);
  assert.equal(itemWithGraph.visuals[0].kind, 'graph');
  assert.equal(itemWithGraph.visuals[0].status, 'proposed');
  assert.equal(itemWithGraph.visuals[0].requirement_token, undefined);

  // Hình arithmetic_sequence bị lược bỏ và thông báo nêu rõ tên slide
  const itemDropped = migrated.outline.items.find(it => it.title === 'Cấp số cộng lớp 11');
  assert.equal(itemDropped.visuals.length, 0);
  assert.match(desk.session.notice.message, /Cấp số cộng lớp 11/);

  // Bản ghi bản 2 gốc trong IndexedDB vẫn còn nguyên vẹn
  const rawList = await listLessons();
  assert.ok(rawList.legacyProjects.some(p => p.project_id === 'du-an-ban-2-goc'));
});

const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
// Slides of the old studio, in the middle of a deck that has an opening and a closing slide.
const convert = slides => convertLegacyProjectToV3({ schema_version: 2, project_id: 'cu', title: 'Bài cũ', deck: { slides } });
const converted = slides => convert(slides).lesson.deck.slides;
const boxesOf = ({ elements }) => elements.map(({ x, y, w, h }) => [x, y, w, h]);
// How far a list runs out of its box, with the sizes of workbench.css, all in em: line height 1.42, the circle around the number of a step, the space after an entry.
const runsOver = ({ type, w, h, items }, fontSize) => {
  const [bullet, circle, gap] = type === 'steps' ? [84, 1.53, 0.53] : [52, 0, 0.444];
  const perLine = Math.floor((w - bullet) / (fontSize * 0.54));
  return items.reduce((sum, entry) => sum + Math.max(circle, Math.ceil(entry.length / perLine) * 1.42) + gap, -gap) * fontSize - h;
};

test('bước giải: vòng tròn đánh số và khoảng cách được tính vào chiều cao, nên danh sách không vừa ô luôn được báo «Tràn chữ»', () => {
  for (const type of ['steps', 'text']) {
    for (const length of [10, 40, 120]) {
      for (let count = 1; count <= 12; count += 1) {
        for (let h = 60; h <= 640; h += 20) {
          const list = { type, w: 1400, h, items: Array.from({ length: count }, () => 'x'.repeat(length)) };
          const { fontSize, overflow } = measureElementTextFit(list);
          if (!overflow) assert.ok(runsOver(list, fontSize) <= 0.2 * fontSize, `${count} × ${length} chữ ${type}, ô cao ${h}: cỡ ${fontSize} mà tràn ${runsOver(list, fontSize)} px, không báo`);
          else assert.ok(runsOver(list, 24) > -20, `${count} × ${length} chữ ${type}, ô cao ${h}: báo tràn dù còn thừa ${-runsOver(list, 24)} px`);
        }
      }
    }
  }
  assert.deepEqual(measureElementTextFit({ type: 'steps', w: 1400, h: 400, items: ['Tập xác định', 'Đạo hàm', 'Bảng biến thiên', 'Đồ thị'] }), { fontSize: 34, overflow: false });
});

// 840: below it the PPTX export prints the «Bản nháp» line of a deck that is not confirmed yet.
test('chuyển dự án bản 2: không ô nào đè lên ô khác hay ra ngoài slide, dù slide cũ có những phần nào', () => {
  const lines = size => Array.from({ length: size * 3 }, (_, i) => `Ý ${i + 1}: ${'hàm số đồng biến '.repeat(size)}`);
  const parts = size => [
    { subtitle: 'Toán 12, Chương I, Bài 4' },
    { bullet_points: lines(size) },
    { worked_solution_steps: lines(size) },
    { main_definition_latex: "y' = 3x^2 - 3" },
    { question: 'Đạo hàm của $x^3$ là?' },
    { quiz_options: ['A', 'B', 'C', 'D'].map((label, i) => ({ label, text: `$${i + 1}x^2$`, is_correct: i === 2 })) },
    { chart_spec: { kind: 'function_plot', expression: 'x^3 - 3*x' } },
    { has_3d: true, polyhedron_type: 'cube' },
    { blocks: [{ type: 'text', text: 'Nhận xét' }, { type: 'image', data_url: PICTURE, alt: 'Ảnh' }], table_data: { rows: [['x', 'y'], [0, 1]] } },
  ];
  const clash = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const figures = new Set(['graph', 'solid', 'image']);
  for (const size of [1, 4]) {
    for (let chosen = 0; chosen < 2 ** parts(size).length; chosen += 1) { // every combination of those parts, with short and with long text
      const content = Object.assign({}, ...parts(size).filter((_, i) => chosen & (1 << i)));
      const slides = converted(['TITLE_SLIDE', 'CONCEPT_SLIDE', 'SUMMARY_SLIDE'].map((type, i) => ({ slide_id: `s${i}`, type, title: 'Khảo sát hàm số', ...content })));
      for (const { layout, elements } of slides) {
        const where = `${layout}, ${size === 1 ? 'ngắn' : 'dài'}: ${elements.map(element => element.type).join(', ')}`;
        assert.deepEqual(elements.flatMap((a, i) => elements.slice(i + 1).filter(b => clash(a, b)).map(b => `${a.type} đè ${b.type}`)), [], where);
        assert.ok(elements.every(({ x, y, w, h }) => x >= 0 && y >= 0 && x + w <= 1600 && y + h <= 840 && h >= (elements.length <= 7 ? 60 : 20)), `${where}: ${JSON.stringify(boxesOf({ elements }))}`);
        const column = elements.filter(element => !figures.has(element.type) && element.type !== 'steps').map(element => element.y);
        assert.deepEqual(column, [...column].sort((a, b) => a - b), `${where}: đọc từ trên xuống`);
        const quiz = elements.find(element => element.type === 'quiz');
        assert.ok(!quiz || (quiz.w >= 1360 && quiz === elements.filter(element => !figures.has(element.type)).at(-1)), `${where}: câu trắc nghiệm đủ bề ngang, nằm dưới cùng`);
        assert.ok(elements.every(element => !figures.has(element.type) || (element.w >= 260 && element.h >= 140)), `${where}: hình còn đủ lớn để xem`);
        if (size === 1 && elements.length <= 7 && !(quiz && elements.some(element => figures.has(element.type)))) assert.ok(!elements.some(element => measureElementTextFit(element).overflow), `${where}: nội dung ngắn không bị báo tràn chữ`);
      }
    }
  }
});

test('chuyển dự án bản 2: slide có nhiều phần hơn mức xếp nổi vẫn chuyển được, không bỏ phần nào', () => {
  const many = (count, part) => Array.from({ length: count }, (_, i) => part(i));
  const images = count => many(count, i => ({ type: 'image', data_url: PICTURE, alt: `Ảnh ${i}` }));
  for (const more of [{}, { worked_solution_steps: ['Kết luận'] }, { blocks: images(20) }, { blocks: images(9), quiz_options: many(4, i => ({ text: `${i}`, is_correct: !i })) }]) {
    const [slide] = converted([{ slide_id: 's1', type: 'CONCEPT_SLIDE', title: 'Bảng công thức', bullet_points: ['Ghi nhớ'], math_formulas: many(30, i => `x^{${i}}`), table_data: [['x'], ['1']], ...more }]);
    assert.equal(slide.elements.filter(element => element.type === 'formula').length, 30);
    assert.ok(slide.elements.every(({ x, y, w, h }) => x >= 0 && y >= 0 && w >= 20 && h >= 20 && x + w <= 1600 && y + h <= 840));
    assert.ok(boxesOf(slide).flat().every(Number.isInteger), 'máy chủ chỉ nhận số nguyên khi xuất PPTX');
  }
});

test('chuyển dự án bản 2: chữ không vừa ô thì ô được nới, không thu nhỏ hay tràn xuống phần bên dưới khi slide còn chỗ', () => {
  const [, slide] = converted([
    { slide_id: 's1', type: 'TITLE_SLIDE', title: 'Mở đầu' },
    { slide_id: 's2', type: 'CONCEPT_SLIDE', title: 'Bảy bước', worked_solution_steps: Array.from({ length: 7 }, (_, i) => `Bước ${i + 1}: xét dấu`), main_definition_latex: "y'" },
    { slide_id: 's3', type: 'SUMMARY_SLIDE', title: 'Hết' },
  ]);
  const steps = slide.elements.find(element => element.type === 'steps');
  assert.deepEqual(measureElementTextFit(steps), { fontSize: 34, overflow: false });
  assert.ok(runsOver(steps, 34) <= 0, `bảy vòng tròn đánh số tràn ${runsOver(steps, 34)} px`);
});

test('chuyển dự án bản 2: còn đủ chỗ ở cỡ chữ nhỏ nhất thì danh sách không tràn xuống phần bên dưới', () => {
  const entries = (count, length) => Array.from({ length: count }, () => 'x'.repeat(length));
  for (const figure of [{}, { chart_spec: { kind: 'function_plot', expression: 'x^3' } }]) {
    for (const length of [10, 40, 80]) {
      for (let count = 1; count <= 12; count += 1) {
        for (const lists of [{ bullet_points: entries(count, length) }, { worked_solution_steps: entries(count, length) }]) {
          const slide = converted([{ slide_id: 's1', type: 'CONCEPT_SLIDE', title: 'Khảo sát', subtitle: 'Toán 12', main_definition_latex: "y' = 3x^2 - 3", ...lists, ...figure }])[0];
          const list = slide.elements.find(element => element.items);
          const { fontSize, overflow } = measureElementTextFit(list);
          const needed = runsOver({ ...list, h: 0 }, 24) + 60 + 60 + 2 * 20; // at the smallest font, with a subtitle and a formula of 60 px
          if (needed <= 640 - 20) assert.ok(!overflow && runsOver(list, fontSize) < 20, `${count} × ${length} chữ ${list.type}${figure.chart_spec ? ' cạnh hình' : ''}: ô cao ${list.h}, cỡ ${fontSize}, tràn ${runsOver(list, fontSize)} px`);
        }
      }
    }
  }
});

test('chuyển dự án bản 2: thiếu chỗ thì các ý và lời giải cùng nhỏ lại, không dồn hết cho một phần', () => {
  const entries = Array.from({ length: 3 }, () => 'Xét dấu đạo hàm trên từng khoảng xác định');
  const [slide] = converted([{ slide_id: 's1', type: 'CONCEPT_SLIDE', title: 'Ví dụ', bullet_points: entries, worked_solution_steps: entries, chart_spec: { kind: 'function_plot', expression: 'x^3' } }]);
  const [points, steps] = slide.elements.filter(element => element.items).map(element => measureElementTextFit(element).fontSize);
  assert.ok(points < 36 && steps < 34 && Math.abs(points - steps) <= 4, `các ý cỡ ${points}, lời giải cỡ ${steps}`);
});

test('chuyển dự án bản 2: câu trắc nghiệm đủ chỗ cho cả lời giải thích lúc hiện đáp án; thiếu chỗ thì chữ quanh nó nhỏ lại trước', () => {
  const quiz = (bullet_points, more) => converted([{
    slide_id: 's1', type: 'EXERCISE_SLIDE', title: 'Câu hỏi', subtitle: 'Mức độ vận dụng', bullet_points,
    question: 'Một chất điểm chuyển động theo một quy luật cho trước. Sau bao nhiêu giây thì vận tốc lớn nhất?',
    quiz_options: ['A', 'B', 'C', 'D'].map((label, i) => ({ label, text: `${i + 1} giây`, is_correct: i === 1, distractor_rationale: 'Sai dấu khi đạo hàm' })), ...more,
  }])[0].elements;
  const closed = 2 * 52 + 24 + 2 * 88 + 18, open = closed + 2 * 32; // two lines of question, two rows of options; the explanations add a line to each row
  const fits = quiz(['Làm cá nhân trong 3 phút']);
  assert.deepEqual(fits.slice(1).map(element => measureElementTextFit(element).fontSize), [38, 36, null]);
  assert.ok(fits.at(-1).h >= open, `ô câu hỏi cao ${fits.at(-1).h}, cần ${open} khi hiện đáp án`);
  const crowded = quiz(Array.from({ length: 4 }, () => 'Đọc kĩ đề bài rồi tóm tắt dữ kiện vào vở trước khi tính'));
  assert.ok(crowded.at(-1).h >= closed, `slide kín chữ: ô câu hỏi cao ${crowded.at(-1).h}, cần ${closed}`);
  assert.ok(measureElementTextFit(crowded[2]).fontSize < 36 && !measureElementTextFit(crowded[2]).overflow);
  const withGraph = quiz(['Quan sát đồ thị bên'], { chart_spec: { kind: 'function_plot', expression: 'x^3' } });
  const [question, graph] = ['quiz', 'graph'].map(type => withGraph.find(element => element.type === type));
  assert.ok(question.h >= closed && graph.h >= 300 && graph.y + graph.h < question.y, `đồ thị cao ${graph.h} ở trên, câu hỏi cao ${question.h} ở dưới`);
});

test('chuyển dự án bản 2: đề và lời giải nằm hai cột như giao diện cũ; có hình thì cả hai nằm bên trái hình', () => {
  const example = { slide_id: 's2', type: 'CONCEPT_SLIDE', title: 'Ví dụ', bullet_points: ['Khảo sát hàm số', 'Vẽ đồ thị'], worked_solution_steps: ['Tập xác định', 'Đạo hàm'] };
  const between = slide => converted([{ slide_id: 's1', type: 'TITLE_SLIDE', title: 'Mở đầu' }, slide, { slide_id: 's3', type: 'SUMMARY_SLIDE', title: 'Hết' }])[1];
  assert.deepEqual(boxesOf(between(example)), [[100, 80, 1400, 100], [100, 200, 680, 140], [820, 200, 680, 140]]);
  assert.deepEqual(boxesOf(between({ ...example, chart_spec: { kind: 'function_plot', expression: 'x^3' } })), [[100, 80, 560, 100], [100, 200, 560, 140], [100, 360, 560, 140], [700, 140, 820, 680]]);
});

test('chuyển dự án bản 2: câu hỏi và mọi phương án đều còn trên slide, dù bản cũ có mấy phương án', () => {
  const question = 'Tìm điểm cực đại của hàm số $y = x^3 - 3x^2$.';
  const options = count => Array.from({ length: count }, (_, i) => ({ label: 'ABCDEF'[i], text: `đáp số thứ ${i + 1}`, is_correct: i === 1, distractor_rationale: i === 1 ? null : `nhầm ở bước ${i + 1}` }));
  for (const more of [{}, { worked_solution_steps: ['Tính đạo hàm', 'Xét dấu đạo hàm'] }, { chart_spec: { kind: 'function_plot', expression: 'x^3' } }, { layout: 'QUIZ_OPTION' }]) {
    for (let count = 0; count <= 6; count += 1) {
      const { lesson, noticeMessage } = convert([{ slide_id: 's1', type: 'EXERCISE_SLIDE', title: 'Luyện tập', question, quiz_options: options(count), ...more }, { slide_id: 's2', type: 'SUMMARY_SLIDE', title: 'Hết' }]);
      const [slide] = lesson.deck.slides, [item] = lesson.outline.items;
      const where = `${count} phương án, ${Object.keys(more)}`;
      const shown = JSON.stringify(slide.elements);
      assert.ok(shown.includes(question), `${where}: còn câu hỏi`);
      assert.ok(item.points.includes(question), `${where}: Dàn ý có câu hỏi để AI sinh lại slide`);
      options(count).forEach(({ text }) => assert.ok(shown.includes(text), `${where}: còn «${text}»`));
      assert.ok(slide.elements.every(({ items, parts }) => !items || parts === items.length), `${where}: danh sách nào cũng hiện đủ ý (mỗi bước một ý)`);
      const quiz = slide.elements.find(element => element.type === 'quiz');
      assert.equal(Boolean(quiz), count >= 2 && count <= 4, where);
      assert.equal(item.kind, quiz ? 'Câu hỏi trắc nghiệm' : more.worked_solution_steps && !more.layout && !count ? 'Ví dụ' : 'Bài luyện tập', where);
      if (quiz) {
        assert.deepEqual(quiz.options.map(option => option.label), ['A', 'B', 'C', 'D'].slice(0, count), where);
        assert.deepEqual(quiz.options.map(option => option.correct), options(count).map(option => option.is_correct), where);
      } else if (count) {
        assert.match(slide.notes, count > 1 ? /Đáp án ghi trong bản cũ: B\./ : /chưa đánh dấu đáp án đúng/, where);
        assert.match(slide.notes, /A: nhầm ở bước 1/, where);
        assert.match(noticeMessage, /trắc nghiệm.*Luyện tập/, `${where}: nói rõ slide nào`);
      } else assert.doesNotMatch(noticeMessage, /trắc nghiệm/, where);
    }
  }
});

test('chuyển dự án bản 2: không tự chọn đáp án thay giáo viên khi bản cũ không đánh dấu đúng một đáp án', () => {
  const quiz = (marked, why) => {
    const { lesson, noticeMessage } = convert([{
      slide_id: 's1', type: 'EXERCISE_SLIDE', title: 'Kiểm tra nhanh', question: 'Chọn khẳng định đúng.',
      quiz_options: ['A', 'B', 'C', 'D'].map((label, i) => ({ label, text: `khẳng định ${i + 1}`, is_correct: marked.includes(i), distractor_rationale: why })),
    }]);
    return { options: lesson.deck.slides[0].elements.find(element => element.type === 'quiz').options, noticeMessage };
  };
  for (const marked of [[], [2], [0, 3]]) {
    const { options, noticeMessage } = quiz(marked, null);
    assert.deepEqual(options.flatMap((option, i) => (option.correct ? [i] : [])), marked);
    assert.equal(/đáp án.*Kiểm tra nhanh/.test(noticeMessage), marked.length !== 1, `${marked.length} đáp án được đánh dấu: ${noticeMessage}`);
    assert.deepEqual(options.map(option => option.why), marked.length === 1
      ? ['Phương án sai.', 'Phương án sai.', 'Đáp án đúng.', 'Phương án sai.']
      : Array(4).fill('Bản cũ không ghi lời giải thích.'));
  }
  assert.deepEqual(quiz([1], 'Nhầm dấu').options.map(option => option.why), Array(4).fill('Nhầm dấu'));
});

test('chuyển dự án bản 2: nhập lại tệp cũ để thay bài đã chuyển thì vẫn được báo những slide cần kiểm tra', async () => {
  installFakeIndexedDB();
  const desk = workbench();
  const file = JSON.stringify({ schema_version: 2, project_id: 'nhap-lai', title: 'Bài cũ', deck: { slides: [{ slide_id: 's1', type: 'EXERCISE_SLIDE', title: 'Câu chưa có đáp án', question: 'Chọn khẳng định đúng.', quiz_options: ['một', 'hai', 'ba', 'bốn'].map(text => ({ text })) }] } });
  await desk.actions.importFile(file);
  assert.match(desk.session.notice.message, /Câu chưa có đáp án/);
  await saveLesson({ ...desk.session.lesson, title: 'Bài chuyển từ trước' });
  await desk.actions.importFile(file);
  assert.equal(desk.session.notice.kind, 'conflict');
  await desk.actions.replaceStored();
  assert.equal((await loadLesson('nhap-lai-v3')).title, 'Bài cũ');
  assert.match(desk.session.notice?.message ?? '', /Câu chưa có đáp án/);
});

test('chuyển dự án bản 2: đề bài nằm trong ý duy nhất thì là câu hỏi trắc nghiệm, không lặp lại tiêu đề; đề ghi ở hai chỗ thì chỉ hiện một lần', () => {
  const quiz = (bullet_points, question) => converted([{ slide_id: 's1', type: 'EXERCISE_SLIDE', title: 'Luyện tập', bullet_points, question, quiz_options: ['A', 'B', 'C', 'D'].map((label, i) => ({ label, text: `${i}`, is_correct: !i })) }])[0].elements.slice(1);
  assert.deepEqual(quiz(['Giá trị cực đại của hàm số là?']).map(({ type, question }) => [type, question]), [['quiz', 'Giá trị cực đại của hàm số là?']]);
  assert.deepEqual(quiz(['Cho hàm số $y = x^3$.', 'Giá trị cực đại là?']).map(({ type, items, question }) => [type, items ?? question]), [['text', ['Cho hàm số $y = x^3$.', 'Giá trị cực đại là?']], ['quiz', 'Luyện tập']]);
  assert.deepEqual(quiz(['Cho hàm số $y = x^3$.', 'Giá trị cực đại là?'], 'Giá trị cực đại là?').map(({ type, items, question }) => [type, items ?? question]), [['text', ['Cho hàm số $y = x^3$.']], ['quiz', 'Giá trị cực đại là?']]);
  const exercise = question => converted([{ slide_id: 's1', type: 'EXERCISE_SLIDE', title: 'Tìm cực trị', bullet_points: ['Làm vào vở'], question }])[0].elements.map(({ text, items }) => text ?? items);
  for (const question of ['Tìm cực trị', 'Làm vào vở']) assert.deepEqual(exercise(question), ['Tìm cực trị', ['Làm vào vở']]);
});

test('chuyển dự án bản 2: mọi công thức, khối chữ, bảng, ảnh và nguồn đều được giữ; công thức trùng chỉ vào một lần', () => {
  const { lesson, noticeMessage } = convert([{
    slide_id: 's1', type: 'CONCEPT_SLIDE', title: 'Tích phân', bullet_points: ['Định nghĩa'], teacher_note: 'Nhắc lại nguyên hàm',
    worked_solution_steps: ['Bước một', { text: 'Bước hai' }, { explanation: 'Bước ba' }],
    main_definition_latex: '\\int_a^b f(x)\\,dx', math_formulas: ['$\\int_a^b f(x)\\,dx$', 'F(b) - F(a)'],
    blocks: [
      { type: 'text', text: 'Điều kiện: $f$ liên tục trên $[a; b]$' }, { type: 'formula', latex: 'F(b)-F(a)' }, { type: 'formula', latex: "F'(x) = f(x)" },
      { type: 'table', data: { rows: [['x', 1], ['y', 2.5]] } }, { type: 'image', data_url: PICTURE, alt: 'Miền phẳng' }, { type: 'image', data_url: 'https://example.org/a.png', alt: 'Ảnh mạng' },
    ],
    table_data: [['Hàm', 'Nguyên hàm'], ['$x$', '$x^2/2$']],
    source_refs: [{ title: 'SGK Toán 12 tập hai', id: 'T12-C4' }, { topic: 'Diện tích hình phẳng' }],
  }]);
  const [{ elements, notes }] = lesson.deck.slides, of = type => elements.filter(element => element.type === type);
  assert.deepEqual(of('formula').map(element => element.latex), ['\\int_a^b f(x)\\,dx', 'F(b) - F(a)', "F'(x) = f(x)"]);
  assert.deepEqual(of('steps')[0].items, ['Bước một', 'Bước hai', 'Bước ba']);
  assert.deepEqual(of('paragraph').map(element => element.text), ['Điều kiện: $f$ liên tục trên $[a; b]$']);
  assert.deepEqual(of('table').map(({ headers, rows }) => ({ headers, rows })), [{ headers: ['x', '1'], rows: [['y', '2.5']] }, { headers: ['Hàm', 'Nguyên hàm'], rows: [['$x$', '$x^2/2$']] }]);
  assert.deepEqual(of('image').map(({ src, alt }) => [src, alt]), [[PICTURE, 'Miền phẳng']]);
  assert.match(notes, /^Nhắc lại nguyên hàm\n/);
  assert.match(notes, /Nguồn ghi trong bản cũ: SGK Toán 12 tập hai \(T12-C4\); Diện tích hình phẳng/);
  assert.match(noticeMessage, /ảnh.*Tích phân/i, 'nói rõ slide có ảnh không đọc được');
  assert.ok(lesson.outline.items[0].points.includes('Điều kiện: $f$ liên tục trên $[a; b]$'));
  assert.equal(new Set(elements.map(element => element.element_id)).size, elements.length);
  assert.deepEqual(converted([{ slide_id: 's1', type: 'CONCEPT_SLIDE', title: 'Bảng trống', table_data: [[], []] }])[0].elements.map(element => element.type), ['title']);
  assert.equal(converted([{ slide_id: 's1', type: 'CONCEPT_SLIDE', title: 'Nguồn trống', source_refs: [{}, null] }])[0].notes, '');
});

test('chuyển dự án bản 2: ảnh trong khối sang Bài học tự học mang đúng nguồn, là bản 2 khi chuyển thẳng và Bài giảng bản 3 khi chuyển từ bài đã lưu', async () => {
  const { lesson } = convert([
    { slide_id: 's1', type: 'SUMMARY_SLIDE', activity_type: 'tong_ket', title: 'Hết' },
    { slide_id: 's2', type: 'TITLE_SLIDE', title: 'Mở đầu', blocks: [{ type: 'text', text: 'Xem hình' }, { type: 'image', data_url: PICTURE, alt: 'Miền phẳng' }] },
  ]);
  const originOf = async options => (await convertLessonToSelfStudy(lesson, options)).record.versions[0].scenes.flatMap(scene => scene.blocks).find(block => block.kind === 'user_image').legacy_origin;
  assert.deepEqual(await originOf({ v2ProjectId: 'cu' }), { schema_version: 2, project_id: 'cu', slide_id: 's2', element_id: null, source_path: '/deck/slides/1/blocks/1/data_url' });
  const at = lesson.deck.slides.findIndex(slide => slide.slide_id === 's2'), image = lesson.deck.slides[at].elements.findIndex(element => element.type === 'image');
  assert.deepEqual(await originOf(), { schema_version: 3, project_id: lesson.project_id, slide_id: 's2', element_id: 's2-image', source_path: `/deck/slides/${at}/elements/${image}` });
});

test('chuyển dự án bản 2: slide không có ô đè nhau và đủ chỗ cho chữ thì giữ đúng chỗ của Bố cục mẫu', () => {
  const [opening, subtitled, concept] = [
    converted([{ slide_id: 's1', type: 'TITLE_SLIDE', title: 'Mở đầu' }])[0],
    converted([{ slide_id: 's1', type: 'TITLE_SLIDE', title: 'Mở đầu', subtitle: 'Toán 12, Chương I' }])[0],
    converted([{ slide_id: 's1', type: 'TITLE_SLIDE', title: 'Mở đầu' }, { slide_id: 's2', type: 'CONCEPT_SLIDE', title: 'Sơ đồ', bullet_points: ['Tập xác định'], main_definition_latex: "y'" }, { slide_id: 's3', type: 'SUMMARY_SLIDE', title: 'Hết' }])[1],
  ];
  assert.deepEqual(boxesOf(opening), [[120, 280, 1360, 220]]);
  assert.deepEqual(boxesOf(subtitled), [[120, 280, 1360, 220], [120, 540, 1200, 120]]);
  assert.deepEqual(boxesOf(concept), [[100, 80, 1400, 100], [100, 240, 1400, 320], [100, 660, 1400, 140]]);
});

test('tên tệp xuất không mang dấu tiếng Việt hay ký hiệu công thức', () => {
  assert.equal(exportFileName('Slide', { title: 'Khảo sát hàm số bậc ba $y = x^3 - 3x$' }, 'pptx'), 'Slide_Khao_sat_ham_so_bac_ba_y_x_3_3x.pptx');
  assert.equal(exportFileName('Giao_An_5512', { title: 'Đường tiệm cận: a/b?' }, 'docx'), 'Giao_An_5512_Duong_tiem_can_a_b.docx');
  assert.equal(exportFileName('Tron_Bo', { title: '???' }, 'zip'), 'Tron_Bo_Bai_Giang.zip');
  assert.ok(exportFileName('Slide', { title: 'Nguyên hàm '.repeat(20) }, 'pptx').length <= 'Slide_.pptx'.length + 60);
});
