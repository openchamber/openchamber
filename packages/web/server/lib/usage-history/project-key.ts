import path from 'path';
import { createProjectIdFromPath } from '../projects/project-id.js';

export const GLOBAL_PROJECT_KEY = 'global';

export const CHATS_PROJECT_KEY = 'chats';

const OPENCODE_GLOBAL_PROJECT_ID = 'global';

export interface UsageProjectSource {
  id: string;
  canonical: string;
}

const isInside = (child: string, root: string) => {
  const relative = path.relative(path.resolve(root), path.resolve(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

export const usageProjectKey = (
  project: UsageProjectSource,
  chatRoots: readonly string[],
  storageIdOf: (projectId: string) => string = (projectId) => projectId,
): string => {
  if (project.id === OPENCODE_GLOBAL_PROJECT_ID) return GLOBAL_PROJECT_KEY;
  if (chatRoots.some((root) => isInside(project.canonical, root))) return CHATS_PROJECT_KEY;
  const projectId = createProjectIdFromPath(project.canonical);
  return projectId ? storageIdOf(projectId) : GLOBAL_PROJECT_KEY;
};
