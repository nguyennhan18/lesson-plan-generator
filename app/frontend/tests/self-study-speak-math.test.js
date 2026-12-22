import test from 'node:test';
import assert from 'node:assert/strict';
import { speakMath, speakableText } from '../src/shared/math/speakMath.js';

test('đọc công thức thường gặp trong lời giảng như giáo viên nói', () => {
  assert.equal(speakMath('4x^3'), '4x mũ 3');
  assert.equal(speakMath('x^2'), 'x bình phương');
  assert.equal(speakMath("(x^n)' = n x^{n-1}"), '(x mũ n) phẩy bằng n x mũ n trừ 1');
  assert.equal(speakMath('\\frac{1}{x}'), '1 trên x');
  assert.equal(speakMath('\\sqrt{x}'), 'căn x');
  assert.equal(speakMath('y = x^3 - 3x'), 'y bằng x mũ 3 trừ 3x');
  assert.equal(speakMath('f(x) = -2x'), 'f(x) bằng âm 2x');
});

test('chỉ đổi phần trong $...$, giữ nguyên phần chữ', () => {
  assert.equal(speakableText('Đạo hàm của $x^4$ là gì? Em thử nhé.'), 'Đạo hàm của x mũ 4 là gì? Em thử nhé.');
  assert.equal(speakableText('Không có công thức.'), 'Không có công thức.');
  assert.equal(speakableText(''), '');
});
