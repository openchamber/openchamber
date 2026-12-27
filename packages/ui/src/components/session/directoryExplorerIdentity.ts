import type { DirectoryIdentity } from '@/lib/opencode/client';
import { trimTrailingSeparators } from './directoryExplorerStart';

export type DirectoryIdentities = ReadonlyMap<string, DirectoryIdentity>;

export const normalizeDirectoryPath = (path: string | null | undefined): string | null => (
  path ? trimTrailingSeparators(path.trim().replace(/\\/g, '/')) || null : null
);

const sameSpelling = (left: string, right: string): boolean => left.toLowerCase() === right.toLowerCase();

export const findAddedProject = <Project extends { path: string }>(
  path: string,
  projects: readonly Project[],
  identities: DirectoryIdentities,
): Project | null => {
  const folder = normalizeDirectoryPath(path);
  if (!folder) return null;
  const known = identities.get(folder);
  const realPath = normalizeDirectoryPath(known?.realPath);
  const added = projects.map((project) => ({ project, path: normalizeDirectoryPath(project.path) }));
  const exact = added.find((entry) => entry.path === folder) ?? added.find((entry) => realPath !== null && entry.path === realPath);
  if (exact) return exact.project;
  return added.find((entry) => {
    if (entry.path === null) return false;
    const fileId = identities.get(entry.path)?.fileId;
    if (known?.fileId || fileId) return known?.fileId === fileId;
    return sameSpelling(entry.path, folder) || (realPath !== null && sameSpelling(entry.path, realPath));
  })?.project ?? null;
};

export const needsDirectoryIdentity = (path: string, projects: readonly { path: string }[], identities: DirectoryIdentities): boolean => {
  const folder = normalizeDirectoryPath(path);
  return folder !== null && !identities.has(folder) && projects.some((project) => {
    const added = normalizeDirectoryPath(project.path);
    return added !== null && added !== folder && sameSpelling(added, folder);
  });
};
