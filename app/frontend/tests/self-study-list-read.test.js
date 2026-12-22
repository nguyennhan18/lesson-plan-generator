// #97: the list screen's reads can overlap (it reads when it opens, and again after an import or a change). Only the newest
// read may update the screen, so an older read that finishes late cannot put back what a newer one already replaced.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestRead, readFailureMessage } from '../src/features/self-study/listRead.js';

test('chỉ lượt đọc mới nhất được áp dụng; lượt cũ xong muộn thì bị bỏ', () => {
  const reads = latestRead();
  const first = reads.begin();
  assert.equal(first(), true, 'một lượt đọc đơn lẻ được áp dụng');
  const second = reads.begin();
  assert.equal(first(), false, 'lượt cũ bị thay bởi lượt mới hơn');
  assert.equal(second(), true);
});

test('lượt đọc xong sớm nhưng đã bị thay thì cũng không được áp dụng', () => {
  const reads = latestRead();
  const older = reads.begin();
  const newer = reads.begin();
  assert.equal(newer(), true);
  assert.equal(older(), false);
  assert.equal(newer(), true, 'hỏi lại không đổi kết quả');
});

test('lỗi đọc danh sách có lời nhắc riêng, không dùng chỗ của cảnh báo thao tác', () => {
  assert.equal(readFailureMessage(new Error('DB hỏng')), 'Không đọc được các Bài học đã lưu: DB hỏng');
  assert.equal(readFailureMessage(undefined), 'Không đọc được các Bài học đã lưu: Có lỗi không xác định.');
});
