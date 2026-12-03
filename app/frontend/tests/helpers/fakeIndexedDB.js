// In-memory IndexedDB covering what projectStore.js uses: open with upgrade, one object store with a
// keyPath, get/put/getAll, transactions that commit once idle, abort(), and a commit that fails the way
// a browser fails when storage is full. It stands in for the browser database, the system boundary.
export function installFakeIndexedDB() {
  const databases = new Map();
  const versions = new Map(); // database name -> version, so an older database is upgraded the way a browser does
  let commitFailure = null;
  const later = callback => setImmediate(callback);
  // Like a browser, read-write transactions on one store run one after another: a later one sees what an earlier one committed.
  const transaction = (store, mode) => {
    let staged = null, started = false;
    const waiting = [];
    let pending = 0, done = false;
    const start = () => { staged = new Map(store.rows); started = true; waiting.splice(0).forEach(callback => callback()); };
    const release = () => {
      if (mode !== 'readwrite') return;
      store.active = null;
      const next = store.queue.shift();
      if (next) { store.active = true; next(); }
    };
    if (mode === 'readwrite' && store.active) store.queue.push(start);
    else { if (mode === 'readwrite') store.active = true; start(); }
    const finish = () => {
      if (done || pending) return;
      done = true;
      if (mode === 'readwrite' && commitFailure) {
        tx.error = commitFailure;
        commitFailure = null;
        release();
        tx.onabort?.();
        return;
      }
      if (mode === 'readwrite') store.rows = staged;
      release();
      tx.oncomplete?.();
    };
    const request = run => {
      const pendingRequest = {};
      pending++;
      const execute = () => {
        if (done) return;
        if (!started) { waiting.push(execute); return; }
        pendingRequest.result = run();
        pending--;
        pendingRequest.onsuccess?.();
        later(finish);
      };
      later(execute);
      return pendingRequest;
    };
    const tx = {
      error: null,
      abort() { if (!done) { done = true; release(); later(() => tx.onabort?.()); } },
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
    open(name, version = 1) {
      const opening = {};
      later(() => {
        const created = !databases.has(name);
        if (created) databases.set(name, new Map());
        const oldVersion = versions.get(name) ?? 0;
        const upgrade = oldVersion < version;
        if (upgrade) versions.set(name, version);
        const stores = databases.get(name);
        opening.result = {
          objectStoreNames: { contains: storeName => stores.has(storeName) },
          createObjectStore: (storeName, { keyPath }) => stores.set(storeName, { keyPath, rows: new Map(), active: null, queue: [] }),
          transaction: (storeName, mode = 'readonly') => transaction(stores.get(storeName), mode),
          close() {}
        };
        if (upgrade) opening.onupgradeneeded?.({ oldVersion });
        opening.onsuccess?.();
      });
      return opening;
    }
  };
  return {
    failNextCommit(error) { commitFailure = error; },
    reset() { databases.clear(); versions.clear(); commitFailure = null; }, // a brand-new browser profile
  };
}
