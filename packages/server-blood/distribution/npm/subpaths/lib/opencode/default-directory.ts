import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { binding } from '../../native.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { inspectRestoreTarget } from '../projects/restorable-workspace.js';
import type * as API from '../../../contracts/lib/opencode/default-directory.js';

interface Selection {
  current: string | null;
  warmed: string[];
  refreshing: Promise<void> | null;
  refreshedAt: number;
  selection: number;
}
const paths = binding<(projects: unknown[], last?: string, verdict?: string | null) => string[]>('core.warmPaths');
const select = binding<{
  (state: Selection, operation: 'refresh', now: number): boolean;
  (state: Selection, operation: 'alternate', value: string, previous: string | null): void;
  (state: Selection, operation: 'note', value: string, version: number): void;
  (state: Selection, operation: 'warm' | 'background', value: string[], version: number): void;
}>('core.directoryState');

export const isUsableDirectory: typeof API.isUsableDirectory = async directory => {
  if (!directory || await directoryReachability.check(directory) !== 'available') return false;
  try {
    if (!(await stat(directory)).isDirectory()) return false;
    await access(directory, constants.R_OK | constants.X_OK);
    return true;
  } catch { return false; }
};
async function usable(rows: (string | null)[]) {
  if (!Array.isArray(rows)) return [];
  const results = await Promise.all(rows.map(async path => await isUsableDirectory(path) ? path : null));
  return results.filter(path => path !== null);
}
export const readWarmupDirectories: typeof API.readWarmupDirectories = async api => {
  const settings = await api.readSettings().catch(() => null);
  if (!settings) return [];
  const projects = Array.isArray(settings.projects)
    ? settings.projects.toSorted((a, b) => (b?.lastOpenedAt ?? 0) - (a?.lastOpenedAt ?? 0)) : [];
  const last = typeof settings.lastDirectory === 'string' ? settings.lastDirectory : '';
  const roots = paths(projects);
  const inspect = (directory: string) => inspectRestoreTarget(directory, {
    resolveDirectory: api.resolveDirectory, refuseDirectory: api.refuseDirectory, keptRoots: [...roots, ...api.chatRoots],
  }).catch(() => 'unknown');
  const verdict = last ? await inspect(last) : null;
  const checked = await Promise.all(paths(projects, last, verdict).map(async directory => {
    if (!await api.isTrusted(directory).catch(() => false)) return null;
    return (await stat(directory).catch(() => null))?.isDirectory() ? directory : null;
  }));
  const warm = checked.filter(path => path !== null);
  if (verdict === 'stale') {
    let replacement = '';
    for (const candidate of warm) {
      if (await inspect(candidate) === 'restorable' && await isUsableDirectory(candidate)) {
        replacement = candidate;
        warm.splice(warm.indexOf(candidate), 1);
        warm.unshift(candidate);
        break;
      }
    }
    await api.updateSettings(current => current.lastDirectory === last ? { lastDirectory: replacement } : {})
      .catch(error => console.warn('Failed to replace a saved directory that can no longer be restored:', error.message));
  }
  return warm;
};
export const createDefaultDirectory: typeof API.createDefaultDirectory = ({ getWarmupDirectories, noProjectDirectory, now }) => {
  const state: Selection = { current: null, warmed: [], refreshing: null, refreshedAt: 0, selection: 0 };
  async function refresh(version: number) {
    select(state, 'background', await usable(await getWarmupDirectories()), version);
  }
  return {
    async get() {
      const current = state.current;
      if (await isUsableDirectory(current)) return current;
      const [alternate] = await usable(state.warmed);
      if (alternate) {
        select(state, 'alternate', alternate, current);
        return alternate;
      }
      if (select(state, 'refresh', now())) {
        state.refreshing = refresh(state.selection).catch(() => undefined).finally(() => { state.refreshing = null; });
      }
      return await isUsableDirectory(noProjectDirectory) ? noProjectDirectory : null;
    },
    async note(directory, allowed = async () => true) {
      if (!directory) return;
      const version = ++state.selection;
      if (await allowed(directory) && await isUsableDirectory(directory)) select(state, 'note', directory, version);
    },
    async warm() {
      const version = state.selection;
      const rows = await getWarmupDirectories().catch(() => []);
      if (!Array.isArray(rows) || !rows.length) return [];
      select(state, 'warm', await usable(rows), version);
      return rows;
    },
  };
};
