import type { readGuestUploadBody as read } from '../../../contracts/lib/guests/upload.js';

export function guestUploadMaxBytes() {
  const value = Number(process.env.OPENCHAMBER_GUEST_UPLOAD_MAX_BYTES);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 50 * 1024 * 1024;
}

export const readGuestUploadBody: typeof read = async (request, limit) => {
  function reject(status: 413 | 415) {
    request.resume?.();
    return { ok: false as const, status, error: status === 413 ? 'too-large' : 'unsupported-media-type' };
  }
  const media = String(request.headers?.['content-type'] || '').toLowerCase();
  if (!media.startsWith('application/octet-stream')) return reject(415);
  const length = Number(request.headers?.['content-length']);
  if (Number.isFinite(length) && length > limit) return reject(413);
  const data: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > limit) return reject(413);
    data.push(bytes);
  }
  return { ok: true, buffer: Buffer.concat(data, total) };
};
