const maxInputBytes = 8 * 1024 * 1024;
const maxPixels = 24_000_000;
const maxStoredBytes = 200 * 1024;

export class PhotoError extends Error {
  constructor(readonly status: 413 | 415 | 422 | 503, message: string) {
    super(message);
  }
}

function tooLarge() {
  return new PhotoError(413, 'Выберите фотографию размером до 8 МБ.');
}

function signature(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return 'image/png';
  if (fourCC(bytes, 0) === 'RIFF' && fourCC(bytes, 8) === 'WEBP') return 'image/webp';
  return null;
}

function fourCC(bytes: Uint8Array, offset: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

function hasJpegEnd(bytes: Uint8Array) {
  // A phone may append motion-photo data after the JPEG end marker.
  for (let i = bytes.length - 1; i > 0; i--) {
    if (bytes[i] === 0xd9 && bytes[i - 1] === 0xff) return true;
  }
  return false;
}

export async function readPhoto(request: Request) {
  const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (!type || !['image/jpeg', 'image/png', 'image/webp'].includes(type)) {
    throw new PhotoError(415, 'Выберите изображение JPEG, PNG или WebP.');
  }
  if (Number(request.headers.get('Content-Length')) > maxInputBytes) throw tooLarge();
  if (!request.body) throw new PhotoError(422, 'Файл пуст.');

  // Count streamed bytes even when the client supplied a length.
  const reader = request.body.getReader();
  let bytes = new Uint8Array(64 * 1024);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const needed = size + value.byteLength;
      if (needed > maxInputBytes) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      if (needed > bytes.length) {
        const grown = new Uint8Array(Math.min(maxInputBytes, Math.max(needed, bytes.length * 2)));
        grown.set(bytes.subarray(0, size));
        bytes = grown;
      }
      bytes.set(value, size);
      size = needed;
    }
  } finally {
    reader.releaseLock();
  }
  const data = bytes.subarray(0, size);
  if (signature(data) !== type) throw new PhotoError(415, 'Содержимое файла не соответствует формату изображения.');
  if (type === 'image/jpeg' && !hasJpegEnd(data)) throw new PhotoError(422, 'Файл JPEG неполный. Выберите другое фото.');
  return new Blob([data], { type });
}

// The Images binding applies camera orientation but has no metadata:none option.
// Keep only the chunks needed to display its re-encoded, single-frame WebP.
function stripWebpMetadata(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const invalid = () => new PhotoError(503, 'Сервис обработки вернул некорректное изображение.');
  if (bytes.length < 20 || signature(bytes) !== 'image/webp' || view.getUint32(4, true) !== bytes.length - 8) throw invalid();
  let write = 12;
  let hasPixels = false;
  for (let read = 12; read < bytes.length;) {
    if (read + 8 > bytes.length) throw invalid();
    const name = fourCC(bytes, read);
    const size = view.getUint32(read + 4, true);
    const next = read + 8 + size + size % 2;
    if (next > bytes.length) throw invalid();
    if (name === 'VP8X' || name === 'ALPH' || name === 'VP8 ' || name === 'VP8L') {
      if (name === 'VP8X') {
        if (size !== 10) throw invalid();
        bytes[read + 8] &= 0x10; // Only the alpha flag applies to a stripped still image.
      }
      if (name === 'VP8 ' || name === 'VP8L') hasPixels = true;
      bytes.copyWithin(write, read, next);
      write += next - read;
    }
    read = next;
  }
  if (!hasPixels) throw invalid();
  view.setUint32(4, write - 8, true);
  return write === bytes.length ? bytes : bytes.slice(0, write);
}

export async function preparePhoto(images: ImagesBinding, photo: Blob) {
  try {
    const info = await images.info(photo.stream());
    if (info.format !== photo.type || !('width' in info)) throw new PhotoError(415, 'Неверный формат фотографии.');
    if (!Number.isSafeInteger(info.width) || !Number.isSafeInteger(info.height) || info.width < 1 || info.height < 1) {
      throw new PhotoError(422, 'Не удалось прочитать размеры фотографии.');
    }
    if (info.width * info.height > maxPixels) throw new PhotoError(413, 'Выберите фотографию до 24 мегапикселей.');
    for (const [edge, quality] of [[960, 80], [720, 65], [480, 55]]) {
      const encoded = await images.input(photo.stream()).transform({ width: edge, height: edge, fit: 'scale-down' })
        .output({ format: 'image/webp', quality, anim: false });
      const webp = stripWebpMetadata(await encoded.response().arrayBuffer());
      if (webp.byteLength <= maxStoredBytes) return webp;
    }
    throw new PhotoError(422, 'Не удалось сжать фотографию до 200 КБ.');
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    const code = error && typeof error === 'object' && 'code' in error ? Number(error.code) : undefined;
    if (code === 9413) throw new PhotoError(413, 'Выберите фотографию до 24 мегапикселей.');
    if (code === 9412 || code === 9520) {
      throw new PhotoError(422, 'Не удалось декодировать фотографию. Проверьте файл.');
    }
    throw new PhotoError(503, 'Сервис обработки фотографий временно недоступен.');
  }
}

export async function storePhoto(db: D1Database, bucket: R2Bucket, owner: string, webp: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', webp));
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  // Reusing an unattached upload in a draft renews its grace period.
  // An attached photo keeps its NULL timestamp.
  const row = await db.prepare(`INSERT INTO uploaded_photos (id, owner_id, content_hash, byte_size, created_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT (owner_id, content_hash) DO UPDATE SET
      unused_since = CASE WHEN uploaded_photos.unused_since IS NOT NULL THEN excluded.created_at END
    RETURNING id, stored`).bind(crypto.randomUUID(), owner, hash, webp.byteLength, Date.now()).first<{ id: string; stored: number }>();
  if (!row) throw new Error('Missing upload reservation');
  if (!row.stored) {
    await bucket.put(row.id + '.webp', webp, { httpMetadata: { contentType: 'image/webp' } });
    await db.prepare('UPDATE uploaded_photos SET stored = 1 WHERE id = ?').bind(row.id).run();
  }
  return row.id;
}
