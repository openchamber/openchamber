import type fs from 'node:fs/promises';
import type path from 'node:path';
import { resolvePublishTarget, type PublishTargetFs } from './settings-publication.js';
import { isAbandonedSettingsTempFile, SETTINGS_TEMP_FILE_GRACE_MS } from './settings-files.js';

export async function cleanupOrphanedSettingsTempFiles({
  fsPromises: files, path: paths, settingsFilePath, preferencesFilePath, now = Date.now(),
}: {
  fsPromises: Pick<typeof fs, 'readdir' | 'rm' | 'lstat'> & PublishTargetFs;
  path: Pick<typeof path, 'join' | 'basename' | 'dirname'>;
  settingsFilePath: string;
  preferencesFilePath: string;
  now?: number;
}) {
  const targets = new Map<string, Set<string>>();
  function remember(file: string) {
    const dir = paths.dirname(file);
    const names = targets.get(dir) ?? new Set<string>();
    targets.set(dir, names.add(paths.basename(file)));
  }
  for (const file of [settingsFilePath, preferencesFilePath]) {
    remember(file);
    try {
      remember(await resolvePublishTarget(file, files));
    } catch {
    }
  }
  await Promise.all(Array.from(targets, async ([dir, names]) => {
    const entries = await files.readdir(dir, { withFileTypes: true }).catch(() => []);
    await Promise.all(entries.map(async entry => {
      if (!entry.isFile() || entry.isSymbolicLink() || !isAbandonedSettingsTempFile(entry.name, now, [...names])) return;
      const file = paths.join(dir, entry.name);
      const current = await files.lstat(file).catch(() => undefined);
      if (!current?.isFile() || current.isSymbolicLink() || now - current.mtimeMs <= SETTINGS_TEMP_FILE_GRACE_MS) return;
      await files.rm(file, { force: true }).catch(() => undefined);
    }));
  }));
}
