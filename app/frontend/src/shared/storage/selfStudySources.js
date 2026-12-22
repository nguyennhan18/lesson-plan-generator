/**
 * Local copies of the source files and pictures a lesson cites (#84), and how they travel in the backup.
 *
 * The server keeps a source's original file, render snapshot, pages and cut regions in a folder that can be lost; the lessons
 * only keep the ids. So the browser keeps its own copy in the `source_assets` store of `lessonai-self-study` (one row per
 * source, bytes included, append-only like the server's assets), the viewer opens that copy first, and the backup file carries
 * it. Nothing here asks the server for anything except `cacheSourceFromServer`, which is handed the function that does.
 *
 * What is checked, and never guessed: every asset's bytes against its own SHA-256, the original file against the source's
 * `content_sha256`, the snapshot against `render_snapshot.sha256`, the links between sources and assets, and what a lesson says it
 * cites against what the pack carries. A source that is not there is reported (`missing`); it is never invented or replaced.
 */
import { isQuota, openDatabase, SelfStudySaveError, SOURCE_ASSETS } from './selfStudyDb.js';
import { SelfStudyDataError } from './selfStudy.js';

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new SelfStudyDataError(`Dữ liệu sao lưu không hợp lệ: ${message}`); };
const SHA256 = /^[0-9a-f]{64}$/;
const ASSET_ID = /^[0-9A-Za-z]{1,64}$/;
const FORMATS = new Set(['docx', 'pptx', 'pdf_text']);
// Pictures and the three source formats only. SVG is a document that can carry script, so it is never accepted.
const MEDIA_TYPES = /^(image\/(png|jpeg|gif|webp|bmp)|application\/pdf|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.presentation))$/;
// Valid base64 is a multiple of four characters, with at most two "=" at the end. Written as a flat character run, not a repeated
// group of four: the group form overflows the regexp stack on a file of a few tens of MiB, which a pack at its ceiling is.
const BASE64_CHARS = /^[A-Za-z0-9+/]*={0,2}$/;
const isBase64 = text => text.length % 4 === 0 && BASE64_CHARS.test(text);

// W11 (R2): the ceilings of a backup file, counted in real bytes (before base64) over every asset a source carries.
export const MAX_SOURCE_BYTES = 24 * 1024 * 1024;
export const MAX_PACK_BYTES = 48 * 1024 * 1024;

export async function sha256Bytes(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function bytesToBase64(bytes) {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/** Bytes a base64 text stands for, read from its length alone (nothing is decoded). */
const base64Size = text => Math.floor(text.length / 4) * 3 + (text.endsWith('==') ? -2 : text.endsWith('=') ? -1 : 0);
const mib = bytes => (bytes / (1024 * 1024)).toFixed(1).replace('.', ',');

const base64ToBytes = text => Uint8Array.from(atob(text), char => char.charCodeAt(0));

// ---- the rows ----

async function readRow(sourceId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SOURCE_ASSETS, 'readonly');
    const request = tx.objectStore(SOURCE_ASSETS).get(sourceId);
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('Không đọc được kho nguồn tài liệu.')); };
  });
}

/**
 * Read the row, let `change(existingRow)` return the row to keep, and write it, all in ONE read-write transaction. A refusal thrown by
 * `change` (a SelfStudyDataError) aborts the transaction and is rethrown as it is. `change` must be synchronous: the transaction
 * commits as soon as no request is pending, so nothing may be awaited between the read and the write.
 */
function updateRow(sourceId, change) {
  return openDatabase().then(db => new Promise((resolve, reject) => {
    let refusal = null;
    const tx = db.transaction(SOURCE_ASSETS, 'readwrite');
    const store = tx.objectStore(SOURCE_ASSETS);
    const read = store.get(sourceId);
    read.onsuccess = () => {
      try { store.put(change(read.result)); } catch (error) { refusal = error; tx.abort(); }
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = tx.onabort = () => { db.close(); reject(refusal || tx.error || new Error('Không ghi được kho nguồn tài liệu.')); };
  }));
}

const storeFailure = (cause, what, after = '') => (isQuota(cause)
  ? new SelfStudySaveError('quota', `Bộ nhớ trình duyệt đã đầy nên chưa lưu được ${what}.${after} Dữ liệu đang có không đổi; giải phóng dung lượng rồi thử lại.`)
  : new SelfStudySaveError('unavailable', `Không ghi được ${what} vào trình duyệt.${after} Dữ liệu đang có không đổi.`));

function checkSource(source) {
  if (!isRecord(source)) fail('nguồn không đúng cấu trúc.');
  for (const key of ['source_id', 'display_name', 'original_asset_id']) if (typeof source[key] !== 'string' || !source[key]) fail(`nguồn thiếu ${key}.`);
  if (!SHA256.test(source.content_sha256 ?? '')) fail(`nguồn "${source.source_id}" thiếu content_sha256 hợp lệ.`);
  if (!FORMATS.has(source.format)) fail(`nguồn "${source.source_id}" có định dạng chưa hỗ trợ.`);
  if (!ASSET_ID.test(source.original_asset_id)) fail('original_asset_id không hợp lệ.');
  const snapshot = source.render_snapshot;
  if (snapshot != null && (!isRecord(snapshot) || !ASSET_ID.test(snapshot.asset_id ?? '') || !SHA256.test(snapshot.sha256 ?? ''))) fail(`snapshot của nguồn "${source.source_id}" không hợp lệ.`);
}

function checkAsset(asset) {
  if (!ASSET_ID.test(asset?.asset_id ?? '')) fail('asset_id không hợp lệ.');
  if (!MEDIA_TYPES.test(asset.media_type ?? '')) fail(`học liệu "${asset.asset_id}" có loại nội dung không được nhận (${JSON.stringify(asset.media_type)}).`);
}

/** The bytes of the original and the snapshot must be the very files the source names; every asset must match its own hash. */
async function checkHashes(source, assets) {
  for (const asset of assets) {
    if ((await sha256Bytes(asset.bytes)) !== asset.sha256) fail(`hash học liệu "${asset.asset_id}" lệch với nội dung.`);
  }
  const original = assets.find(asset => asset.asset_id === source.original_asset_id);
  if (original && original.sha256 !== source.content_sha256) fail(`tệp gốc của nguồn "${source.display_name}" không khớp content_sha256 đã ghi.`);
  const snapshot = source.render_snapshot && assets.find(asset => asset.asset_id === source.render_snapshot.asset_id);
  if (snapshot && snapshot.sha256 !== source.render_snapshot.sha256) fail(`bản dựng (snapshot) của nguồn "${source.display_name}" không khớp sha256 đã ghi.`);
}

/**
 * Keeps the bytes of `assets` for `source`. Merges into what is there (assets only get added); refuses a different file under
 * the same source_id and bytes that are not what the source says. The original must be there once the call is done.
 */
export async function rememberSource({ source, assets }) {
  checkSource(source);
  const fresh = [];
  for (const asset of assets) {
    checkAsset(asset);
    if (!(asset.bytes instanceof Uint8Array)) fail(`học liệu "${asset.asset_id}" không có nội dung.`);
    fresh.push({ asset_id: asset.asset_id, media_type: asset.media_type, sha256: await sha256Bytes(asset.bytes), bytes: asset.bytes });
  }
  await checkHashes(source, fresh);
  try {
    await updateRow(source.source_id, existing => {
      if (existing && existing.source.content_sha256 !== source.content_sha256) throw new SelfStudyDataError('Nguồn này đã có trên máy với nội dung khác nên không ghi đè.');
      const merged = [...(existing?.assets ?? [])];
      for (const asset of fresh) {
        const at = merged.findIndex(entry => entry.asset_id === asset.asset_id);
        if (at < 0) merged.push(asset);
        else if (merged[at].sha256 !== asset.sha256) throw new SelfStudyDataError(`Học liệu "${asset.asset_id}" đã có trên máy với nội dung khác nên không ghi đè.`);
      }
      if (!merged.some(asset => asset.asset_id === source.original_asset_id)) throw new SelfStudyDataError('Thiếu tệp gốc của nguồn nên chưa lưu bản sao.');
      return { source_id: source.source_id, source: existing?.source ?? source, assets: merged };
    });
  } catch (cause) {
    throw cause instanceof SelfStudyDataError ? cause : storeFailure(cause, 'bản sao nguồn tài liệu');
  }
}

/** { bytes, media_type } of a copy kept on this browser, or null. Never asks the server. */
export async function loadSourceAsset(sourceId, assetId) {
  let row;
  try { row = await readRow(sourceId); } catch { return null; }
  const asset = row?.assets.find(entry => entry.asset_id === assetId);
  return asset ? { bytes: asset.bytes, media_type: asset.media_type } : null;
}

/**
 * Copies from the server what the browser lacks: the original, the snapshot and `assetIds`. `fetchAsset(sourceId, assetId)` gives
 * { bytes, media_type } or throws. One that fails is listed in `failed`; the others are kept.
 */
export async function cacheSourceFromServer({ source, assetIds = [] }, fetchAsset) {
  const row = await readRow(source.source_id).catch(() => null);
  const have = new Set((row?.assets ?? []).map(asset => asset.asset_id));
  const wanted = [...new Set([source.original_asset_id, source.render_snapshot?.asset_id, ...assetIds].filter(Boolean))].filter(id => !have.has(id));
  const fetched = [], failed = [];
  for (const assetId of wanted) {
    try {
      const { bytes, media_type: mediaType } = await fetchAsset(source.source_id, assetId);
      fetched.push({ asset_id: assetId, media_type: mediaType, bytes });
    } catch { failed.push(assetId); }
  }
  if (!have.has(source.original_asset_id) && !fetched.some(asset => asset.asset_id === source.original_asset_id)) return { stored: 0, failed: wanted };
  if (fetched.length) await rememberSource({ source, assets: fetched });
  return { stored: fetched.length, failed };
}

// ---- what a lesson cites ----

/** Map source_id → { display_name, hashes, assetIds } over every place a lesson can point at a source. */
export function citedSources(records) {
  const cited = new Map();
  const note = (sourceId, name, hash, assetIds = []) => {
    if (typeof sourceId !== 'string' || !sourceId) return;
    if (!cited.has(sourceId)) cited.set(sourceId, { source_id: sourceId, display_name: '', hashes: new Set(), assetIds: new Set() });
    const entry = cited.get(sourceId);
    if (typeof name === 'string' && name && !entry.display_name) entry.display_name = name;
    if (typeof hash === 'string' && hash) entry.hashes.add(hash);
    for (const id of assetIds) if (typeof id === 'string' && id) entry.assetIds.add(id);
  };
  const refs = list => { for (const ref of Array.isArray(list) ? list : []) if (isRecord(ref)) note(ref.source_id, ref.display_name, ref.original_sha256); };
  for (const record of records) {
    for (const version of record.versions ?? []) {
      for (const item of version.items ?? []) refs(item.source_refs);
      for (const scene of version.scenes ?? []) {
        refs(scene.source_refs);
        for (const block of scene.blocks ?? []) {
          if (block.kind === 'source_figure') note(block.source_id, block.display_name, block.original_sha256, [block.original_asset_id, block.page_asset_id, block.crop?.asset_id]);
          else if (isRecord(block.source)) note(block.source.source_id, '', '');
        }
      }
    }
  }
  return cited;
}

/** null when the copy is whole for this citation, else 'not_stored' (no copy) or 'incomplete' (a cited asset is not kept). */
const gap = (cite, row) => {
  if (!row) return 'not_stored';
  const kept = new Set(row.assets.map(asset => asset.asset_id));
  return [...cite.assetIds].every(id => kept.has(id)) ? null : 'incomplete';
};
const missingEntry = (cite, reason) => ({ source_id: cite.source_id, display_name: cite.display_name || cite.source_id, reason });
const WHY_MISSING = {
  not_stored: 'chưa có bản sao trên máy này',
  incomplete: 'mới có một phần bản sao trên máy này',
  too_large: `vượt trần dung lượng của tệp sao lưu (${MAX_SOURCE_BYTES / 1024 / 1024} MiB mỗi nguồn, ${MAX_PACK_BYTES / 1024 / 1024} MiB cả tệp)`,
};

/** One line per source a backup leaves out (or carries only in part), for the user to read before the file is written. */
export const describeMissingSources = missing => missing.map(entry => `${entry.display_name || entry.source_id}: ${WHY_MISSING[entry.reason] ?? 'không nằm (đủ) trong tệp'}`);

/** One line per source an import left out because it is over the ceilings (FF2): its name and its size, for the person to read before and after. */
export const describeLeftOutSources = leftOut => leftOut.map(entry => `${entry.display_name || entry.source_id} (${mib(entry.bytes)} MiB)`);

const sourceBytes = row => row.assets.reduce((sum, asset) => sum + asset.bytes.length, 0);
const bySourceId = (a, b) => a.source_id.localeCompare(b.source_id);

/** What goes into the backup for these lessons: the cited sources kept on this browser, and a report of the ones that are not whole. */
export async function buildSourcePack(records) {
  const sources = [], assets = [], missing = [];
  let carried = 0; // real bytes already in the pack; sources are taken in source_id order and one that no longer fits is left out whole, a smaller one after it may still go in
  for (const cite of [...citedSources(records).values()].sort(bySourceId)) {
    const row = await readRow(cite.source_id).catch(() => null);
    const reason = gap(cite, row);
    if (row && (sourceBytes(row) > MAX_SOURCE_BYTES || carried + sourceBytes(row) > MAX_PACK_BYTES)) { missing.push(missingEntry(cite, 'too_large')); continue; } // one entry per source: too large says more than incomplete
    if (row) carried += sourceBytes(row);
    if (reason) missing.push(missingEntry(cite, reason));
    if (!row) continue;
    const snapshot = row.source.render_snapshot;
    const keepSnapshot = Boolean(snapshot) && row.assets.some(asset => asset.asset_id === snapshot.asset_id);
    if (snapshot && !keepSnapshot && !reason) missing.push(missingEntry(cite, 'incomplete')); // the pack cannot link a snapshot it does not carry
    const { render_snapshot: dropped, ...withoutSnapshot } = row.source;
    sources.push(!snapshot || keepSnapshot ? row.source : withoutSnapshot);
    for (const asset of row.assets) {
      assets.push({ asset_id: asset.asset_id, source_id: row.source_id, media_type: asset.media_type, sha256: asset.sha256, data_base64: bytesToBase64(asset.bytes) });
    }
  }
  return { sources, assets, missing: missing.sort(bySourceId) };
}

// ---- reading a pack ----

/**
 * A pack the ceilings of W11 (R2) say is too big. Still a SelfStudyDataError (the default import writes nothing), and `leftOut` lists the
 * sources an import that was asked to leave them out (`leaveOutOversizedSources`, FF2) would not take: [{ source_id, display_name, bytes, reason: 'too_large' }].
 */
export class SelfStudyOversizedPackError extends SelfStudyDataError {
  constructor(message, leftOut) {
    super(message);
    this.name = 'SelfStudyOversizedPackError';
    this.leftOut = leftOut;
  }
}

/**
 * The ceilings of W11 (R2), judged from the length of each `data_base64` before any of it is decoded. Returns the sources to leave out (always a
 * list of real, listed sources), or [] when the pack is within the ceilings. A pack over them is refused whole unless `leaveOut` says the person
 * accepted an import without those sources. Which ones are left out is the rule the export uses: a source over 24 MiB goes; the others are taken
 * in `source_id` order and one that no longer fits in 48 MiB goes, a smaller one after it may still stay.
 */
function oversizedSources(data, leaveOut) {
  const names = new Map((data.sources ?? []).filter(isRecord).map(source => [source.source_id, source.display_name || source.source_id]));
  const perSource = new Map();
  let total = 0;
  for (const asset of data.assets ?? []) {
    if (!isRecord(asset) || typeof asset.data_base64 !== 'string') continue; // a malformed entry is refused by the checks that follow
    const bytes = base64Size(asset.data_base64);
    total += bytes;
    perSource.set(asset.source_id, (perSource.get(asset.source_id) ?? 0) + bytes);
  }
  let message = null;
  for (const [sourceId, bytes] of perSource) {
    if (bytes > MAX_SOURCE_BYTES) { message = `nguồn "${names.get(sourceId) ?? sourceId}" nặng ${mib(bytes)} MiB, vượt trần ${MAX_SOURCE_BYTES / 1024 / 1024} MiB cho mỗi nguồn. Chưa ghi gì.`; break; }
  }
  if (!message && total > MAX_PACK_BYTES) message = `các nguồn trong tệp nặng ${mib(total)} MiB, vượt trần ${MAX_PACK_BYTES / 1024 / 1024} MiB cho cả gói. Chưa ghi gì.`;
  if (!message) return [];

  const leftOut = [];
  let carried = 0;
  for (const sourceId of [...names.keys()].filter(id => typeof id === 'string').sort()) {
    const bytes = perSource.get(sourceId) ?? 0;
    if (bytes > MAX_SOURCE_BYTES || carried + bytes > MAX_PACK_BYTES) leftOut.push({ source_id: sourceId, display_name: names.get(sourceId), bytes, reason: 'too_large' });
    else carried += bytes;
  }
  if (!leftOut.length) fail(message); // the excess is in assets no listed source owns: not a size problem to leave out, a broken pack
  if (!leaveOut) throw new SelfStudyOversizedPackError(`Dữ liệu sao lưu không hợp lệ: ${message}`, leftOut);
  return leftOut;
}

/**
 * The `sources` and `assets` of a backup, checked as far as can be done without hashing: shapes, ids, duplicates, links between
 * sources and assets, and the lessons' own claims about the files they cite. Missing lists are an older pack (no sources).
 * Returns { packs: [{ source, assets: [{ asset_id, media_type, sha256, bytes }] }], leftOut }.
 *
 * `leaveOut` (FF2, the person agreed to it) takes a pack over the ceilings without the sources that do not fit, listed in `leftOut`. For those
 * only what is written in the file is checked: the shape of the source and of its asset entries, the links between them, and what the lessons say
 * they cite against the source's own `content_sha256`. Their bytes are neither decoded nor hashed, so nothing here says those files are intact.
 */
export function parseSourcePack(data, records, { leaveOut = false } = {}) {
  for (const name of ['sources', 'assets']) if (data[name] !== undefined && !Array.isArray(data[name])) fail(`${name} phải là danh sách.`);
  const leftOut = oversizedSources(data, leaveOut);
  const skipped = new Set(leftOut.map(entry => entry.source_id));
  const packs = new Map();
  for (const source of data.sources ?? []) {
    checkSource(source);
    if (packs.has(source.source_id)) fail(`nguồn "${source.source_id}" bị trùng.`);
    packs.set(source.source_id, { source, assets: [] });
  }
  for (const asset of data.assets ?? []) {
    if (!isRecord(asset)) fail('học liệu không đúng cấu trúc.');
    checkAsset(asset);
    const pack = packs.get(asset.source_id);
    if (!pack) fail(`liên kết hỏng: học liệu "${asset.asset_id}" thuộc nguồn không có trong tệp.`);
    if (pack.assets.some(entry => entry.asset_id === asset.asset_id)) fail(`học liệu "${asset.asset_id}" của nguồn "${asset.source_id}" bị trùng.`);
    if (!SHA256.test(asset.sha256 ?? '')) fail(`học liệu "${asset.asset_id}" thiếu hash hợp lệ.`);
    if (typeof asset.data_base64 !== 'string') fail(`học liệu "${asset.asset_id}" không phải base64 hợp lệ.`);
    if (skipped.has(asset.source_id)) { pack.assets.push({ asset_id: asset.asset_id }); continue; } // listed, never read
    if (!isBase64(asset.data_base64)) fail(`học liệu "${asset.asset_id}" không phải base64 hợp lệ.`);
    pack.assets.push({ asset_id: asset.asset_id, media_type: asset.media_type, sha256: asset.sha256, bytes: base64ToBytes(asset.data_base64) });
  }
  for (const { source, assets } of packs.values()) {
    const ids = new Set(assets.map(asset => asset.asset_id));
    if (!ids.has(source.original_asset_id)) fail(`liên kết hỏng: nguồn "${source.display_name}" không có tệp gốc trong tệp sao lưu.`);
    if (source.render_snapshot && !ids.has(source.render_snapshot.asset_id)) fail(`liên kết hỏng: nguồn "${source.display_name}" không có bản dựng (snapshot) trong tệp sao lưu.`);
  }
  for (const cite of citedSources(records).values()) {
    const pack = packs.get(cite.source_id);
    if (pack && [...cite.hashes].some(hash => hash !== pack.source.content_sha256)) {
      fail(`Bài học trích tệp khác với tệp "${pack.source.display_name}" trong gói (hash không khớp).`);
    }
  }
  return { packs: [...packs.values()].filter(({ source }) => !skipped.has(source.source_id)), leftOut };
}

/** The part that hashes: every asset against its own SHA-256, then the original and snapshot against the source. */
export async function verifySourcePack(packs) {
  for (const { source, assets } of packs) await checkHashes(source, assets);
}

// ---- writing a pack ----

/**
 * Adds the pack's sources to this browser in one transaction (all or none). Nothing already here is replaced: the same file
 * counts as `same`, a different file under the same id, or other bytes under the same asset id, is a conflict and the copy on
 * this browser stays.
 */
export async function importSources(packs) {
  const result = { imported: 0, same: 0, conflicts: [], missing: [] };
  if (!packs.length) return result;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SOURCE_ASSETS, 'readwrite');
    const store = tx.objectStore(SOURCE_ASSETS);
    for (const { source, assets } of packs) {
      const read = store.get(source.source_id);
      read.onsuccess = () => {
        const row = read.result;
        if (!row) { store.put({ source_id: source.source_id, source, assets }); result.imported += 1; return; }
        if (row.source.content_sha256 !== source.content_sha256) {
          result.conflicts.push({ source_id: source.source_id, display_name: source.display_name, reason: 'different_source' });
          return;
        }
        const merged = [...row.assets];
        for (const asset of assets) {
          const local = merged.find(entry => entry.asset_id === asset.asset_id);
          if (!local) merged.push(asset);
          else if (local.sha256 !== asset.sha256) result.conflicts.push({ source_id: source.source_id, display_name: source.display_name, reason: 'different_asset', asset_id: asset.asset_id });
        }
        if (merged.length === row.assets.length) { result.same += 1; return; }
        store.put({ ...row, assets: merged });
        result.imported += 1;
      };
    }
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onabort = tx.onerror = () => { db.close(); reject(storeFailure(tx.error, 'bản sao nguồn tài liệu', ' Chưa có Bài học nào được nhập.')); };
  });
}

/** Cited by these lessons but not (wholly) on this browser, after an import. */
export async function missingSources(records) {
  const missing = [];
  for (const cite of citedSources(records).values()) {
    const reason = gap(cite, await readRow(cite.source_id).catch(() => null));
    if (reason) missing.push(missingEntry(cite, reason));
  }
  return missing.sort(bySourceId);
}
