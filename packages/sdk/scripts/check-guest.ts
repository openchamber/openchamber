#!/usr/bin/env bun
import { access, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, join, posix, resolve, sep } from 'node:path';

import { GUEST_ICON_PACK_IMAGE_BYTES_MAX, GUEST_ICON_PACK_IMAGE_SIDE_MAX, GUEST_ICON_PACK_MANIFEST_BYTES_MAX, GUEST_PROVIDER_LOGO_BYTES_MAX } from '../dist/index.js';
import { guestIconPacksSchema, parseManifestJson } from '../dist/schemas.js';
import { iconPackPath, isIconPngHeader } from '../dist/icon-schemas.js';

const root = resolve(process.argv[2] ?? '.');
const problems: string[] = [];

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);

/** Every `.html` file the manifest names, wherever in `contributes` it sits. */
// File patterns and texts may end in `.html` without naming a page.
const NOT_PAGES = new Set(['match', 'title', 'name', 'label', 'description']);
const pagesIn = (contributes: object): string[] => (
  [...new Set([...JSON.stringify(contributes, (key, value) => (NOT_PAGES.has(key) ? undefined : value)).matchAll(/"([^"]+\.html)"/g)].flatMap(([, page]) => (page ? [page] : [])))]
);

const checkPage = async (page: string): Promise<void> => {
  const path = join(root, page);
  if (!await exists(path)) {
    problems.push(`${page} is missing.`);
    return;
  }
  const html = await readFile(path, 'utf8');
  for (const [, source] of html.matchAll(/<script[^>]*\ssrc=["']([^"']+)["']/g)) {
    if (!source || /^[a-z]+:/i.test(source)) continue;
    const script = join(dirname(path), source);
    if (source.endsWith('.ts')) problems.push(`${page} loads ${source}. Load the bundled .js file.`);
    else if (!await exists(script)) problems.push(`${page} loads ${source}, which is not built yet. Run the bundler.`);
  }
};

const checkService = async (entry: string): Promise<void> => {
  const path = join(root, entry);
  if (!await exists(path)) {
    problems.push(`${entry} is missing. Bundle it with --node.`);
    return;
  }
  const code = await readFile(path, 'utf8');
  if (/from\s+["']@openchamber\/sdk/.test(code)) problems.push(`${entry} still imports @openchamber/sdk. Bundle it with --node.`);
  if (!code.includes('OPENCHAMBER_SERVICE_PORT')) problems.push(`${entry} never reads OPENCHAMBER_SERVICE_PORT, so the host cannot reach it.`);
};

const checkProviderLogo = async (logo: string): Promise<void> => {
  const path = join(root, logo);
  if (!await exists(path)) {
    problems.push(`${logo} is missing.`);
    return;
  }
  const { size } = await stat(path);
  if (size === 0 || size > GUEST_PROVIDER_LOGO_BYTES_MAX) problems.push(`${logo} must be 1 byte to 1 MB.`);
};

const checkIconPacks = async (paths: string[]): Promise<void> => {
  const base = await realpath(root);
  const checkedFile = async (file: string, limit: number) => {
    const path = await realpath(join(base, file));
    if (!path.startsWith(base + sep)) throw new Error(`${file} leaves the extension folder.`);
    const info = await stat(path);
    if (!info.isFile() || !info.size || info.size > limit) throw new Error(`${file} must be a file of 1 to ${limit} bytes.`);
    return path;
  };
  const manifests: unknown[] = [];
  for (const file of paths) {
    try {
      const path = await checkedFile(file, GUEST_ICON_PACK_MANIFEST_BYTES_MAX);
      manifests.push(JSON.parse(await readFile(path, 'utf8')));
    } catch (error) {
      problems.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  const packs = guestIconPacksSchema.safeParse(manifests);
  if (!packs.success) {
    const issue = packs.error.issues[0];
    problems.push(`${paths[Number(issue.path[0])] ?? 'iconPacks'}: ${issue.message}`);
    return;
  }
  for (const [index, pack] of packs.data.entries()) {
    const images = new Set([...Object.values(pack.icons), ...Object.values(pack.details ?? {})]);
    for (const image of images) {
      const file = posix.join(posix.dirname(paths[index]), image);
      if (!iconPackPath.safeParse(file).success) {
        problems.push(`${file} exceeds 500 characters or 16 directories from the package root.`);
        continue;
      }
      try {
        const png = await readFile(await checkedFile(file, GUEST_ICON_PACK_IMAGE_BYTES_MAX));
        if (!isIconPngHeader(png)) problems.push(`${file} must be a PNG of at most ${GUEST_ICON_PACK_IMAGE_SIDE_MAX}x${GUEST_ICON_PACK_IMAGE_SIDE_MAX} pixels.`);
      } catch (error) {
        problems.push(error instanceof Error ? error.message : String(error));
      }
    }
  }
};

const manifestPath = join(root, 'package.json');
if (!await exists(manifestPath)) {
  console.error(`No package.json in ${root}.`);
  process.exit(1);
}
const parsed = parseManifestJson(await readFile(manifestPath, 'utf8'));
if (!parsed.ok) {
  console.error(`package.json: ${parsed.code}: ${parsed.message}`);
  process.exit(1);
}
const { contributes } = parsed.manifest;
await Promise.all(pagesIn(contributes).map(checkPage));
if (contributes.service) await checkService(contributes.service.entry);
if (contributes.iconPacks) await checkIconPacks(contributes.iconPacks);
await Promise.all([...new Set(Object.values(contributes.providerLogos ?? {}))].map(checkProviderLogo));
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log('Package is ready to add in Settings → Extensions.');
