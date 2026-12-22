import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

// W5 (B8): the real browser IndexedDB, two real tabs, and the real `selfStudySources.js` (bundled from src with Vite's own build API,
// no new dependency). Overlapping saves of one source must keep the assets of every one of them; none may be lost without a word.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function bundledStore() {
  const result = await build({
    root, configFile: false, logLevel: 'silent',
    build: { write: false, minify: false, lib: { entry: 'src/shared/storage/selfStudySources.js', formats: ['iife'], name: 'SourceStore' } },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  return output.find(chunk => chunk.type === 'chunk').code;
}

const saveMany = (page, names) => page.evaluate(async labels => {
  const { rememberSource, sha256Bytes } = window.SourceStore;
  const encode = text => new TextEncoder().encode(text);
  const original = encode('PK-original-e2e');
  const source = { source_id: 'e2e-source', content_sha256: await sha256Bytes(original), format: 'pptx', display_name: 'e2e.pptx', original_asset_id: 'orig1', render_snapshot: null };
  const base = { asset_id: 'orig1', media_type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', bytes: original };
  const settled = await Promise.allSettled(labels.map(label => rememberSource({ source, assets: [base, { asset_id: `extra${label}`, media_type: 'image/png', bytes: encode(`PNG-${label}`) }] })));
  return settled.map(entry => (entry.status === 'fulfilled' ? 'ok' : String(entry.reason)));
}, names);

const kept = (page, names) => page.evaluate(async labels => {
  const { loadSourceAsset } = window.SourceStore;
  const found = {};
  for (const label of labels) {
    const asset = await loadSourceAsset('e2e-source', `extra${label}`);
    found[label] = asset ? new TextDecoder().decode(asset.bytes) : null;
  }
  return found;
}, names);

test('hai tab thật cùng lưu học liệu của một nguồn vào IndexedDB thật: không mất học liệu nào', async ({ context }, testInfo) => {
  const code = await bundledStore();
  const tabs = [await context.newPage(), await context.newPage()];
  for (const tab of tabs) {
    await tab.goto('/api/v1/health'); // any page of the app's origin: the database belongs to the origin
    await tab.addScriptTag({ content: code });
  }
  const labels = [Array.from({ length: 6 }, (_, at) => `a${at}`), Array.from({ length: 6 }, (_, at) => `b${at}`)];
  const answers = await Promise.all(tabs.map((tab, at) => saveMany(tab, labels[at])));
  testInfo.annotations.push({ type: 'browser', description: tabs[0].context().browser()?.version() ?? 'unknown' });
  expect(answers.flat(), 'every save is accepted or refused out loud; none of these is a refusal').toEqual(Array(12).fill('ok'));
  const all = labels.flat();
  const found = await kept(tabs[0], all);
  expect(Object.keys(found).filter(label => found[label] === null), 'assets lost').toEqual([]);
  expect(Object.fromEntries(all.map(label => [label, found[label]]))).toEqual(Object.fromEntries(all.map(label => [label, `PNG-${label}`])));
  expect(await kept(tabs[1], all)).toEqual(found); // the other tab reads the very same row
});
