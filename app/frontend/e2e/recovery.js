import { expect } from '@playwright/test';

/** #79: a browser with no recovery right yet is asked first (nothing is created on open). This is the person's explicit confirmation.
 * Idempotent: does nothing once the panel is connected. */
export async function allowRecovery(page) {
  const button = page.getByRole('button', { name: 'Cho phép khôi phục tác vụ' }).first();
  await expect.poll(async () => {
    if (await button.count()) { await button.click(); return 'confirmed'; }
    return (await page.getByText('Đang kết nối…').count()) === 0 ? 'connected' : 'waiting';
  }, { timeout: 15000 }).not.toBe('waiting');
  await expect(page.getByRole('button', { name: 'Cho phép khôi phục tác vụ' })).toHaveCount(0);
}
