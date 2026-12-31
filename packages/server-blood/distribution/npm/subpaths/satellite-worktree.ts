import { hostname } from 'node:os';
import { RESOLVED_WORKTREE_START_COMMIT } from './lib/git/service-contracts.js';
import { OpenChamberControlError } from './lib/openchamber-control/error.js';
import type * as API from '../contracts/lib/node-self/satellite.js';

let active: API.Satellites | null = null;
let creator: API.SatelliteWorktreeCreator | null = null;
export const shareWorktreeCreation: typeof API.shareWorktreeCreation = routes => {
  creator = routes?.createWorktree ?? null;
  return routes;
};
export const satelliteSessionDirectory: typeof API.satelliteSessionDirectory = async (directory, {
  satellites = active, create = creator, waitReady, startIn,
}) => {
  const checkout = await satellites?.startSessionIn(directory);
  if (!checkout?.source) return null;
  if (!create) throw new OpenChamberControlError('This machine cannot make worktrees yet; try again in a moment', 503);
  const { ref, commit } = checkout.source;
  const tree = await create(checkout.root, { mode: 'new', startRef: ref, [RESOLVED_WORKTREE_START_COMMIT]: commit });
  await waitReady(tree.path);
  return startIn(directory, tree.path);
};
export const setActiveSatellites: typeof API.setActiveSatellites = value => { active = value; };
export const satelliteWorktreeInput: typeof API.satelliteWorktreeInput = async (directory, input, { satellites = active, now = Date.now } = {}) => {
  const existing = input?.mode === 'existing';
  const checkout = await satellites?.startSessionIn(directory, input?.startRef, existing);
  if (!checkout || existing) return input;
  if (checkout.source) {
    const { ref, commit } = checkout.source;
    return { ...(input ?? { mode: 'new' as const, name: `work-${now().toString(36)}` }),
      startRef: ref, [RESOLVED_WORKTREE_START_COMMIT]: commit };
  }
  if (input?.startRef) throw new OpenChamberControlError(`Start ref is not available locally: ${input.startRef}`, 409);
  if (input?.branchName) throw new OpenChamberControlError(
    `${hostname()} hasn't fetched this project yet. Try again in a moment or start without choosing a branch.`, 409);
  return null;
};
