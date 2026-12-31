import { binding } from '../../native.js';
import { satelliteWorktreeInput } from '../../satellite-worktree.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/worktree-input.js';

const error = (message: string, status: number) => new OpenChamberControlError(message, status);
type Payload = Parameters<typeof API.resolvePullRequestInput>[0];
const parse = binding<{
  (fail: typeof error, payload: Parameters<typeof API.worktreeFields>[0], mode: 'fields'): ReturnType<typeof API.worktreeFields>;
  (fail: typeof error, payload: Payload, mode: 'pull'): ReturnType<typeof API.resolvePullRequestInput>;
  (fail: typeof error, payload: Payload, mode: 'tree'): Parameters<typeof satelliteWorktreeInput>[1];
}>('core.worktreeInput');
export const worktreeFields: typeof API.worktreeFields = payload => parse(error, payload, 'fields');
export const resolvePullRequestInput: typeof API.resolvePullRequestInput = payload => parse(error, payload, 'pull');
export const resolveWorktreeInputIn: typeof API.resolveWorktreeInputIn = async (payload, directory) =>
  satelliteWorktreeInput(directory, parse(error, payload, 'tree'));
export const assertExistingBranchAvailable: typeof API.assertExistingBranchAvailable = async (available, directory, branch) => {
  if (!await available(directory, branch)) {
    throw error(`Branch ${branch} is neither a local branch nor a fetched remote branch in this repository. Fetch it with a Git fetch operation (the Git panel's Fetch, or POST /api/git/network-operations), then retry`, 409);
  }
};
