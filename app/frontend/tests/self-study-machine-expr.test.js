import assert from 'node:assert/strict';
import { test } from 'node:test';
import { machineExprToMath, machineExprToTex, mathifyGateText } from '../src/shared/math/machineExpr.js';

test('biểu thức máy thường gặp ra LaTeX đúng', () => {
  assert.equal(machineExprToTex('x^4'), 'x^{4}');
  assert.equal(machineExprToTex('4*x^3'), '4 x^{3}');
  assert.equal(machineExprToTex('5*x**4'), '5 x^{4}');
  assert.equal(machineExprToTex('3*x^2 - 3'), '3 x^{2} - 3');
  assert.equal(machineExprToTex('2*x'), '2 x');
  assert.equal(machineExprToTex('x^(n - 1)'), 'x^{n - 1}');
  assert.equal(machineExprToTex('-2*x^(-3)'), '-2 x^{-3}');
  assert.equal(machineExprToTex('(x + 1)^2'), '\\left(x + 1\\right)^{2}');
  assert.equal(machineExprToTex('sqrt(x)/(x + 1)'), '\\frac{\\sqrt{x}}{x + 1}');
  assert.equal(machineExprToTex('2*sin(x)*cos(x)'), '2 \\sin\\left(x\\right) \\cdot \\cos\\left(x\\right)');
  assert.equal(machineExprToTex('x - (x - 1)'), 'x - \\left(x - 1\\right)');
  assert.equal(machineExprToTex('2*3'), '2 \\cdot 3');
  assert.equal(machineExprToTex('-1, 1'), '-1, 1');
});

test('không đọc chắc được thì trả null, không đoán', () => {
  for (const text of ['', '   ', 'x +', '(x + 1', 'x = 1', 'tăng trên ℝ', '4x^3 là đúng', '2 x']) assert.equal(machineExprToTex(text), null, text);
  assert.equal(machineExprToMath('tăng trên ℝ'), 'tăng trên ℝ');
  assert.equal(machineExprToMath('4*x^3'), '$4 x^{3}$');
});

test('lý do của Cổng toán: chỉ biểu thức sau «Đạo hàm đúng là» được đổi, phần chữ giữ nguyên', () => {
  assert.equal(mathifyGateText('Đáp án: Cổng toán chứng minh là sai: Đạo hàm đúng là 5*x**4'), 'Đáp án: Cổng toán chứng minh là sai: Đạo hàm đúng là $5 x^{4}$');
  assert.equal(mathifyGateText('Đạo hàm đúng là 2*x.'), 'Đạo hàm đúng là $2 x$.');
  assert.equal(mathifyGateText('Ngoài phạm vi: chỉ kiểm đạo hàm của đa thức'), 'Ngoài phạm vi: chỉ kiểm đạo hàm của đa thức');
  assert.equal(mathifyGateText('Đạo hàm đúng là điều gì đó lạ'), 'Đạo hàm đúng là điều gì đó lạ');
  assert.equal(mathifyGateText(undefined), '');
});
