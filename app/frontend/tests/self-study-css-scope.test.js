import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const declared = path => new Set(
  [...fs.readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?<=[;{]\s*)(--[\w-]+)\s*:/g)].map(match => match[1]),
);

test('selfStudy.css does not redefine a theme variable that shared classes such as .wb-btn read', () => {
  const theme = declared('../src/styles/index.css');
  assert.ok(theme.has('--studio-muted'), 'the theme stylesheet was not parsed');
  const clashes = [...declared('../src/features/self-study/selfStudy.css')].filter(name => theme.has(name));
  assert.deepEqual(clashes, []);
});
