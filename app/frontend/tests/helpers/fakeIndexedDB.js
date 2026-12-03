// In-memory IndexedDB covering what projectStore.js uses: open with upgrade, one object store with a
// keyPath, get/put/getAll, transactions that commit once idle, abort(), and a commit that fails the way
// a browser fails when storage is full. It stands in for the browser database, the system boundary.
export function installFakeIndexedDB() {
  const databases = new Map();
  let commitFailure = null;
  const later = callback => setImmediate(callback);
  const transaction = (store, mode) => {
    const staged = new Map(store.rows);
    let pending = 0, done = false;
    const finish = () => {
      if (done || pending) return;
      done = true;
      if (mode === 'readwrite' && commitFailure) {
        tx.error = commitFailure;
        commitFailure = null;
        tx.onabort?.();
        return;
      }
      if (mode === 'readwrite') store.rows = staged;
      tx.oncomplete?.();
    };
    const request = run => {
      const pendingRequest = {};
      pending++;
      later(() => {
        if (done) return;
        pendingRequest.result = run();
        pending--;
        pendingRequest.onsuccess?.();
        later(finish);
      });
      return pendingRequest;
    };
    const tx = {
      error: null,
      abort() { if (!done) { done = true; later(() => tx.onabort?.()); } },
      objectStore: () => ({
        get: key => request(() => structuredClone(staged.get(key))),
        getAll: () => request(() => [...staged.values()].map(row => structuredClone(row))),
        put: value => {
          const row = structuredClone(value);
          return request(() => { staged.set(row[store.keyPath], row); return row[store.keyPath]; });
        }
      })
    };
    return tx;
  };
  globalThis.indexedDB = {
    open(name) {
      const opening = {};
      later(() => {
        const created = !databases.has(name);
        if (created) databases.set(name, new Map());
        const stores = databases.get(name);
        opening.result = {
          createObjectStore: (storeName, { keyPath }) => stores.set(storeName, { keyPath, rows: new Map() }),
          transaction: (storeName, mode = 'readonly') => transaction(stores.get(storeName), mode),
          close() {}
        };
        if (created) opening.onupgradeneeded?.();
        opening.onsuccess?.();
      });
      return opening;
    }
  };
  return { failNextCommit(error) { commitFailure = error; } };
}
