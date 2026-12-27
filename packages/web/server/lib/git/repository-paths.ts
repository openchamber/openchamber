import path from 'node:path';

export const toGitPath = (value: string) => (path.sep === '\\' ? value.replace(/\\/g, '/') : value);

export const isInsideOrSameDirectory = (root: string, target: string) => {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

export const LANDING_WORKTREE_PREFIX = 'openchamber-landing-';

export const isLandingWorktree = (worktree: string | undefined) => path.basename(worktree ?? '').startsWith(LANDING_WORKTREE_PREFIX);
