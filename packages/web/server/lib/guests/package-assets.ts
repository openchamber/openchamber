import fs from 'node:fs/promises';
import path from 'node:path';

import { GUEST_ICON_PACK_IMAGE_BYTES_MAX, GUEST_ICON_PACK_IMAGE_SIDE_MAX, GUEST_ICON_PACK_MANIFEST_BYTES_MAX } from '@openchamber/sdk';
import type { GuestIconPack } from '@openchamber/sdk';
import { guestIconPackSchema, guestIconPacksSchema, ICON_PNG_HEADER_BYTES, isIconPngHeader } from '@openchamber/sdk/schemas';

import { isString } from './input-guards.js';

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
};
const isGuestAssetExtension = (extension: string): extension is keyof typeof MIME_BY_EXT => extension in MIME_BY_EXT;

export const resolveGuestAssetPath = async (packageRoot: string, relativePath: string | undefined) => {
  if (!isString(relativePath) || relativePath.includes('\0') || relativePath.includes('\\')) {
    return null;
  }
  const segments = relativePath.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return null;
  }
  if (relativePath.startsWith('/') || relativePath.includes('://')) {
    return null;
  }

  const rootReal = await fs.realpath(packageRoot);
  const candidate = path.resolve(rootReal, ...segments);
  if (candidate !== rootReal && !candidate.startsWith(rootReal + path.sep)) {
    return null;
  }

  try {
    const resolved = await fs.realpath(candidate);
    if (resolved !== rootReal && !resolved.startsWith(rootReal + path.sep)) {
      return null;
    }
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      return null;
    }
    return resolved;
  } catch {
    return null;
  }
};

export const guestAssetContentType = (filePath: string) => {
  const extension = path.extname(filePath).toLowerCase();
  return isGuestAssetExtension(extension) ? MIME_BY_EXT[extension] ?? null : null;
};

const isGuestFrameContentType = (contentType: string) => (
  contentType.startsWith('text/html') || contentType.startsWith('text/javascript')
);

export const resolveGuestServedFile = async (packageRoot: string, relativePath: string, { hasRuntime = true } = {}) => {
  const filePath = await resolveGuestAssetPath(packageRoot, relativePath);
  const contentType = filePath ? guestAssetContentType(filePath) : null;
  if (contentType && !hasRuntime && isGuestFrameContentType(contentType)) {
    return null;
  }
  return filePath && contentType ? { filePath, contentType } : null;
};

export const readGuestIconPackManifest = async (packageRoot: string, manifestPath: string): Promise<GuestIconPack | null> => {
  const resolved = await resolveGuestAssetPath(packageRoot, manifestPath).catch(() => null);
  if (!resolved) return null;
  try {
    const { size } = await fs.stat(resolved);
    if (size === 0 || size > GUEST_ICON_PACK_MANIFEST_BYTES_MAX) return null;
    const raw = await fs.readFile(resolved, 'utf8');
    const parsed = guestIconPackSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const pack = parsed.data;
    const folder = path.posix.dirname(manifestPath);
    const fromPackageRoot = (images: Record<string, string>) => Object.fromEntries(
      Object.entries(images).map(([key, image]) => [key, path.posix.join(folder, image)]),
    );
    return { ...pack, icons: fromPackageRoot(pack.icons), ...(pack.details && { details: fromPackageRoot(pack.details) }) };
  } catch {
    return null;
  }
};

const isGuestIconPackImage = async (packageRoot: string, relativePath: string) => {
  const resolved = await resolveGuestAssetPath(packageRoot, relativePath).catch(() => null);
  if (!resolved || guestAssetContentType(resolved) !== 'image/png') return false;
  try {
    const file = await fs.open(resolved);
    try {
      const { size } = await file.stat();
      if (size > GUEST_ICON_PACK_IMAGE_BYTES_MAX) return false;
      const header = Buffer.alloc(ICON_PNG_HEADER_BYTES);
      const { bytesRead } = await file.read(header, 0, header.length, 0);
      return bytesRead === header.length && isIconPngHeader(header);
    } finally {
      await file.close();
    }
  } catch {
    return false;
  }
};

type IconPackInspection = { ok: true; packs: GuestIconPack[] } | { ok: false; code: 'invalid-manifest'; reason: string };

export const inspectGuestIconPacks = async (packageRoot: string, paths: string[]): Promise<IconPackInspection> => {
  const manifests = await Promise.all(paths.map((file) => readGuestIconPackManifest(packageRoot, file)));
  const packs = guestIconPacksSchema.safeParse(manifests);
  if (!packs.success) {
    return { ok: false, code: 'invalid-manifest', reason: 'Invalid or duplicate icon pack manifest.' };
  }
  const images = new Set(packs.data.flatMap((pack) => [...Object.values(pack.icons), ...Object.values(pack.details ?? {})]));
  for (const image of images) {
    if (!await isGuestIconPackImage(packageRoot, image)) {
      return { ok: false, code: 'invalid-manifest', reason: `${image} must be a PNG inside the extension folder, at most 1 MB and ${GUEST_ICON_PACK_IMAGE_SIDE_MAX}x${GUEST_ICON_PACK_IMAGE_SIDE_MAX} pixels.` };
    }
  }
  return { ok: true, packs: packs.data };
};
