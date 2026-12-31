import { mkdir, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/guests/extract-zip.js';
export type { ZipExtractionResult } from '../../../contracts/lib/guests/extract-zip.js';

const accept = binding<(name: string, totals: { count: number; size: number }, size: number) => boolean>('spaces.zipAccept');
function localHeader(buffer: Buffer, offset: number) {
  if (offset + 30 > buffer.length) return null;
  const flags = buffer.readUInt16LE(offset + 6);
  const method = buffer.readUInt16LE(offset + 8);
  if ((flags & 9) || (method !== 0 && method !== 8)) return null;
  const packed = buffer.readUInt32LE(offset + 18);
  const size = buffer.readUInt32LE(offset + 22);
  if (packed === 0xffffffff || size === 0xffffffff) return null;
  const nameEnd = offset + 30 + buffer.readUInt16LE(offset + 26);
  const start = nameEnd + buffer.readUInt16LE(offset + 28);
  const end = start + packed;
  if (end > buffer.length) return null;
  return { name: buffer.toString('utf8', offset + 30, nameEnd), method, size, start, end };
}
export const extractZipBuffer: typeof API.extractZipBuffer = async (buffer, destination) => {
  const invalid = { ok: false, code: 'extract-failed' } as const;
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) return invalid;
  await mkdir(destination, { recursive: true });
  const root = await realpath(destination);
  const totals = { count: 0, size: 0 };
  let offset = 0;
  while (buffer.length - offset >= 4) {
    const signature = buffer.readUInt32LE(offset);
    if (signature === 0x02014b50) return { ok: true };
    if (signature !== 0x04034b50) return invalid;
    const header = localHeader(buffer, offset);
    if (!header) return invalid;
    const { end, start, size, name, method } = header;
    offset = end;
    if (name.endsWith('/')) continue;
    if (!accept(name, totals, size)) return invalid;
    const packed = buffer.subarray(start, end);
    let content: Buffer;
    try { content = method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: Math.max(1, size) }); }
    catch { return invalid; }
    if (content.length !== size) return invalid;
    const path = resolve(root, ...name.split('/'));
    if (path !== root && !path.startsWith(root + sep)) return invalid;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
  return invalid;
};
const hasManifest = (root: string) => stat(join(root, 'package.json')).then(() => true, () => false);
export const unwrapGuestRoot: typeof API.unwrapGuestRoot = async root => {
  if (await hasManifest(root)) return root;
  const children = await readdir(root);
  if (children.length !== 1) return root;
  const inner = join(root, ...children);
  const info = await stat(inner).catch(() => null);
  return info?.isDirectory() && await hasManifest(inner) ? inner : root;
};
