import path from 'node:path';
import { createProjectIdFromPath } from '../projects/project-id.js';
import { isMemoryText } from './contracts.js';
import type { createMemoryProjectResolver as Create } from '../../../contracts/lib/agent-memory/project-resolution.js';

function absolute(input?: string | null) {
  return isMemoryText(input) && input.trim() ? path.resolve(input.trim()) : '';
}
export const createMemoryProjectResolver: typeof Create = ({ listProjectPaths, resolvePrimaryWorktreeRoot, managedProjectRoots = [] }) => {
  const managed = managedProjectRoots.map(absolute).filter(Boolean);
  return async directory => {
    const target = absolute(directory);
    if (!target) return '';
    for (const root of managed) {
      const rel = path.relative(root, target);
      if (!rel.startsWith('..') && !path.isAbsolute(rel)) return createProjectIdFromPath(root);
    }
    let configured: string[];
    try { configured = (await listProjectPaths() ?? []).map(absolute); } catch { configured = []; }
    if (configured.includes(target)) return createProjectIdFromPath(target);
    let worktree: string;
    try { worktree = absolute((await resolvePrimaryWorktreeRoot(target))?.root); } catch { worktree = ''; }
    return createProjectIdFromPath(worktree || target);
  };
};
