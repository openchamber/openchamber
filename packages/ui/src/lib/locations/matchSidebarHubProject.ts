import type { NodeMark } from './nodes-store';
import { normalizePath } from '../pathNormalization';

export const matchSidebarHubProject = (project: NodeMark['projects'][number], hubRoots: ReadonlySet<string>): string | null => {
  for (const directory of [project.hubProjectDirectory, ...project.hubProjectDirectories]) {
    const root = normalizePath(directory);
    if (root && hubRoots.has(root)) return root;
  }
  return null;
};
