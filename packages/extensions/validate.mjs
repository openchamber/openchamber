import { readFile, realpath, stat } from 'node:fs/promises';
import { join, posix, resolve, sep } from 'node:path';
import { z } from 'zod';
import {
  GUEST_ICON_PACK_IMAGE_BYTES_MAX, GUEST_ICON_PACK_MANIFEST_BYTES_MAX, GUEST_PROVIDER_LOGO_BYTES_MAX,
  resolveAttachEntry, resolveOpenCodePluginEntry, resolvePageEntry, resolveStatusSectionEntry,
} from '../sdk/dist/index.js';
import { guestIconPackSchema, guestIconPacksSchema, isIconPngHeader, parseManifestJson } from '../sdk/dist/schemas.js';

export const builtInExtensionSchema = z.object({
  id: z.string().regex(/^openchamber-builtin-[a-z][a-z0-9-]*$/),
  directory: z.string().regex(/^[a-z][a-z0-9-]*$/),
});
export const builtInRegistrySchema = z.object({
  version: z.literal(1),
  extensions: z.array(builtInExtensionSchema),
}).refine(({ extensions }) => ['id', 'directory'].every((key) =>
  new Set(extensions.map((entry) => entry[key])).size === extensions.length),
'Built-in extension IDs and directories must be unique');

async function child(root, name, directory = false) {
  const candidate = resolve(root, name);
  if (!candidate.startsWith(root + sep)) throw new Error(`Outside package: ${name}`);
  const file = await realpath(candidate);
  if (!file.startsWith(root + sep)) throw new Error(`Outside package: ${name}`);
  const info = await stat(file);
  if (!(directory ? info.isDirectory() : info.isFile())) throw new Error(`Unexpected file type: ${name}`);
  return { file, size: info.size };
}

function conditionalEntry(value) {
  if (typeof value === 'string') return value;
  for (const [key, branch] of Object.entries(value ?? {})) {
    if (['bun', 'node', 'import', 'default'].includes(key)) {
      const target = conditionalEntry(branch);
      if (target) return target;
    }
  }
}

async function validatePlugin(root, plugin) {
  const { file: folder } = await child(root, resolveOpenCodePluginEntry(plugin), true);
  const pkg = await child(folder, 'package.json')
    .then(async ({ file }) => JSON.parse(await readFile(file, 'utf8'))).catch(() => null);
  let candidates;
  if (typeof pkg?.name === 'string' && pkg.exports !== undefined) {
    const map = pkg.exports;
    candidates = Object.keys(map ?? {}).some((key) => key.startsWith('.'))
      ? [conditionalEntry(map['./server']), conditionalEntry(map['.'])] : [conditionalEntry(map)];
  } else {
    candidates = ['server', 'index'].flatMap((base) =>
      ['ts', 'tsx', 'js', 'jsx', 'mts', 'mjs', 'cts', 'cjs'].map((ext) => `${base}.${ext}`));
  }
  for (const name of candidates) {
    if (name && await child(folder, name).catch(() => null)) return;
  }
  throw new Error('Missing built-in plugin entry');
}

async function validatePacks(paths, asset) {
  const packs = [];
  for (const name of paths) {
    const file = await asset(name, GUEST_ICON_PACK_MANIFEST_BYTES_MAX);
    const pack = guestIconPackSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    const relative = (images) => Object.fromEntries(Object.entries(images).map(([key, image]) =>
      [key, posix.join(posix.dirname(name), image)]));
    packs.push({ ...pack, icons: relative(pack.icons), ...(pack.details && { details: relative(pack.details) }) });
  }
  for (const pack of guestIconPacksSchema.parse(packs)) {
    for (const name of new Set([...Object.values(pack.icons), ...Object.values(pack.details ?? {})])) {
      const file = await asset(name, GUEST_ICON_PACK_IMAGE_BYTES_MAX);
      if (!/\.png$/i.test(file) || !isIconPngHeader(await readFile(file))) throw new Error(`Invalid PNG: ${name}`);
    }
  }
}

export async function validateBuiltIn(registryRoot, entry, hostVersion) {
  const { file: root } = await child(await realpath(registryRoot), entry.directory, true);
  const asset = async (name, limit) => {
    if (name.includes('\\') || name.split('/').some((s) => !s || s === '.' || s === '..')) {
      throw new Error(`Invalid asset path: ${name}`);
    }
    const { file, size } = await child(root, name);
    if (limit && (!size || size > limit)) throw new Error(`Invalid asset size: ${name}`);
    return file;
  };
  const parsed = parseManifestJson(await readFile(await asset('package.json'), 'utf8'), { hostVersion });
  if (!parsed.ok || !parsed.version || parsed.manifest.contributes.panel.id !== entry.id) {
    throw new Error(`Built-in package failed validation: ${entry.id}`);
  }
  const c = parsed.manifest.contributes;
  if (/\.svg$/i.test(c.panel.icon)) await asset(c.panel.icon);
  const pages = [c.panel.entry, c.background?.entry, resolveAttachEntry(c), resolvePageEntry(c),
    resolveStatusSectionEntry(c), ...[...c.fileEditors ?? [], ...c.blocks ?? []].map((item) => item.entry)];
  for (const page of new Set(pages.filter(Boolean))) {
    const html = await readFile(await asset(page), 'utf8');
    for (const [, , src] of html.matchAll(/<script\b[^>]*?\ssrc=(["'])(?!https?:|\/\/|data:|#)([^"']+)\1/gi)) {
      const [path] = src.split(/[?#]/);
      const script = posix.join(posix.dirname(page), path);
      if (!path || path.includes('\\') || path.includes('\0') || !script.endsWith('.js')) {
        throw new Error(`Invalid built-in script: ${src}`);
      }
      await asset(script);
    }
  }
  for (const name of new Set(Object.values(c.providerLogos ?? {}))) await asset(name, GUEST_PROVIDER_LOGO_BYTES_MAX);
  if (c.iconPacks) await validatePacks(c.iconPacks, asset);
  if (c.service) await asset(c.service.entry);
  if (c.skills) await child(root, c.skills, true);
  if (c.opencodePlugin) await validatePlugin(root, c.opencodePlugin);
}

export async function validateRegistry(root, hostVersion) {
  const registry = builtInRegistrySchema.parse(JSON.parse(await readFile(join(root, 'registry.json'), 'utf8')));
  for (const entry of registry.extensions) await validateBuiltIn(root, entry, hostVersion);
  return registry;
}
