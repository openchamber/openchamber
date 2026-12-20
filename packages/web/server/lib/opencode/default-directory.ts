import { constants as fsConstants } from 'node:fs';
import { access, stat } from 'node:fs/promises';

import { directoryReachability } from '../directory-reachability/index.js';
import { isString } from '../shared/object-guards.js';
import { inspectRestoreTarget, type RestoreTargetContext, type RestoreTargetVerdict } from '../projects/restorable-workspace.js';

const REFRESH_COOLDOWN_MS = 5000;

export const readWarmupDirectories = async ({ readSettings, isTrusted, updateSettings, resolveDirectory, refuseDirectory, chatRoots }: {
  readSettings: () => Promise<{
    lastDirectory?: unknown;
    projects?: Array<{ path?: string; lastOpenedAt?: number } | null>;
  } | null>;
  isTrusted: (directory: string) => Promise<boolean>;
  updateSettings: (resolveChanges: (current: { lastDirectory?: unknown }) => { lastDirectory?: string }) => Promise<object>;
} & Omit<RestoreTargetContext, 'keptRoots'> & { chatRoots: string[] }) => {
  const settings = await readSettings().catch(() => null);
  if (!settings) return [];
  const projects = Array.isArray(settings.projects) ? [...settings.projects] : [];
  projects.sort((a, b) => (b?.lastOpenedAt ?? 0) - (a?.lastOpenedAt ?? 0));
  const projectPaths = projects.flatMap((project) => (isString(project?.path) && project.path ? [project.path] : []));
  const lastDirectory = isString(settings.lastDirectory) ? settings.lastDirectory : '';
  const verdict = lastDirectory
    ? await inspectRestoreTarget(lastDirectory, { resolveDirectory, refuseDirectory, keptRoots: [...projectPaths, ...chatRoots] })
      .catch((): RestoreTargetVerdict => 'unknown')
    : null;

  const directories = new Set<string>();
  if (verdict === 'restorable') directories.add(lastDirectory);
  for (const projectPath of projectPaths) {
    if (projectPath !== lastDirectory || verdict === 'restorable') directories.add(projectPath);
  }
  const existing = await Promise.all([...directories].map(async (directory) =>
    await isTrusted(directory).catch(() => false) && (await stat(directory).catch(() => null))?.isDirectory()
      ? directory : null));
  const warmable = existing.filter((directory) => directory !== null);

  if (verdict === 'stale') {
    let replacement = '';
    for (const candidate of warmable) {
      const candidateVerdict = await inspectRestoreTarget(candidate, { resolveDirectory, refuseDirectory, keptRoots: [...projectPaths, ...chatRoots] })
        .catch((): RestoreTargetVerdict => 'unknown');
      if (candidateVerdict === 'restorable' && await isUsableDirectory(candidate)) {
        replacement = candidate;
        break;
      }
    }
    if (replacement) {
      warmable.splice(warmable.indexOf(replacement), 1);
      warmable.unshift(replacement);
    }
    await updateSettings((current) => (current.lastDirectory === lastDirectory ? { lastDirectory: replacement } : {}))
      .catch((error: Error) => {
        console.warn('Failed to replace a saved directory that can no longer be restored:', error.message);
      });
  }
  return warmable;
};

export const isUsableDirectory = async (directory: string | null) => {
  if (!directory || await directoryReachability.check(directory) !== 'available') return false;
  try {
    if (!(await stat(directory)).isDirectory()) return false;
    await access(directory, fsConstants.R_OK | fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const usableDirectories = async (directories: Array<string | null>) => {
  if (!Array.isArray(directories)) return [];
  const checked = await Promise.all(directories.map(async (directory) => (await isUsableDirectory(directory) ? directory : null)));
  return checked.filter((directory) => directory !== null);
};

export const createDefaultDirectory = ({ getWarmupDirectories, noProjectDirectory, now }: {
  getWarmupDirectories: () => Promise<Array<string | null>>;
  noProjectDirectory: string | null;
  now: () => number;
}) => {
  let current: string | null = null;
  let warmed: string[] = [];
  let refreshing: Promise<void> | null = null;
  let refreshedAt = 0;
  let selection = 0;

  const refresh = () => {
    if (refreshing) return refreshing;
    const startedAt = selection;
    refreshing = (async () => {
      try {
        const usable = await usableDirectories(await getWarmupDirectories());
        if (selection !== startedAt) return;
        warmed = usable;
        if (usable[0]) current = usable[0];
      } catch {
        void 0;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  };

  return {
    get: async () => {
      const candidate = current;
      if (await isUsableDirectory(candidate)) return candidate;
      const alternate = (await usableDirectories(warmed))[0];
      if (alternate) {
        if (current === candidate) current = alternate;
        return alternate;
      }
      const checkedAt = now();
      if (!refreshing && checkedAt - refreshedAt >= REFRESH_COOLDOWN_MS) {
        refreshedAt = checkedAt;
        void refresh();
      }
      return await isUsableDirectory(noProjectDirectory) ? noProjectDirectory : null;
    },
    note: async (directory: string | null, isAllowed: (directory: string) => Promise<boolean> = async () => true) => {
      if (!directory) return;
      selection += 1;
      const own = selection;
      if (!await isAllowed(directory) || !await isUsableDirectory(directory) || selection !== own) return;
      current = directory;
      warmed = [directory, ...warmed.filter((entry) => entry !== directory)];
    },
    warm: async () => {
      const startedAt = selection;
      const directories = await getWarmupDirectories().catch(() => []);
      if (!Array.isArray(directories) || directories.length === 0) return [];
      const usable = await usableDirectories(directories);
      if (selection === startedAt) {
        warmed = usable;
        current = usable[0] ?? null;
      }
      return directories;
    },
  };
};
