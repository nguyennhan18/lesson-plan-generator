import { expect } from '@playwright/test';

/** #79: a browser with no recovery right yet is asked first (nothing is created on open). This is the person's explicit confirmation.
 * Idempotent: does nothing once the panel is connected.
 * #92: wait (auto-waiting assertion) until "Đang kết nối…" is gone, then read the notice once. The notice replaces that text in the
 * same render and stays until clicked, so there is no window between two reads for it to slip through. */
export async function allowRecovery(page) {
  const button = page.getByRole('button', { name: 'Cho phép khôi phục tác vụ' }).first();
  await expect(page.getByText('Đang kết nối…')).toHaveCount(0, { timeout: 15000 });
  if (await button.count()) await button.click();
  await expect(page.getByRole('button', { name: 'Cho phép khôi phục tác vụ' })).toHaveCount(0);
}
