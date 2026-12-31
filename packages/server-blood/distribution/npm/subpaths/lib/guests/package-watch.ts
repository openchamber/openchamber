import fs from 'node:fs/promises';
import { join, posix } from 'node:path';
import { resolveAttachEntry, resolvePageEntry, resolveStatusSectionEntry } from '@openchamber/sdk';
import { parseManifestJson } from '@openchamber/sdk/schemas';
import { createFolderChangeWatch } from '../fs/folder-change-watch.js';
import { listRelativeGuestAssetHrefs, resolveGuestHtmlRelativePath } from './html-tokens.js';
import { readGuestIconPackManifest } from './package-assets.js';
import { hasErrorMessage } from './input-guards.js';
import type * as API from '../../../contracts/lib/guests/package-watch.js';

async function scripts(root: string, dir: string, files: Set<string>, io: typeof fs) {
  const entries = await io.readdir(join(root, dir), { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const name = posix.join(dir, entry.name);
    if (entry.isDirectory()) await scripts(root, name, files, io);
    else if (/\.[cm]?js$/.test(entry.name)) files.add(name);
  }
}
async function assets(root: string, io: typeof fs) {
  const files = new Set(['package.json']);
  const read = (file: string) => io.readFile(join(root, file), 'utf8').catch(() => '');
  const parsed = parseManifestJson(await read('package.json'));
  if (!parsed.ok) return files;
  const data = parsed.manifest.contributes;
  if (data.panel.icon.toLowerCase().endsWith('.svg')) files.add(data.panel.icon);
  for (const logo of Object.values(data.providerLogos ?? {})) files.add(logo);
  for (const path of data.iconPacks ?? []) {
    files.add(path);
    const pack = await readGuestIconPackManifest(root, path);
    if (pack) for (const image of [...Object.values(pack.icons), ...Object.values(pack.details ?? {})]) files.add(image);
  }
  const pages = [data.panel.entry, data.background?.entry, resolveAttachEntry(data), resolvePageEntry(data),
    resolveStatusSectionEntry(data), ...[...data.fileEditors ?? [], ...data.blocks ?? []].map(item => item.entry)];
  for (const page of pages) {
    if (!page) continue;
    files.add(page);
    for (const href of listRelativeGuestAssetHrefs(await read(page))) {
      const file = resolveGuestHtmlRelativePath(page, href);
      if (file) files.add(file);
    }
  }
  if (data.service?.entry) {
    files.add(data.service.entry);
    await scripts(root, posix.dirname(data.service.entry), files, io);
  }
  return files;
}
async function fingerprint(root: string, io: typeof fs) {
  const files = await assets(root, io);
  const values = await Promise.all([...files].map(async file => {
    const info = await io.stat(join(root, file)).catch(() => null);
    return `${file}=${info ? `${info.mtimeMs}:${info.size}` : 'missing'}`;
  }));
  return values.join('\n');
}
export const createGuestPackageWatch: typeof API.createGuestPackageWatch = ({
  listFolderInstalls, onChange, pollMs = 500, fsPromises = fs, fsWatch, timers,
}) => {
  const active = new Map<string, ReturnType<typeof createFolderChangeWatch>>();
  let pending = Promise.resolve();
  let stopped = false;
  async function reconcile() {
    const roots = new Set(await listFolderInstalls());
    if (stopped) return;
    for (const [root, watcher] of active) {
      if (roots.has(root)) continue;
      watcher.stop();
      active.delete(root);
    }
    for (const root of roots) {
      if (stopped) return;
      if (active.has(root)) continue;
      const watcher = createFolderChangeWatch({ root, recursive: true, pollMs, fsWatch, timers,
        fingerprint: () => fingerprint(root, fsPromises), onChange: () => onChange(root) });
      active.set(root, watcher);
      await watcher.ready;
    }
  }
  return {
    sync() {
      pending = pending.then(reconcile).catch(error => {
        console.warn('Failed to watch extension folders:', hasErrorMessage(error) ? error.message ?? error : error);
      });
      return pending;
    },
    stop() {
      stopped = true;
      for (const watcher of active.values()) watcher.stop();
      active.clear();
    },
  };
};
