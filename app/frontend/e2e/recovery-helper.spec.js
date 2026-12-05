// #92: allowRecovery must survive the notice replacing "Đang kết nối…" between two reads of the page.
// The race is injected deterministically: the DOM swaps right after the first read of the button, and also on a timer.
import { test, expect } from '@playwright/test';
import { allowRecovery } from './recovery.js';

const CONNECTING = '<p>Đang kết nối…</p>';
const NOTICE = '<div role="status" aria-label="Cho phép khôi phục tác vụ"><button id="allow">Cho phép khôi phục tác vụ</button></div>';

async function racingPage(page, { swapAfterFirstButtonCount }) {
  await page.setContent(`<div id="panel">${CONNECTING}</div><output id="clicks">0</output>`);
  await page.evaluate((notice) => {
    window.__swap = () => {
      document.getElementById('panel').innerHTML = notice;
      document.getElementById('allow').onclick = () => { document.getElementById('clicks').textContent = '1'; document.getElementById('panel').innerHTML = ''; };
    };
  }, NOTICE);
  const swap = () => page.evaluate(() => window.__swap && window.__swap());
  let first = true;
  const wrap = (locator) => new Proxy(locator, {
    get(target, prop) {
      if (prop === 'count') {
        return async () => {
          const value = await target.count();
          if (swapAfterFirstButtonCount && first && value === 0 && String(target).includes('button')) { first = false; await swap(); }
          return value;
        };
      }
      const member = target[prop];
      if (typeof member !== 'function') return member;
      return (...args) => { const out = member.apply(target, args); return out && out.count ? wrap(out) : out; };
    },
  });
  setTimeout(swap, 300); // the notice also arrives on its own, as in the app
  return new Proxy(page, {
    get(target, prop) {
      const member = target[prop];
      if (typeof member !== 'function') return member;
      return (...args) => { const out = member.apply(target, args); return out && out.count ? wrap(out) : out; };
    },
  });
}

test('allowRecovery clicks the notice that arrives between its two reads', async ({ page }) => {
  const racing = await racingPage(page, { swapAfterFirstButtonCount: true });
  await allowRecovery(racing);
  await expect(page.locator('#clicks')).toHaveText('1');
});

test('allowRecovery clicks a notice that arrives late', async ({ page }) => {
  const racing = await racingPage(page, { swapAfterFirstButtonCount: false });
  await allowRecovery(racing);
  await expect(page.locator('#clicks')).toHaveText('1');
});

test('allowRecovery does nothing when the panel is already connected', async ({ page }) => {
  await page.setContent('<div id="panel"></div>');
  await allowRecovery(page);
});
