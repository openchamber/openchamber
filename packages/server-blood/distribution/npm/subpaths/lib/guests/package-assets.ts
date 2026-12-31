import { open, readFile, realpath, stat } from 'node:fs/promises';
import { extname, posix, resolve, sep } from 'node:path';
import { GUEST_ICON_PACK_IMAGE_BYTES_MAX, GUEST_ICON_PACK_IMAGE_SIDE_MAX, GUEST_ICON_PACK_MANIFEST_BYTES_MAX, type GuestIconPack } from '@openchamber/sdk';
import { guestIconPackSchema, guestIconPacksSchema, ICON_PNG_HEADER_BYTES, isIconPngHeader } from '@openchamber/sdk/schemas';
import { isString } from './input-guards.js';
import type * as API from '../../../contracts/lib/guests/package-assets.js';

const types = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'], ['.svg', 'image/svg+xml'], ['.json', 'application/json'], ['.png', 'image/png'],
]);
export const guestAssetContentType = (file: string) => types.get(extname(file).toLowerCase()) ?? null;
export const resolveGuestAssetPath: typeof API.resolveGuestAssetPath = async (root, path) => {
  if (!isString(path) || /[\0\\]|:\/\//.test(path)) return null;
  const parts = path.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) return null;
  const base = await realpath(root);
  const within = (file: string) => file === base || file.startsWith(base + sep);
  const candidate = resolve(base, ...parts);
  if (!within(candidate)) return null;
  try {
    const target = await realpath(candidate);
    return within(target) && (await stat(target)).isFile() ? target : null;
  } catch { return null; }
};
export const resolveGuestServedFile: typeof API.resolveGuestServedFile = async (root, path, { hasRuntime = true } = {}) => {
  const filePath = await resolveGuestAssetPath(root, path);
  if (!filePath) return null;
  const contentType = guestAssetContentType(filePath);
  if (!contentType || (!hasRuntime && /^text\/(?:html|javascript)/.test(contentType))) return null;
  return { filePath, contentType };
};
export const readGuestIconPackManifest: typeof API.readGuestIconPackManifest = async (root, path) => {
  try {
    const file = await resolveGuestAssetPath(root, path);
    if (!file) return null;
    const { size } = await stat(file);
    if (!size || size > GUEST_ICON_PACK_MANIFEST_BYTES_MAX) return null;
    const pack = guestIconPackSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    const folder = posix.dirname(path);
    const rebase = (images: GuestIconPack['icons']) =>
      Object.fromEntries(Object.entries(images).map(([id, image]) => [id, posix.join(folder, image)]));
    return { ...pack, icons: rebase(pack.icons), ...(pack.details && { details: rebase(pack.details) }) };
  } catch { return null; }
};
async function validImage(root: string, image: string) {
  try {
    const path = await resolveGuestAssetPath(root, image);
    if (!path || guestAssetContentType(path) !== 'image/png') return false;
    const file = await open(path);
    try {
      if ((await file.stat()).size > GUEST_ICON_PACK_IMAGE_BYTES_MAX) return false;
      const header = Buffer.alloc(ICON_PNG_HEADER_BYTES);
      return (await file.read(header, 0, header.length, 0)).bytesRead === header.length && isIconPngHeader(header);
    } finally { await file.close(); }
  } catch { return false; }
}
export const inspectGuestIconPacks: typeof API.inspectGuestIconPacks = async (root, paths) => {
  const packs = guestIconPacksSchema.safeParse(await Promise.all(paths.map(path => readGuestIconPackManifest(root, path))));
  if (!packs.success) return { ok: false, code: 'invalid-manifest', reason: 'Invalid or duplicate icon pack manifest.' };
  const entries = packs.data.flatMap(pack => [...Object.values(pack.icons), ...Object.values(pack.details ?? {})]);
  for (const image of new Set(entries)) {
    if (await validImage(root, image)) continue;
    const size = GUEST_ICON_PACK_IMAGE_SIDE_MAX;
    return { ok: false, code: 'invalid-manifest', reason: `${image} must be a PNG inside the extension folder, at most 1 MB and ${size}x${size} pixels.` };
  }
  return { ok: true, packs: packs.data };
};
