import type { ProjectEntry } from '@/lib/api/types';

export const projectName = (project: ProjectEntry): string =>
  project.label?.trim() || project.path.split(/[\\/]/).filter(Boolean).at(-1) || project.path;
