import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, posix, resolve } from 'node:path';
import { buildBuiltInExtensions } from '../../../scripts/build-builtin-extensions.mjs';
import { validateRegistry } from '../../extensions/validate.mjs';
import {
  GUEST_SCROLLBAR_CSS, GUEST_SCROLLBAR_SCRIPT, guestFramePolicy, guestToolLinkSettingIds, requestedGuestCapabilities, resolveAttachEntry,
  resolveAttachMode, resolvePageEntry, resolvePageMobile, resolveStatusSectionEntry, resolveStatusSectionSource,
} from '../../sdk/dist/index.js';
import { guestIconPackSchema, parseManifestJson } from '../../sdk/dist/schemas.js';
import { GUEST_UI_LOOK_CSS } from '../../sdk/dist/ui/index.js';

const TYPES = new Set(['.html', '.js', '.css', '.svg', '.json', '.png']);
const SIZE_MAX = 8 * 1024 * 1024;
const CONTRIBUTES = new Set(['panel', 'background', 'attach', 'page', 'statusSection', 'capabilities', 'actions', 'commands',
  'tools', 'providerLogos', 'iconPacks', 'fileEditors', 'blocks']);
const CAPABILITIES = new Set(['prompt', 'sessions', 'shells', 'microphone', 'conversation']);

const given = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null && value !== ''));
const some = (list) => (list?.length ? list : undefined);

function describe(root, c, version) {
  const attach = resolveAttachMode(c.attach);
  const page = resolvePageEntry(c);
  const status = resolveStatusSectionEntry(c);
  const section = status && c.statusSection !== true ? c.statusSection : {};
  const packs = (c.iconPacks ?? []).map((name) => {
    const pack = guestIconPackSchema.parse(JSON.parse(readFileSync(join(root, name), 'utf8')));
    const from = (images) => Object.fromEntries(Object.entries(images).map(([key, image]) => [key, posix.join(posix.dirname(name), image)]));
    return { ...pack, icons: from(pack.icons), ...(pack.details && { details: from(pack.details) }) };
  });
  const requested = requestedGuestCapabilities(c);
  return {
    id: c.panel.id, name: c.panel.name, icon: c.panel.icon, source: 'bundled', path: null,
    ...given({
      entry: c.panel.entry, entryDock: c.panel.dock, entrySize: c.panel.size, entryMobile: c.panel.entry && c.panel.mobile === true ? true : undefined,
      backgroundEntry: c.background?.entry, version, attach, attachEntry: attach === 'dialog' ? resolveAttachEntry(c) : undefined,
      pageEntry: page, pageTitle: page && c.page !== true ? c.page?.title : undefined, pageMobile: page && resolvePageMobile(c) ? true : undefined,
      statusEntry: status, statusTitle: section.title, statusHeight: section.height, statusDefaultExpanded: section.defaultExpanded,
      statusRequiresProject: section.requiresProject, actions: some(c.actions), commands: some(c.commands), blocks: some(c.blocks),
      fileEditors: some(c.fileEditors), tools: some(c.tools), providerLogos: c.providerLogos, iconPacks: some(packs),
    }),
    capabilities: { requested, granted: requested },
  };
}

function assets(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory()).map((entry) => {
    const file = join(entry.parentPath, entry.name);
    if (!entry.isFile()) throw new Error(`Unexpected built-in file: ${file}`);
    const path = file.slice(root.length + 1);
    if (!TYPES.has(extname(path).toLowerCase())) return null;
    const bytes = readFileSync(file);
    if (bytes.length > SIZE_MAX) throw new Error(`Built-in file is over 8 MiB: ${path}`);
    const asset = { path, digest: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
    if (extname(path).toLowerCase() !== '.html') return asset;
    const html = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return { ...asset, doctype: Buffer.byteLength(/^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? '') };
  }).filter(Boolean).sort((a, b) => (a.path < b.path ? -1 : 1));
}

export async function describeBuiltIns(bundle, version) {
  const { extensions } = await validateRegistry(bundle, version);
  if (!extensions.length) return { policy: '', head: '', tail: '', packages: [] };
  return {
    policy: guestFramePolicy('{source}'),
    head: '<meta name="color-scheme" content="light dark">',
    tail: `\n<style data-openchamber-guest-styles>${GUEST_SCROLLBAR_CSS}${GUEST_UI_LOOK_CSS}</style>\n<script data-openchamber-guest-scrollbar>${GUEST_SCROLLBAR_SCRIPT}</script>`,
    packages: extensions.map(({ id, directory }) => {
      const root = join(bundle, directory);
      const parsed = parseManifestJson(readFileSync(join(root, 'package.json'), 'utf8'), { hostVersion: version });
      const c = parsed.manifest.contributes;
      const refused = [
        ...Object.keys(c).filter((key) => c[key] !== undefined && !CONTRIBUTES.has(key)),
        ...requestedGuestCapabilities(c).filter((key) => !CAPABILITIES.has(key)),
        ...(resolveStatusSectionSource(c) ? ['statusSection.source'] : []),
        ...(guestToolLinkSettingIds(c.tools).length ? ['tools settings links'] : []),
      ];
      if (refused.length) throw new Error(`The native server cannot run built-in ${id} yet: ${[...new Set(refused)].join(', ')}`);
      const descriptor = describe(root, c, parsed.version);
      const frame = Boolean(descriptor.entry || descriptor.backgroundEntry || descriptor.pageEntry || descriptor.statusEntry
        || descriptor.fileEditors || descriptor.blocks);
      return { id, directory, frame, requested: descriptor.capabilities.requested, descriptor, assets: assets(root) };
    }),
  };
}

if (import.meta.main) {
  const [stage, guests, source] = process.argv.slice(2);
  const { version } = await Bun.file(new URL('../../../package.json', import.meta.url)).json();
  const outDir = join(resolve(stage), 'built-in-extensions');
  await buildBuiltInExtensions({ ...(source && { sourceRoot: source }), outDir });
  const image = await describeBuiltIns(outDir, version);
  if (image.packages.length && guests !== '0') throw new Error('Built-in extensions and reviewed guest packages cannot ship in one release yet');
  if (!image.packages.length) rmSync(outDir, { recursive: true });
  const bytes = Buffer.from(JSON.stringify(image)).toString('hex').replace(/../g, '\\x$&');
  writeFileSync(join(stage, 'include/oc_builtin.inc'), `[0] = "${bytes}",\n`);
  console.log(`Built-in registry: ${image.packages.length} extension(s)`);
}
