/** Real, decodable images made once with Pillow (12x8 gradient; animated WebP and GIF are 4x4). Used by the user_image tests (#75). */
import { crc32 } from 'node:zlib';

export const IMAGES = {
  png: 'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAG0lEQVR4nGNkYGAQYeDCj1gY5LgYGAig4a0IAJRLBYJG/jWzAAAAAElFTkSuQmCC',
  jpeg: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAwDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDjfD/w7+7+5/SvQLL4d/6Ov7n9KKK8+hiqltzPhjPMZ7L4j//Z',
  webp: 'UklGRiwAAABXRUJQVlA4TB8AAAAvC8ABALmM6H/sIqL/ASEBYYn/SyUDhmIUYgKAqy4BAA==',
  webp_anim: 'UklGRvQAAABXRUJQVlA4WAoAAAACAAAAAwAAAwAAQU5JTQYAAAAAAAAAAABBTk1GMAAAAAAAAAAAAAMAAAMAADIAAAJWUDggGAAAADABAJ0BKgQABAABQCYlpAADcAD+/TZoAEFOTUZCAAAAAAAAAAAAAwAAAwAAMgAAAFZQOCAqAAAAVAEAnQEqBAAEAAAAJiWYAARhgAD+/FHt/qqnr8bv//ggv4gv4grAAAAAQU5NRkYAAAAAAAAAAAADAAADAAAyAAAAVlA4IC4AAAA0AQCdASoEAAQAAAAmJaAAA3AA/vqJ3//Wryq9ZW8f//Vof/8tD//lofwAAAAA',
  gif: 'R0lGODdhBAAEAIEAAAAAAAAAAAAAAAAAACwAAAAABAAEAAAICQABCBxIsCCAgAA7',
};

export const dataUrl = (mime, base64) => `data:${mime};base64,${base64}`;
export const PNG_URL = dataUrl('image/png', IMAGES.png);
export const JPEG_URL = dataUrl('image/jpeg', IMAGES.jpeg);
export const WEBP_URL = dataUrl('image/webp', IMAGES.webp);

/** `idatBytes` lets a test make well-formed chunks (right CRC) around pixel data no decoder accepts.
 * A structurally valid PNG whose header claims width x height, padded with one ancillary chunk to reach `bytes` bytes. */
export function craftedPng({ width = 12, height = 8, bytes = 0, idatBytes = [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01] } = {}) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const head = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const idat = chunk('IDAT', Buffer.from(idatBytes));
  const end = chunk('IEND', Buffer.alloc(0));
  const base = Buffer.concat([head, chunk('IHDR', ihdr), idat, end]);
  const pad = Math.max(0, bytes - base.length - 12);
  return Buffer.concat([head, chunk('IHDR', ihdr), chunk('tEXt', Buffer.alloc(pad, 0x61)), idat, end]).toString('base64');
}
