import test from 'node:test';
import assert from 'node:assert/strict';
import { notRecorded, pauseText } from '../src/features/self-study/pauseText.js';

const task = (pause_reason, ...codes) => ({ state: 'paused', pause_reason, steps: codes.map(error_code => ({ error_code })) });

test('bản demo không có câu trả lời ghi sẵn: nói đúng lý do, không đổ cho cấu hình và không bảo bấm Retry', () => {
  const stopped = task('configuration_error', null, 'replay_not_recorded');
  assert.equal(notRecorded(stopped), true);
  assert.match(pauseText(stopped), /demo/);
  assert.doesNotMatch(pauseText(stopped), /cấu hình|khóa API|Retry/);
});

test('thiếu khóa hay sai model thật vẫn báo cấu hình và vẫn cho Retry', () => {
  const stopped = task('configuration_error', 'missing_api_key');
  assert.equal(notRecorded(stopped), false);
  assert.match(pauseText(stopped), /cấu hình AI/);
});

test('mỗi lý do tạm dừng đều có câu giải thích riêng', () => {
  const reasons = ['user', 'cap_reached', 'provider_error', 'invalid_output', 'recovery_exhausted', 'configuration_error', 'source_changed'];
  assert.equal(new Set(reasons.map(reason => pauseText(task(reason, 'x')))).size, reasons.length);
  assert.ok(reasons.every(reason => pauseText(task(reason, 'x'))));
});
