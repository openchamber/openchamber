import { normalizePath } from '@/lib/pathNormalization';

type LocalProject = { path: string };

let readLocalProjects: () => readonly LocalProject[] = () => [];

export const registerLocalProjects = (reader: () => readonly LocalProject[]): void => {
  readLocalProjects = reader;
};

export const localProjectRootOf = (target: string): string | null => {
  const normalized = normalizePath(target);
  if (!normalized) return null;
  let best: string | null = null;
  for (const project of readLocalProjects()) {
    const root = normalizePath(project.path);
    if (!root) continue;
    const holds = normalized === root || normalized.startsWith(root.endsWith('/') ? root : `${root}/`);
    if (holds && (best === null || root.length > best.length)) best = root;
  }
  return best;
};
