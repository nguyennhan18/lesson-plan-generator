// W9 (B3, frontend): a Mục that cites facts of a source can be refused by the server (rejected_items). The person sees which Mục and why,
// compares the old text with the new one and accepts it (or drops the source from that Mục); nothing is accepted for them. The change to
// `source_refs` and the fingerprint are written in ONE transaction, and no Cảnh, learning history or teacher confirmation is changed silently.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installFakeIndexedDB } from './helpers/fakeIndexedDB.js';
import {
  activeVersion, applyFactDecisions, applyGeneratedScenes, confirmOutline, confirmScene, itemFingerprint, itemSceneImpact, newSelfStudyLesson, removeItemSources,
  reopenOutline, reviewState, sceneReplacementImpact, sealFingerprints, setOutlineItems, sourceChangeNotice,
} from '../src/shared/storage/selfStudy.js';
import { loadSelfStudyLesson, saveSelfStudyLesson } from '../src/shared/storage/selfStudyStore.js';
import { confirmedVersions, emptyHistory, loadHistory, moveTo, saveHistory } from '../src/shared/storage/selfStudyHistory.js';
import { factsFromImport, reconcileItemFacts, rejectedItemsOf, rejectionAdvice, scenesTarget } from '../src/shared/api/selfStudyApi.js';

const fakeDb = installFakeIndexedDB();

const SHA = 'a'.repeat(64);
const OTHER_SHA = 'b'.repeat(64);
const fact = (id, text, extra = {}) => ({
  fact_id: id, source_id: 'S', original_sha256: SHA, display_name: 'bai.docx', kind: 'paragraph', text, locator: { kind: 'page', index: 1 }, status: 'clear', ...extra,
});
// The import response of a source as the server describes it now; `units`/`references` are what factsFromImport turns into facts.
const unit = (id, text, extra = {}) => ({ unit_id: id, kind: 'paragraph', text, locator: { kind: 'page', index: 1 }, status: 'clear', reason: null, ...extra });
const figureRef = (id, extra = {}) => ({
  ref_id: id, figure_kind: 'raster', locator: { kind: 'page', index: 2, snapshot_sha256: 'c'.repeat(64) }, crop: { asset_id: 'crop1', x: 0, y: 0, width: 1, height: 1 },
  status: 'resolved', nearby_text: 'Điều kiện x > 0', candidates: [], ...extra,
});
const imported = (units, references = [], source = {}) => ({
  source: { source_id: 'S', content_sha256: SHA, display_name: 'bai.docx', ...source }, units, references, warnings: [],
});

const A1 = fact('u-1', 'Hàm số có hai điểm cực trị');
const A2 = fact('u-2', 'Đồ thị cắt trục hoành tại hai điểm', { locator: { kind: 'page', index: 3 } });
const B1 = fact('u-9', 'Quy tắc đạo hàm của tích', { locator: { kind: 'page', index: 5 } });

function lessonWithFacts() {
  const record = setOutlineItems(newSelfStudyLesson(), [
    { item_id: 'item-a', title: 'Định nghĩa', points: ['một ý'], source_refs: [A1, A2] },
    { item_id: 'item-b', title: 'Quy tắc', points: [], source_refs: [B1] },
    { item_id: 'item-c', title: 'Không nguồn', points: [], source_refs: [] },
  ]);
  return confirmOutline(record);
}
const draftOf = record => reopenOutline(record);
const refsOf = (record, itemId) => activeVersion(record).items.find(item => item.item_id === itemId).source_refs;

const scene = (id, itemId, extra = {}) => ({
  scene_id: id, item_id: itemId, title: `Cảnh ${id}`, stage: 'definition', blocks: [{ kind: 'text', text: `Nội dung ${id}` }],
  source_refs: [A1], input_fingerprint: 'f', status: 'ready', origin: 'ai', problems: [], ...extra,
});

/** A confirmed lesson whose first Cảnh carries a teacher confirmation the server signed for its saved content. */
async function lessonWithConfirmedScene() {
  const base = lessonWithFacts();
  const withScene = await sealFingerprints(applyGeneratedScenes(base, 'item-a', [scene('s1', 'item-a'), scene('s2', 'item-a')]));
  const target = activeVersion(withScene).scenes[0];
  return confirmScene(withScene, 's1', { evidence_id: 'ev-1', token: 'tok', signer_key_id: 'key-1', confirmed_at: 1780000000, content_fingerprint: target.content_fingerprint });
}

// ---- "Gỡ nguồn khỏi Mục" (AC2) ----

test('gỡ nguồn khỏi Mục xóa source_refs của đúng Mục đó và chỉ Mục đó', () => {
  const next = removeItemSources(draftOf(lessonWithFacts()), 'item-a');
  assert.deepEqual(refsOf(next, 'item-a'), []);
  assert.deepEqual(refsOf(next, 'item-b'), [B1], 'Mục khác giữ nguyên nguồn');
  const titles = activeVersion(next).items.map(item => [item.item_id, item.title, item.points]);
  assert.deepEqual(titles, activeVersion(draftOf(lessonWithFacts())).items.map(item => [item.item_id, item.title, item.points]), 'tiêu đề và ý của mọi Mục không đổi');
});

test('gỡ nguồn không tạo bản ghi mới ngoài bản nháp: không sửa được Dàn ý đã xác nhận, Mục không có thật bị từ chối', () => {
  const confirmed = lessonWithFacts();
  assert.throws(() => removeItemSources(confirmed, 'item-a'), /đã xác nhận/);
  assert.deepEqual(refsOf(confirmed, 'item-a'), [A1, A2], 'bản đã xác nhận không đổi');
  assert.throws(() => removeItemSources(draftOf(confirmed), 'khong-co'), /Không tìm thấy Mục/);
});

test('gỡ nguồn không động tới Cảnh, xác nhận chuyên môn hay bản đã xác nhận trước đó', async () => {
  const before = await lessonWithConfirmedScene();
  const draft = draftOf(before);
  const next = removeItemSources(draft, 'item-a');
  assert.deepEqual(activeVersion(next).scenes, activeVersion(draft).scenes, 'Cảnh giữ nguyên từng byte, kể cả nguồn đã dùng khi dựng');
  const sealed = await sealFingerprints(next);
  assert.equal(reviewState(activeVersion(sealed).scenes[0]).state, 'confirmed', 'nội dung Cảnh không đổi nên xác nhận vẫn còn hiệu lực');
  assert.deepEqual(activeVersion(sealed).scenes[0].confirmation_history ?? [], []);
  const older = before.versions.find(version => version.version_id === before.lesson.active_version_id);
  assert.deepEqual(sealed.versions.find(version => version.version_id === older.version_id), older, 'bản đã xác nhận cũ không bị đụng tới');
});

// ---- chấp nhận dữ kiện mới / bỏ dữ kiện (AC1, AC5) ----

test('chấp nhận thay đúng dữ kiện được chọn bằng dữ kiện máy chủ trả về, giữ thứ tự và dữ kiện khác', () => {
  const newer = fact('u-1', 'Hàm số có đúng hai điểm cực trị');
  const next = applyFactDecisions(draftOf(lessonWithFacts()), 'item-a', [{ fact_id: 'u-1', action: 'accept', fact: newer }]);
  assert.deepEqual(refsOf(next, 'item-a'), [newer, A2]);
  assert.deepEqual(refsOf(next, 'item-b'), [B1]);
});

test('bỏ một dữ kiện chỉ bỏ dữ kiện đó; không có quyết định nào thì không đổi gì', () => {
  const draft = draftOf(lessonWithFacts());
  assert.deepEqual(refsOf(applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-1', action: 'drop' }]), 'item-a'), [A2]);
  assert.deepEqual(refsOf(applyFactDecisions(draft, 'item-a', []), 'item-a'), [A1, A2]);
});

test('quyết định sai bị từ chối nguyên vẹn: sai Mục, sai dữ kiện, thiếu dữ kiện mới, dữ kiện chưa đối chiếu, trùng mã, bản đã xác nhận', () => {
  const draft = draftOf(lessonWithFacts());
  const good = fact('u-1', 'Chữ mới');
  assert.throws(() => applyFactDecisions(draft, 'khong-co', [{ fact_id: 'u-1', action: 'accept', fact: good }]), /Không tìm thấy Mục/);
  assert.throws(() => applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-77', action: 'drop' }]), /không có trong Mục/);
  assert.throws(() => applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-1', action: 'accept' }]), /thiếu dữ kiện mới/);
  assert.throws(() => applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-1', action: 'accept', fact: { ...good, status: 'needs_condition_review' } }]), /chưa đối chiếu/);
  assert.throws(() => applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-1', action: 'accept', fact: { ...good, source_id: undefined } }]), /không hợp lệ/);
  assert.throws(() => applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-1', action: 'accept', fact: fact('u-2', 'Trùng mã với dữ kiện còn lại') }]), /trùng/);
  assert.throws(() => applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-1', action: 'tu-dong' }]), /không hợp lệ/);
  assert.throws(() => applyFactDecisions(lessonWithFacts(), 'item-a', [{ fact_id: 'u-1', action: 'drop' }]), /đã xác nhận/);
  assert.deepEqual(refsOf(draft, 'item-a'), [A1, A2], 'bản đầu vào không bị đổi khi một quyết định bị từ chối');
});

test('đổi dữ kiện không đổi Cảnh, lịch sử duyệt hay xác nhận; chỉ dấu vân tay của Mục đổi', async () => {
  const before = await lessonWithConfirmedScene();
  const draft = draftOf(before);
  const next = applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-1', action: 'accept', fact: fact('u-1', 'Chữ mới của nguồn') }]);
  assert.deepEqual(activeVersion(next).scenes, activeVersion(draft).scenes);
  const sealed = await sealFingerprints(next);
  const [first, second] = activeVersion(sealed).scenes;
  assert.equal(reviewState(first).state, 'confirmed');
  assert.equal(first.confirmation.evidence_id, 'ev-1');
  assert.equal(reviewState(second).state, 'none');
  assert.notEqual(activeVersion(sealed).items[0].input_fingerprint, activeVersion(await sealFingerprints(draft)).items[0].input_fingerprint, 'dấu vân tay Mục phủ cả nguồn của nó');
});

// ---- lưu cùng một giao dịch (AC3) ----

test('source_refs và dấu vân tay vào kho trong cùng một giao dịch: đọc lại thì khớp nhau', async () => {
  fakeDb.reset();
  const saved = await saveSelfStudyLesson(lessonWithFacts());
  const updated = applyFactDecisions(draftOf(saved), 'item-a', [{ fact_id: 'u-1', action: 'accept', fact: fact('u-1', 'Chữ mới') }]);
  const written = await saveSelfStudyLesson(updated);
  const stored = activeVersion(await loadSelfStudyLesson(written.lesson.lesson_id));
  const item = stored.items.find(entry => entry.item_id === 'item-a');
  assert.equal(item.source_refs[0].text, 'Chữ mới');
  assert.equal(item.input_fingerprint, await itemFingerprint(item), 'dấu vân tay đã niêm phong khớp đúng nguồn vừa ghi');
});

test('lưu thất bại thì cả source_refs lẫn dấu vân tay giữ bản cũ, không ghi một nửa', async () => {
  fakeDb.reset();
  const saved = await saveSelfStudyLesson(lessonWithFacts());
  const updated = applyFactDecisions(draftOf(saved), 'item-a', [{ fact_id: 'u-1', action: 'drop' }]);
  fakeDb.failNextCommit(Object.assign(new Error('đầy'), { name: 'QuotaExceededError' }));
  await assert.rejects(saveSelfStudyLesson(updated), error => error.reason === 'quota');
  const stored = await loadSelfStudyLesson(saved.lesson.lesson_id);
  assert.equal(stored.versions.length, 1, 'bản nháp mới chưa được ghi');
  const item = activeVersion(stored).items.find(entry => entry.item_id === 'item-a');
  assert.deepEqual(item.source_refs, [A1, A2]);
  assert.equal(item.input_fingerprint, await itemFingerprint(item));
});

test('lưu xung đột (tab khác đã sửa) cũng không ghi nguồn mới; bản trên máy giữ nguyên', async () => {
  fakeDb.reset();
  const saved = await saveSelfStudyLesson(lessonWithFacts());
  const mine = removeItemSources(draftOf(saved), 'item-a');
  const otherTab = await saveSelfStudyLesson(draftOf(saved)); // another tab wrote the next revision first
  await assert.rejects(saveSelfStudyLesson(mine), error => error.reason === 'conflict');
  const stored = await loadSelfStudyLesson(saved.lesson.lesson_id);
  assert.equal(stored.lesson.revision, otherTab.lesson.revision);
  assert.deepEqual(refsOf(stored, 'item-a'), [A1, A2]);
});

test('bản đã xác nhận và lịch sử học của nó còn nguyên sau khi sửa nguồn ở bản nháp mới', async () => {
  fakeDb.reset();
  const confirmed = await saveSelfStudyLesson(lessonWithFacts());
  const confirmedId = confirmed.lesson.active_version_id;
  await saveHistory(moveTo(emptyHistory(confirmed.lesson.lesson_id, confirmedId), 'scene-1', 2));
  const edited = await saveSelfStudyLesson(removeItemSources(draftOf(confirmed), 'item-a'));
  const stored = await loadSelfStudyLesson(edited.lesson.lesson_id);
  assert.deepEqual(confirmedVersions(stored).map(version => version.version_id), [confirmedId]);
  assert.deepEqual(stored.versions.find(version => version.version_id === confirmedId).items.find(item => item.item_id === 'item-a').source_refs, [A1, A2], 'bản cũ còn nguồn cũ');
  assert.deepEqual((await loadHistory(stored.lesson.lesson_id, confirmedId)).position, { scene_id: 'scene-1', step_index: 2 });
});

// ---- thông báo ảnh hưởng tới Cảnh và xác nhận (AC5) ----

test('thay đổi nguồn của Mục báo rõ Cảnh và xác nhận chuyên môn nào đang dựa trên Mục đó', async () => {
  const record = await lessonWithConfirmedScene();
  assert.deepEqual(itemSceneImpact(record, 'item-a'), { scenes: 2, confirmed: [{ scene_id: 's1', title: 'Cảnh s1' }], approvedAnswers: 0 });
  assert.deepEqual(itemSceneImpact(record, 'item-b'), { scenes: 0, confirmed: [], approvedAnswers: 0 });
});

test('lời báo sau khi đổi nguồn nói rõ Cảnh còn nguyên và xác nhận nào chỉ mất khi tạo lại; Mục chưa có Cảnh thì không bịa thêm', async () => {
  const record = await lessonWithConfirmedScene();
  const withScenes = sourceChangeNotice(record, 'item-a', 'Đã cập nhật dữ kiện của');
  assert.match(withScenes, /^Đã cập nhật dữ kiện của Mục 1;/);
  assert.match(withScenes, /Mục này có 2 Cảnh, trong đó 1 Cảnh đã xác nhận chuyên môn/);
  assert.match(withScenes, /vẫn nguyên như cũ/);
  assert.match(withScenes, /xác nhận chuyên môn của Cảnh bị thu hồi/);
  assert.match(withScenes, /giữ nguyên nội dung/);
  const none = sourceChangeNotice(record, 'item-b', 'Đã gỡ nguồn khỏi');
  assert.match(none, /^Đã gỡ nguồn khỏi Mục 2;/);
  assert.doesNotMatch(none, /Mục này có/);
  assert.doesNotMatch(none, /đã lưu/i, 'không chứa "Đã lưu": nhãn trạng thái lưu của màn hình là một vai trò riêng');
});

test('tạo lại Cảnh đã xác nhận (hoặc có câu được duyệt đáp án) báo trước là sẽ thu hồi xác nhận; Cảnh chưa duyệt thì không', () => {
  assert.deepEqual(sceneReplacementImpact(scene('x', 'item-a')), { confirmation: false, approvedAnswers: 0 });
  assert.deepEqual(sceneReplacementImpact({ ...scene('x', 'item-a'), confirmation: { evidence_id: 'e' } }), { confirmation: true, approvedAnswers: 0 });
  const approved = { kind: 'question', question: { question_id: 'q', evidence: [{ kind: 'machine_proof' }, { kind: 'teacher_confirmation' }] } };
  assert.equal(sceneReplacementImpact({ ...scene('x', 'item-a'), blocks: [approved] }).approvedAnswers, 1, 'chỉ duyệt của giáo viên được đếm, không đếm phép kiểm máy');
});

// ---- rejected_items của tác vụ Cảnh (AC4) ----

const rejection = (itemId, code, extra = {}) => ({ item_id: itemId, code, message: `Thông báo ${code}`, fact_id: 'u-1', ...extra });
const scenesTask = (rejected, extra = {}) => ({ targets: [{ kind: 'scenes', lesson_id: 'L', item_ids: ['item-b'], rejected_items: rejected, ...extra }] });

test('rejectedItemsOf đọc rejected_items của đúng tác vụ Cảnh của Bài học này, kèm mã và lý do máy đọc được', () => {
  const rejected = [rejection('item-a', 'fact_changed', { replacement_fact_id: 'u-1b' }), rejection('item-c', 'source_not_found')];
  assert.deepEqual(rejectedItemsOf(scenesTask(rejected), 'L'), rejected);
  assert.deepEqual(rejectedItemsOf(scenesTask(rejected), 'bai-khac'), []);
  assert.deepEqual(rejectedItemsOf({ targets: [{ kind: 'outline', lesson_id: 'L', rejected_items: rejected }] }, 'L'), [], 'chỉ bước Cảnh');
  assert.deepEqual(rejectedItemsOf({ targets: [{ kind: 'scenes', lesson_id: 'L', item_ids: ['x'] }] }, 'L'), []);
  assert.deepEqual(rejectedItemsOf(null, 'L'), []);
});

test('rejectedItemsOf bỏ mục hỏng thay vì đoán: thiếu item_id, mã hay lý do', () => {
  const rejected = [rejection('item-a', 'fact_changed'), { code: 'fact_changed', message: 'x' }, { item_id: 'item-b', message: 'x' }, { item_id: 'item-c', code: 'fact_changed' }, null, 'x'];
  assert.deepEqual(rejectedItemsOf(scenesTask(rejected), 'L').map(entry => entry.item_id), ['item-a']);
});

test('mỗi mã từ chối có lời hướng dẫn riêng bằng tiếng Việt; mã lạ có lời chung, không để trống', () => {
  const codes = ['source_not_found', 'fact_not_found', 'fact_not_reconciled', 'fact_changed', 'fact_invalid', 'source_outdated'];
  const advice = codes.map(rejectionAdvice);
  assert.equal(new Set(advice).size, codes.length, 'mỗi mã một lời khác nhau');
  assert.ok(advice.every(text => typeof text === 'string' && text.length > 20));
  assert.match(rejectionAdvice('fact_changed'), /chữ cũ và chữ mới/i);
  assert.match(rejectionAdvice('ma_la_chua_biet'), /Gỡ nguồn khỏi Mục/);
  // S5.1a: the server could not extract an older source again, so none of its text is used; the way on is the file itself
  assert.match(rejectionAdvice('source_outdated'), /bản trích xuất cũ/);
  assert.match(rejectionAdvice('source_outdated'), /Chọn lại đúng tệp nguồn/);
});

// ---- đối chiếu dữ kiện cũ với dữ kiện mới (AC1) ----

const rowsOf = (item, response, options) => reconcileItemFacts({ item, imported: response, ...options }).map(({ fact_id, state }) => [fact_id, state]);
const itemWith = (...refs) => ({ item_id: 'item-a', title: 'T', points: [], source_refs: refs });

test('nguồn không đổi: mọi dữ kiện là "không đổi", không có gì để chấp nhận', () => {
  const response = imported([unit('u-1', A1.text), unit('u-2', A2.text, { locator: { kind: 'page', index: 3 } })]);
  assert.deepEqual(rowsOf(itemWith(A1, A2), response), [['u-1', 'same'], ['u-2', 'same']]);
});

test('chữ đổi sau trích xuất lại: hiện chữ cũ cạnh chữ mới, dữ kiện mới là bản của máy chủ', () => {
  const response = imported([unit('u-1', 'Hàm số có đúng hai điểm cực trị')]);
  const [row] = reconcileItemFacts({ item: itemWith(A1), imported: response });
  assert.equal(row.state, 'changed');
  assert.equal(row.old.text, A1.text);
  assert.equal(row.next.text, 'Hàm số có đúng hai điểm cực trị');
  assert.deepEqual(row.next, factsFromImport(response).facts[0], 'đúng dữ kiện máy chủ dựng lại, không phải bản client tự ghép');
});

test('khôi phục từ gói: cùng chữ, cùng vị trí nhưng máy chủ dùng mã khác thì là "mã khác", vẫn cần người dùng chấp nhận', () => {
  const oldStyle = imported([unit('0b8f6c1e-0000-4000-8000-000000000001', A1.text)], [], { source_id: 'S-cu' });
  const [row] = reconcileItemFacts({ item: itemWith(A1), imported: oldStyle });
  assert.equal(row.state, 'reid');
  assert.equal(row.next.fact_id, '0b8f6c1e-0000-4000-8000-000000000001');
  assert.equal(row.next.source_id, 'S-cu');
});

test('mã thay thế do máy chủ báo (replacement_fact_id) ghép đúng cặp ngay cả khi vị trí đã đổi', () => {
  const moved = imported([unit('u-1b', 'Chữ khác hẳn', { locator: { kind: 'page', index: 9 } })]);
  assert.deepEqual(rowsOf(itemWith(A1), moved), [['u-1', 'missing']], 'không có mã thay thế thì không đoán ghép');
  const [row] = reconcileItemFacts({ item: itemWith(A1), imported: moved, replacements: { 'u-1': 'u-1b' } });
  assert.deepEqual([row.state, row.next.fact_id], ['changed', 'u-1b']);
});

test('cùng vị trí và cùng loại nhưng mã khác và chữ khác: ghép khi chỉ có một ứng viên, không đoán khi có hai', () => {
  const one = imported([unit('x-1', 'Chữ đã sửa trong nguồn')]);
  assert.deepEqual(rowsOf(itemWith(A1), one), [['u-1', 'changed']]);
  const two = imported([unit('x-1', 'Ứng viên một'), unit('x-2', 'Ứng viên hai')]);
  assert.deepEqual(rowsOf(itemWith(A1), two), [['u-1', 'missing']], 'mơ hồ thì để người dùng quyết, không tự chọn');
});

test('một dữ kiện mới không bao giờ ghép cho hai dữ kiện cũ', () => {
  const dup = fact('u-2', A1.text);
  const response = imported([unit('x-1', A1.text)]);
  const rows = reconcileItemFacts({ item: itemWith(A1, dup), imported: response });
  assert.equal(rows.filter(row => row.next).length, 1);
  assert.deepEqual(rows.map(row => row.state).sort(), ['missing', 'reid']);
});

test('đoạn nay chưa rõ, hoặc hình chưa đối chiếu: không có dữ kiện mới, nêu rõ là chưa đối chiếu', () => {
  const response = imported([unit('u-1', A1.text, { status: 'unclear' })]);
  const [row] = reconcileItemFacts({ item: itemWith(A1), imported: response });
  assert.deepEqual([row.state, row.next], ['missing', null]);
  assert.match(row.reason, /chưa đối chiếu|chưa rõ/i);
  const figure = fact('r-1', 'Điều kiện x > 0', { kind: 'figure', figure_kind: 'raster', status: 'resolved', locator: { kind: 'page', index: 2, snapshot_sha256: 'c'.repeat(64) } });
  const pending = imported([], [figureRef('r-1', { status: 'needs_condition_review' })]);
  const [figureRow] = reconcileItemFacts({ item: itemWith(figure), imported: pending });
  assert.deepEqual([figureRow.state, figureRow.next], ['missing', null], 'hình chưa đối chiếu không bao giờ thành dữ kiện');
  const resolved = imported([], [figureRef('r-1')]);
  assert.deepEqual(rowsOf(itemWith(figure), resolved), [['r-1', 'same']]);
});

test('hình chỉ ghép khi cùng trang, cùng chữ quanh hình và đã đối chiếu; hình đối chiếu ở chỗ khác không bị nhận nhầm', () => {
  const figure = fact('r-old', 'Điều kiện x > 0', { kind: 'figure', figure_kind: 'raster', status: 'resolved', locator: { kind: 'page', index: 2, snapshot_sha256: 'c'.repeat(64) } });
  assert.deepEqual(rowsOf(itemWith(figure), imported([], [figureRef('r-new')])), [['r-old', 'reid']]);
  assert.deepEqual(rowsOf(itemWith(figure), imported([], [figureRef('r-new', { nearby_text: 'Điều kiện khác' })])), [['r-old', 'missing']]);
  assert.deepEqual(rowsOf(itemWith(figure), imported([], [figureRef('r-new', { locator: { kind: 'page', index: 7, snapshot_sha256: 'c'.repeat(64) } })])), [['r-old', 'missing']]);
});

test('dữ kiện của tài liệu khác không bị đụng tới: không có hàng nào cho nó', () => {
  const foreign = fact('z-1', 'Của tài liệu khác', { source_id: 'S2', original_sha256: OTHER_SHA });
  const rows = reconcileItemFacts({ item: itemWith(A1, foreign), imported: imported([unit('u-1', A1.text)]) });
  assert.deepEqual(rows.map(row => row.fact_id), ['u-1']);
});

test('tệp khác (hash khác) với cùng tên vẫn chỉ là đề xuất: hiện cạnh chữ cũ và đánh dấu tệp khác', () => {
  const revised = imported([unit('u-1', A1.text)], [], { source_id: 'S-moi', content_sha256: OTHER_SHA });
  const rows = reconcileItemFacts({ item: itemWith(A1), imported: revised, sourceId: 'S' });
  assert.equal(rows.length, 1, 'người dùng nói rõ nguồn cần cập nhật (sourceId) nên hàng vẫn được tạo dù tệp mới có hash khác');
  assert.equal(rows[0].state, 'changed');
  assert.equal(rows[0].differentFile, true);
});

test('đối chiếu chỉ đọc: không sửa Mục, không tự tạo quyết định', () => {
  const item = itemWith(A1, A2);
  const snapshot = structuredClone(item);
  reconcileItemFacts({ item, imported: imported([unit('u-1', 'Chữ mới')]) });
  assert.deepEqual(item, snapshot);
});

test('đường đầy đủ: đối chiếu, người dùng chấp nhận hàng, ghi vào Mục, và Cảnh tạo lại gửi đúng dữ kiện của máy chủ', () => {
  const response = imported([unit('x-1', 'Chữ đã sửa trong nguồn'), unit('u-2', A2.text, { locator: { kind: 'page', index: 3 } })], [], { source_id: 'S-cu' });
  const draft = draftOf(lessonWithFacts());
  const rows = reconcileItemFacts({ item: activeVersion(draft).items[0], imported: response });
  const decisions = rows.filter(row => row.state !== 'same').map(row => ({ fact_id: row.fact_id, action: 'accept', fact: row.next }));
  const next = applyFactDecisions(draft, 'item-a', decisions);
  assert.deepEqual(refsOf(next, 'item-a').map(ref => [ref.fact_id, ref.source_id]), [['x-1', 'S-cu'], ['u-2', 'S-cu']]);
  const target = scenesTarget({ lessonId: 'L', outlineVersionId: 'V', items: activeVersion(next).items.filter(item => item.item_id === 'item-a') });
  assert.deepEqual(target.source_facts.map(entry => [entry.fact_id, entry.item_id]), [['x-1', 'item-a'], ['u-2', 'item-a']]);
});

test('hai dữ kiện cũ cùng vị trí và cùng loại mà chỉ có một dữ kiện mới ở đó: không ghép cho ai (không phụ thuộc thứ tự)', () => {
  const second = fact('u-3', 'Một đoạn khác cùng trang');
  const response = imported([unit('x-1', 'Chữ mới ở trang đó')]);
  assert.deepEqual(rowsOf(itemWith(A1, second), response), [['u-1', 'missing'], ['u-3', 'missing']]);
  assert.deepEqual(rowsOf(itemWith(second, A1), response), [['u-3', 'missing'], ['u-1', 'missing']]);
});

test('chỉ đổi tên hiển thị của tệp không phải là thay đổi dữ kiện: vẫn "không đổi"', () => {
  const renamed = imported([unit('u-1', A1.text)], [], { display_name: 'ten-moi.docx' });
  assert.deepEqual(rowsOf(itemWith(A1), renamed), [['u-1', 'same']]);
});

test('bảng dữ kiện của nhiều Mục độc lập: đối chiếu Mục này không đọc dữ kiện của Mục khác', () => {
  const draft = draftOf(lessonWithFacts());
  const rows = reconcileItemFacts({ item: activeVersion(draft).items.find(item => item.item_id === 'item-b'), imported: imported([unit('u-9', B1.text, { locator: { kind: 'page', index: 5 } }), unit('u-1', 'Chữ khác')]) });
  assert.deepEqual(rows.map(row => row.fact_id), ['u-9']);
});

// ---- những ca còn lại mà thử đột biến chỉ ra (mỗi test dưới đây giết ít nhất một đột biến) ----

test('hai quyết định cho cùng một dữ kiện bị từ chối; hình đã đối chiếu và đoạn rõ chữ đều được chấp nhận', () => {
  const draft = draftOf(lessonWithFacts());
  const twice = [{ fact_id: 'u-1', action: 'accept', fact: fact('u-1', 'Một') }, { fact_id: 'u-1', action: 'drop' }];
  assert.throws(() => applyFactDecisions(draft, 'item-a', twice), /chỉ có một quyết định/);
  const figure = fact('r-1', 'Điều kiện x > 0', { kind: 'figure', figure_kind: 'raster', status: 'resolved', locator: { kind: 'page', index: 2, snapshot_sha256: 'c'.repeat(64) } });
  const next = applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-1', action: 'accept', fact: figure }]);
  assert.deepEqual(refsOf(next, 'item-a').map(ref => ref.fact_id), ['r-1', 'u-2'], 'hình đã đối chiếu thay đúng chỗ của dữ kiện cũ');
});

test('dữ kiện mới phải đúng dạng máy chủ trả: thiếu chữ hoặc vị trí không phải null/đối tượng thì bị từ chối', () => {
  const draft = draftOf(lessonWithFacts());
  const accept = next => () => applyFactDecisions(draft, 'item-a', [{ fact_id: 'u-1', action: 'accept', fact: next }]);
  const { text, ...noText } = fact('u-1', 'x');
  const { locator, ...noLocator } = fact('u-1', 'x');
  assert.throws(accept(noText), /không hợp lệ/);
  assert.throws(accept({ ...fact('u-1', 'x'), text: 7 }), /không hợp lệ/);
  assert.throws(accept(noLocator), /không hợp lệ/);
  assert.throws(accept({ ...fact('u-1', 'x'), locator: 'trang 1' }), /không hợp lệ/);
  assert.throws(accept({ ...fact('u-1', 'x'), original_sha256: '' }), /không hợp lệ/);
  assert.throws(accept({ ...fact('u-1', 'x'), kind: undefined }), /không hợp lệ/);
  assert.doesNotThrow(accept({ ...fact('u-1', 'x'), locator: null }), 'vị trí null (toàn tài liệu) là hợp lệ');
});

test('dữ kiện được chấp nhận là bản sao: sửa đối tượng của giao diện sau đó không làm đổi bản ghi', () => {
  const mine = fact('u-1', 'Chữ mới');
  const next = applyFactDecisions(draftOf(lessonWithFacts()), 'item-a', [{ fact_id: 'u-1', action: 'accept', fact: mine }]);
  mine.text = 'bị sửa ngoài ý muốn';
  assert.equal(refsOf(next, 'item-a')[0].text, 'Chữ mới');
});

test('lời báo kể cả đáp án giáo viên đã duyệt trong các Cảnh của Mục', async () => {
  const record = structuredClone(await lessonWithConfirmedScene());
  activeVersion(record).scenes[1].blocks = [{ kind: 'question', question: { question_id: 'q', evidence: [{ kind: 'machine_proof' }, { kind: 'teacher_confirmation' }] } }];
  assert.match(sourceChangeNotice(record, 'item-a', 'Đã cập nhật dữ kiện của'), /và 1 đáp án giáo viên đã duyệt/);
});

test('khoá nhận diện không tính vào nội dung: dữ kiện có kèm item_id (bản đã gửi đi) vẫn là "không đổi"', () => {
  const sent = { ...A1, item_id: 'item-a' };
  assert.deepEqual(rowsOf(itemWith(sent), imported([unit('u-1', A1.text)])), [['u-1', 'same']]);
});

test('chỉ dữ kiện hợp lệ (đã rõ hoặc đã đối chiếu) của nguồn mới có hàng đối chiếu', () => {
  const stale = { ...A2, status: 'needs_condition_review' };
  assert.deepEqual(rowsOf(itemWith(A1, stale), imported([unit('u-1', A1.text), unit('u-2', A2.text, { locator: { kind: 'page', index: 3 } })])), [['u-1', 'same']]);
});

test('vị trí gồm cả loại: trang 2 và slide 2 là hai chỗ khác nhau, không ghép theo số', () => {
  const onPage = fact('u-5', 'Trên trang', { locator: { kind: 'page', index: 2 } });
  assert.deepEqual(rowsOf(itemWith(onPage), imported([unit('x-5', 'Trên slide', { locator: { kind: 'slide', index: 2 } })])), [['u-5', 'missing']]);
  assert.deepEqual(rowsOf(itemWith(onPage), imported([unit('x-5', 'Cũng trang 2', { locator: { kind: 'page', index: 2 } })])), [['u-5', 'changed']]);
});

test('"toàn tài liệu" (không có vị trí) không phải một chỗ để ghép: hai đoạn khác chữ không tự là một', () => {
  const whole = fact('u-6', 'Đoạn không rõ vị trí', { locator: null });
  assert.deepEqual(rowsOf(itemWith(whole), imported([unit('x-6', 'Đoạn khác', { locator: null })])), [['u-6', 'missing']]);
  assert.deepEqual(rowsOf(itemWith(whole), imported([unit('x-6', 'Đoạn không rõ vị trí', { locator: null })])), [['u-6', 'reid']], 'giống hệt thì vẫn nhận ra');
});

test('một hình đã đối chiếu ở cùng trang không được ghép cho một đoạn chữ cũ (khác loại)', () => {
  const figureHere = figureRef('r-2', { locator: { kind: 'page', index: 1, snapshot_sha256: 'c'.repeat(64) } });
  assert.deepEqual(rowsOf(itemWith(A1), imported([], [figureHere])), [['u-1', 'missing']]);
});

test('nhiều ứng viên giống hệt nhau về nội dung: nhận một cái (không mất gì), mỗi dữ kiện cũ một cái khác nhau', () => {
  const twin = fact('u-2', A1.text);
  const same = imported([unit('x-1', A1.text), unit('x-2', A1.text)]);
  assert.deepEqual(rowsOf(itemWith(A1), same), [['u-1', 'reid']]);
  const rows = reconcileItemFacts({ item: itemWith(A1, twin), imported: same });
  assert.deepEqual(rows.map(row => row.next.fact_id).sort(), ['x-1', 'x-2']);
});

test('hình chưa đối chiếu lại: lý do nói đúng là hình, không phải đoạn chữ', () => {
  const figure = fact('r-1', 'Điều kiện x > 0', { kind: 'figure', figure_kind: 'raster', status: 'resolved', locator: { kind: 'page', index: 2, snapshot_sha256: 'c'.repeat(64) } });
  const [row] = reconcileItemFacts({ item: itemWith(figure), imported: imported([], [figureRef('r-1', { status: 'needs_condition_review' })]) });
  assert.match(row.reason, /Hình này chưa được đối chiếu lại/);
  const [absent] = reconcileItemFacts({ item: itemWith(figure), imported: imported([], []) });
  assert.match(absent.reason, /Không tìm thấy dữ kiện tương ứng/);
});
