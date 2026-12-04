/**
 * Khối `user_image` của Bài học tự học (T13 #75, schema đã được chủ dự án duyệt 2026-12-04; hợp đồng ở
 * docs/architecture/self-study-mvp-t03.md). Chỉ bộ chuyển đổi Bài giảng v2/v3 tạo khối này; AI không có đường nào tạo ra nó.
 * Pure: không đụng kho lưu, không tải tài nguyên ngoài, không nén hay vẽ lại ảnh. Mọi kiểm tra chạy trước khi ghi.
 */
export const LIMITS = Object.freeze({
  maxImageBytes: 2 * 1024 * 1024, // byte đã giải mã của một ảnh
  maxLessonBytes: 8 * 1024 * 1024, // mọi lần xuất hiện, mọi phiên bản của một Bài học
  maxSide: 4096,
  maxPixels: 16_000_000,
  maxAlt: 1000,
});
export const LEGACY_IMAGE_LABEL = 'Ảnh từ Bài giảng cũ — chưa đối chiếu nguồn';
const MIB = 1024 * 1024;
const MIMES = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };

export class UserImageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserImageError';
  }
}
const fail = message => { throw new UserImageError(message); };

/** `data:image/png|jpeg|webp;base64,...` -> { mime_type, data_base64 }. Anything else (URL, SVG, GIF...) is refused. */
export function parseImageDataUrl(src) {
  if (typeof src !== 'string' || !src) fail('Ảnh không có dữ liệu.');
  const match = /^data:([^;,]*);base64,([\s\S]*)$/.exec(src);
  if (!match) {
    if (/^(https?|blob|file|ftp):/i.test(src)) fail('Ảnh là địa chỉ mạng (URL, blob hoặc file) nên không được nhận; chỉ nhận ảnh nhúng dạng data: và không tải gì từ ngoài.');
    fail('Ảnh không phải dữ liệu nhúng dạng data:...;base64.');
  }
  const mime = match[1].toLowerCase();
  if (!Object.values(MIMES).includes(mime)) fail(`Loại ảnh ${mime || 'không rõ'} chưa hỗ trợ (chỉ PNG, JPEG, WebP tĩnh; không nhận SVG, GIF hay ảnh động).`);
  return { mime_type: mime, data_base64: match[2] };
}

const toBytes = binary => Uint8Array.from(binary, char => char.charCodeAt(0));

function decode(base64) {
  if (typeof base64 !== 'string' || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) fail('Dữ liệu base64 của ảnh hỏng.');
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const size = (base64.length / 4) * 3 - padding;
  if (size > LIMITS.maxImageBytes) fail(`Ảnh ${(size / MIB).toFixed(1)} MiB vượt giới hạn 2 MiB cho một ảnh.`); // checked before decoding
  return toBytes(atob(base64));
}

const u16be = (b, at) => (b[at] << 8) | b[at + 1];
const u32be = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const u24le = (b, at) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
const ascii = (b, at, length) => String.fromCharCode(...b.subarray(at, at + length));

function pngSize(b) {
  let at = 8;
  let size = null;
  let idat = false;
  while (at + 12 <= b.length) {
    const length = u32be(b, at);
    const type = ascii(b, at + 4, 4);
    if (at + 12 + length > b.length) fail('PNG bị cắt cụt (hỏng).');
    if (type === 'IHDR') { if (length !== 13) fail('PNG hỏng: IHDR sai độ dài.'); size = { width: u32be(b, at + 8), height: u32be(b, at + 12) }; }
    else if (!size) fail('PNG hỏng: thiếu IHDR đầu tiên.');
    if (type === 'acTL') fail('Ảnh PNG động (APNG) không được nhận; chỉ nhận ảnh tĩnh.');
    if (type === 'IDAT') idat = true;
    if (type === 'IEND') return idat ? size : fail('PNG hỏng: thiếu dữ liệu ảnh.');
    at += 12 + length;
  }
  return fail('PNG hỏng: thiếu IEND.');
}

function jpegSize(b) {
  if (b.length < 4 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) fail('JPEG bị cắt cụt (hỏng): thiếu EOI.');
  let at = 2;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) fail('JPEG hỏng: sai dấu đánh dấu đoạn.');
    const marker = b[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    const length = u16be(b, at + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (at + 9 > b.length) fail('JPEG hỏng: SOF bị cắt.');
      return { width: u16be(b, at + 7), height: u16be(b, at + 5) };
    }
    if (marker === 0xda) break;
    at += 2 + length;
  }
  return fail('JPEG hỏng: không đọc được kích thước.');
}

function webpSize(b) {
  if (b.length < 30) fail('WebP hỏng: quá ngắn.');
  const riff = b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24);
  if (riff + 8 > b.length || riff + 8 < b.length - 1) fail('WebP hỏng: kích thước RIFF không khớp.');
  for (let at = 12; at + 8 <= b.length;) {
    const type = ascii(b, at, 4);
    if (type === 'ANIM' || type === 'ANMF') fail('Ảnh WebP động không được nhận; chỉ nhận ảnh tĩnh.');
    const size = (b[at + 4] | (b[at + 5] << 8) | (b[at + 6] << 16) | (b[at + 7] << 24)) >>> 0;
    at += 8 + size + (size & 1); // chunks are padded to an even length
  }
  const kind = ascii(b, 12, 4);
  if (kind === 'VP8X') {
    if (b[20] & 0x02) fail('Ảnh WebP động không được nhận; chỉ nhận ảnh tĩnh.');
    return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  }
  if (kind === 'VP8L') {
    if (b[20] !== 0x2f) fail('WebP hỏng: sai chữ ký VP8L.');
    const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) fail('WebP hỏng: sai chữ ký VP8.');
    return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
  }
  return fail('WebP hỏng: không nhận ra khối dữ liệu.');
}

function sniff(b) {
  if (b.length >= 8 && u32be(b, 0) === 0x89504e47 && u32be(b, 4) === 0x0d0a1a0a) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  return null;
}

/**
 * Structural check without a hash: base64, size, magic bytes against the declared MIME, header size and limits.
 * Returns { bytes, width, height } (the size read from the bytes, never taken from the caller).
 */
export function inspectImage(base64, mimeType) {
  const bytes = decode(base64);
  const found = sniff(bytes);
  if (!found) fail('Byte ảnh hỏng hoặc không đọc được (không có chữ ký PNG, JPEG hay WebP).');
  if (MIMES[found] !== mimeType) fail(`Loại ảnh khai là ${mimeType} nhưng byte là ${MIMES[found]}: không khớp.`);
  const { width, height } = { png: pngSize, jpeg: jpegSize, webp: webpSize }[found](bytes);
  if (!(width >= 1 && height >= 1)) fail('Ảnh hỏng: kích thước bằng 0.');
  if (width > LIMITS.maxSide || height > LIMITS.maxSide) fail(`Ảnh ${width}×${height} px vượt giới hạn ${LIMITS.maxSide} px mỗi chiều.`);
  if (width * height > LIMITS.maxPixels) fail(`Ảnh ${width}×${height} px vượt giới hạn 16 triệu pixel.`);
  return { bytes: bytes.length, width, height };
}

export async function sha256OfBase64(base64) {
  const digest = await crypto.subtle.digest('SHA-256', toBytes(atob(base64)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** The `image` part of a block from a data URL and the original alt text. Throws UserImageError with the reason. */
export async function buildUserImage({ src, alt }) {
  const text = typeof alt === 'string' ? alt : '';
  if (text.length > LIMITS.maxAlt) fail(`Alt dài ${text.length} ký tự, vượt giới hạn ${LIMITS.maxAlt} ký tự; không tự cắt bớt.`);
  const { mime_type, data_base64 } = parseImageDataUrl(src);
  const { width, height } = inspectImage(data_base64, mime_type);
  return { mime_type, data_base64, sha256: await sha256OfBase64(data_base64), width, height, alt: text };
}

/** Where the picture came from. `source_path` is a JSON Pointer into the old record, never a machine path. */
export const legacyOrigin = ({ schema_version, project_id, slide_id, element_id = null, source_path }) => ({ schema_version, project_id, slide_id, element_id, source_path });

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const filled = value => typeof value === 'string' && value !== '';

/** Sync check of a stored block (everything but the hash). Returns its byte size. */
export function checkUserImageBlock(block) {
  const { image, legacy_origin: origin } = block;
  if (!isRecord(image)) fail('Khối ảnh thiếu phần image.');
  if (!isRecord(origin)) fail('Khối ảnh thiếu nguồn gốc (legacy_origin).');
  if (![2, 3].includes(origin.schema_version) || !filled(origin.project_id) || !filled(origin.slide_id)
    || !(origin.element_id === null || filled(origin.element_id)) || !filled(origin.source_path) || !origin.source_path.startsWith('/')) fail('Nguồn gốc của khối ảnh không đúng cấu trúc.');
  if (typeof image.alt !== 'string' || image.alt.length > LIMITS.maxAlt) fail(`Alt của ảnh phải là chữ tối đa ${LIMITS.maxAlt} ký tự.`);
  if (!/^[0-9a-f]{64}$/.test(image.sha256 ?? '')) fail('Ảnh thiếu SHA-256 hợp lệ.');
  const read = inspectImage(image.data_base64, image.mime_type);
  if (image.width !== read.width || image.height !== read.height) fail(`Kích thước ghi (${image.width}×${image.height}) không khớp ảnh thật (${read.width}×${read.height}).`);
  return read.bytes;
}

/** Bytes of every image occurrence in every version of one Bài học (duplicates count each time). */
export function lessonImageBytes(versions) {
  let total = 0;
  for (const version of versions) {
    for (const scene of Array.isArray(version?.scenes) ? version.scenes : []) {
      for (const block of Array.isArray(scene?.blocks) ? scene.blocks : []) {
        if (block?.kind === 'user_image' && typeof block.image?.data_base64 === 'string') {
          const text = block.image.data_base64;
          total += (text.length / 4) * 3 - (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0);
        }
      }
    }
  }
  return total;
}

/** Async part: the stored hash must be the SHA-256 of the stored bytes. */
export async function assertUserImageHashes(versions) {
  for (const version of versions) {
    for (const scene of version.scenes ?? []) {
      for (const block of scene.blocks ?? []) {
        if (block?.kind === 'user_image' && await sha256OfBase64(block.image.data_base64) !== block.image.sha256) fail('SHA-256 của ảnh không khớp byte đã lưu; ảnh đã bị sửa ngoài ứng dụng.');
      }
    }
  }
}

/** Shows an image only when it passes the structural check (no hash here; the store checked that). */
export function displayableImage(block) {
  try {
    checkUserImageBlock(block);
    return `data:${block.image.mime_type};base64,${block.image.data_base64}`;
  } catch {
    return null;
  }
}
