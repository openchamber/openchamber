import type { GitNetworkOperationRequest, GitWorktreeInfo } from './api/types';
import { directoryKeyOn, locationOf, machinePathOf } from '@/lib/locations/location';

type RepositoryOverview = { directory: string; root?: string | null; worktrees?: GitWorktreeInfo[] | null };

export const keyOnUpstreamOf = (directory: string, machinePath: string): string => directoryKeyOn(locationOf(directory), machinePath);

export const projectOverviewBody = (field: 'repo' | 'root' | 'worktrees', directories: readonly string[]): string => {
  const onServer = directories.map(machinePathOf);
  return JSON.stringify(field === 'root' ? { directories: onServer, fields: [field] } : { directories: onServer });
};

export const overviewOnUpstreamOf = <Overview extends RepositoryOverview>(directory: string, overview: Overview): Overview => {
  const keyed: Overview = { ...overview, directory: keyOnUpstreamOf(directory, overview.directory) };
  if (overview.root) keyed.root = keyOnUpstreamOf(directory, overview.root);
  if (overview.worktrees) keyed.worktrees = overview.worktrees.map((worktree) => ({ ...worktree, path: keyOnUpstreamOf(directory, worktree.path) }));
  return keyed;
};

export const worktreeResultOnUpstreamOf = <Result extends { path: string }>(directory: string, result: Result): Result => (
  { ...result, path: keyOnUpstreamOf(directory, result.path) }
);

export const networkRequestOnServer = (request: GitNetworkOperationRequest): GitNetworkOperationRequest => (
  request.operation === 'clone'
    ? { ...request, destinationPath: machinePathOf(request.destinationPath) }
    : { ...request, directory: machinePathOf(request.directory) }
);
