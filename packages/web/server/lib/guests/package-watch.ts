import fs from 'node:fs/promises';
import path from 'node:path';

import { resolveAttachEntry, resolvePageEntry, resolveStatusSectionEntry } from '@openchamber/sdk';
import { parseManifestJson } from '@openchamber/sdk/schemas';

import { listRelativeGuestAssetHrefs, resolveGuestHtmlRelativePath } from './html-tokens.js';
import { readGuestIconPackManifest } from './package-assets.js';
import { createFolderChangeWatch } from '../fs/folder-change-watch.js';
import { hasErrorMessage } from './input-guards.js';

const POLL_MS = 500;
const SCRIPT_MODULE = /\.[cm]?js$/;

type FolderWatchOptions = Parameters<typeof createFolderChangeWatch>[0];
type PackageWatchOptions = {
  listFolderInstalls: () => Promise<string[]>;
  onChange: (root: string) => void;
  pollMs?: number;
  fsPromises?: typeof fs;
  fsWatch?: FolderWatchOptions['fsWatch'];
  timers?: FolderWatchOptions['timers'];
};

const serviceModules = async (root: string, folder: string, fs: typeof import('node:fs/promises')): Promise<string[]> => {
  const found = [];
  const entries = await fs.readdir(path.join(root, folder), { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const child = path.posix.join(folder, entry.name);
    if (entry.isDirectory()) found.push(...await serviceModules(root, child, fs));
    else if (SCRIPT_MODULE.test(entry.name)) found.push(child);
  }
  return found;
};

const loadedFiles = async (root: string, fs: typeof import('node:fs/promises')) => {
  const files = ['package.json'];
  const raw = await fs.readFile(path.join(root, 'package.json'), 'utf8').catch(() => null);
  const parsed = raw === null ? null : parseManifestJson(raw);
  if (!parsed?.ok) return files;
  const contributes = parsed.manifest.contributes;
  if (contributes.panel.icon.toLowerCase().endsWith('.svg')) files.push(contributes.panel.icon);
  files.push(...Object.values(contributes.providerLogos ?? {}));
  for (const manifestPath of contributes.iconPacks ?? []) {
    files.push(manifestPath);
    const pack = await readGuestIconPackManifest(root, manifestPath);
    if (pack) files.push(...Object.values(pack.icons), ...Object.values(pack.details ?? {}));
  }
  const pages = [
    contributes.panel.entry,
    contributes.background?.entry,
    resolveAttachEntry(contributes),
    resolvePageEntry(contributes),
    resolveStatusSectionEntry(contributes),
    ...(contributes.fileEditors ?? []).map((editor) => editor.entry),
    ...(contributes.blocks ?? []).map((block) => block.entry),
    ...(contributes.tools ?? []).flatMap((tool) => tool.frame ? [tool.frame.entry] : []),
  ].filter((page): page is string => !!page);
  for (const page of pages) {
    files.push(page);
    const html = await fs.readFile(path.join(root, page), 'utf8').catch(() => '');
    for (const href of listRelativeGuestAssetHrefs(html)) {
      const file = resolveGuestHtmlRelativePath(page, href);
      if (file) files.push(file);
    }
  }
  if (contributes.service?.entry) {
    files.push(contributes.service.entry, ...await serviceModules(root, path.posix.dirname(contributes.service.entry), fs));
  }
  return [...new Set(files)];
};

const fingerprint = async (root: string, fs: typeof import('node:fs/promises')) => {
  const files = await loadedFiles(root, fs);
  const stamps = await Promise.all(files.map((file) => fs.stat(path.join(root, file)).then(
    (stat) => `${stat.mtimeMs}:${stat.size}`,
    () => 'missing',
  )));
  return files.map((file, index) => `${file}=${stamps[index]}`).join('\n');
};

export const createGuestPackageWatch = ({ listFolderInstalls, onChange, pollMs = POLL_MS, fsPromises = fs, fsWatch, timers }: PackageWatchOptions) => {
  const watched = new Map<string, ReturnType<typeof createFolderChangeWatch>>();
  let syncing = Promise.resolve();
  let stopped = false;

  const apply = async () => {
    const roots = new Set(await listFolderInstalls());
    if (stopped) return;
    for (const [root, entry] of [...watched]) {
      if (roots.has(root)) continue;
      entry.stop();
      watched.delete(root);
    }
    for (const root of roots) {
      if (watched.has(root)) continue;
      if (stopped) return;
      const entry = createFolderChangeWatch({
        root, fingerprint: () => fingerprint(root, fsPromises), onChange: () => onChange(root),
        recursive: true, pollMs, fsWatch, timers,
      });
      watched.set(root, entry);
      await entry.ready;
    }
  };

  const sync = () => {
    syncing = syncing.then(apply).catch((error) => {
      console.warn('Failed to watch extension folders:', hasErrorMessage(error) ? error.message ?? error : error);
    });
    return syncing;
  };

  return {
    sync,
    stop: () => {
      stopped = true;
      for (const entry of watched.values()) entry.stop();
      watched.clear();
    },
  };
};
