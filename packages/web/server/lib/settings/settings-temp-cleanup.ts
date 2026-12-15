import type fsModule from 'node:fs/promises';
import type pathModule from 'node:path';
import { isAbandonedSettingsTempFile, SETTINGS_TEMP_FILE_GRACE_MS } from './settings-files.js';
import { resolvePublishTarget, type PublishTargetFs } from './settings-publication.js';

type TempCleanupFs = Pick<typeof fsModule, 'readdir' | 'rm' | 'lstat'> & PublishTargetFs;

export const cleanupOrphanedSettingsTempFiles = async ({
  fsPromises,
  path,
  settingsFilePath,
  preferencesFilePath,
  now = Date.now(),
  isProcessAlive,
}: {
  fsPromises: TempCleanupFs;
  path: Pick<typeof pathModule, 'dirname' | 'join' | 'basename'>;
  settingsFilePath: string;
  preferencesFilePath: string;
  now?: number;
  isProcessAlive?: (pid: number) => boolean;
}) => {
  const pairs = new Map<string, Set<string>>();
  const addPair = (directory: string, basename: string) => {
    const basenames = pairs.get(directory) ?? new Set<string>();
    basenames.add(basename);
    pairs.set(directory, basenames);
  };
  for (const filePath of [settingsFilePath, preferencesFilePath]) {
    addPair(path.dirname(filePath), path.basename(filePath));
    try {
      const targetPath = await resolvePublishTarget(filePath, fsPromises);
      addPair(path.dirname(targetPath), path.basename(targetPath));
    } catch {
      continue;
    }
  }
  await Promise.all(Array.from(pairs, async ([directory, basenames]) => {
    try {
      const entries = await fsPromises.readdir(directory, { withFileTypes: true });
      await Promise.all(entries.map(async (entry) => {
        if (!entry.isFile() || entry.isSymbolicLink()) return;
        if (!isAbandonedSettingsTempFile(entry.name, now, [...basenames], isProcessAlive)) return;
        const filePath = path.join(directory, entry.name);
        let stat;
        try {
          stat = await fsPromises.lstat(filePath);
        } catch {
          return;
        }
        if (!stat.isFile() || stat.isSymbolicLink()) return;
        if (now - stat.mtimeMs <= SETTINGS_TEMP_FILE_GRACE_MS) return;
        await fsPromises.rm(filePath, { force: true }).catch(() => {});
      }));
    } catch {
      return;
    }
  }));
};
