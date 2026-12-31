import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/project-paths.js';

type Projects = Parameters<typeof API.projectPathInPrimaryCheckout>[2];
export const toPathKey: typeof API.toPathKey = path => String(path || '').replaceAll('\\', '/').replace(/\/+$/, '');
export const holdsPath = binding<typeof API.holdsPath>('core.projectContains');
const lookup = binding<(root: string, folder: string | null, projects: Projects, primary: boolean,
  normalize: typeof toPathKey) => string | null>('core.registeredProject');
export const projectPathInPrimaryCheckout: typeof API.projectPathInPrimaryCheckout = (root, folder, projects) =>
  lookup(root, folder, projects, true, toPathKey);
export const createRegisteredProjectLookup: typeof API.createRegisteredProjectLookup = git => async (directory, projects) => {
  const top = await git.resolveWorktreeTopLevel(directory).catch(() => null);
  const folder = top?.prefix === undefined ? null : toPathKey(top.prefix);
  const local = lookup(toPathKey(directory), folder, projects, false, toPathKey);
  if (local || folder === null) return local;
  const primary = await git.resolvePrimaryWorktreeRoot(directory).catch(() => null);
  return primary ? projectPathInPrimaryCheckout(toPathKey(primary.root), folder, projects) : null;
};
