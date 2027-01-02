/**
 * "The browser storage is full", the way a real browser says it. A limit reached by this site alone is a QuotaExceededError, but a
 * full DISK comes back from Chrome as an UnknownError or a DataError whose message names the file operation (measured on Chrome 159
 * with the profile on a full disk image, 2027-01-02).
 */
const FULL_TEXT = /quota|NO_SPACE|full disk|failed to write blobs/i;

export const isStorageFull = error => error?.reason === 'quota' || error?.name === 'QuotaExceededError' || FULL_TEXT.test(error?.message ?? '');

/**
 * Settles a read-write transaction exactly once: `done()` after the commit, `failed(error)` after the abort. A failed request always aborts
 * its transaction, and only the abort carries the real cause: on a full disk the request fails first, with an AbortError that says nothing.
 */
export function settle(tx, done, failed) {
  let first = null; // the error of the request that failed, used when the abort brings none
  tx.onerror = event => { first ??= event?.target?.error ?? null; };
  tx.onabort = () => failed(tx.error ?? first);
  tx.oncomplete = done;
}
