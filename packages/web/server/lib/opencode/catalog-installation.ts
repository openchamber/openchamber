import path from 'node:path';
import { readSkillInstallationId } from '../skills-catalog/installed-skill-files.js';
import type { InstalledSourceEntry } from '../skills-catalog/installed-sources.js';
import { parseSkillRepoSource } from '../skills-catalog/source.js';
import { getSkillDirAt } from './skills.js';
import { asNonEmptyString } from '../shared/guards.js';

export const validSkillFolder = (name: string) => name.length > 0 && path.basename(name) === name
  && name !== '.' && name !== '..' && !/[\\\0:]/.test(name);

export function checkedInstallationId(folder: string | null | undefined, expected: string | null) {
  const id = folder ? readSkillInstallationId(folder) : null;
  if (expected !== null && (!id || id !== expected)) throw new Error('The installed skill changed. Refresh the catalog.');
  return id;
}

export function catalogInstallation(records: InstalledSourceEntry[] | undefined, name: string, catalog: string, subpath: string, directory: string | null, discovered: boolean, repo: Extract<ReturnType<typeof parseSkillRepoSource>, { ok: true }>) {
  if (!validSkillFolder(name)) return { isInstalled: false };
  const candidates = records?.filter((entry) => {
    if (entry.sourceId !== catalog || entry.skillDir !== subpath) return false;
    const stored = parseSkillRepoSource(asNonEmptyString(entry.sourceRef));
    const host = repo.host?.toLowerCase();
    if (!stored.ok || stored.host?.toLowerCase() !== host || stored.ref !== repo.ref) return false;
    return host === 'github.com' ? stored.normalizedRepo.toLowerCase() === repo.normalizedRepo.toLowerCase()
      : stored.normalizedRepo === repo.normalizedRepo;
  }) ?? [];
  let unreadable = false;
  const matches = candidates.flatMap(({ scope, source, installationId, directory: checkout }) => {
    if (!installationId || (scope !== 'user' && scope !== 'project')) return [];
    if (source !== 'opencode' && source !== 'agents' && source !== 'claude') return [];
    if (scope === 'project' && (!directory || directory !== checkout)) return [];
    const folder = getSkillDirAt({ scope, source }, name, directory);
    try {
      return folder && readSkillInstallationId(folder) === installationId ? [{ scope, source, installationId }] : [];
    } catch {
      unreadable = true;
      return [];
    }
  });
  if (matches.length === 1 && !unreadable) return { isInstalled: true, ...matches[0] };
  const legacy = !records?.length || candidates.some((entry) => !entry.installationId);
  return { isInstalled: unreadable || matches.length > 0 || (discovered && legacy) };
}
