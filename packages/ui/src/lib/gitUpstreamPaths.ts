import type { GitNetworkOperationRequest } from './api/types';
import { directoryKeyOn, locationOf, machinePathOf } from '@/lib/locations/location';

export const keyOnUpstreamOf = (directory: string, machinePath: string): string => directoryKeyOn(locationOf(directory), machinePath);

export const projectOverviewBody = (field: 'repo' | 'root' | 'worktrees', directories: readonly string[]): string => (
  JSON.stringify(field === 'root' ? { directories, fields: [field] } : { directories })
);

export const worktreeResultOnUpstreamOf = <Result extends { path: string }>(directory: string, result: Result): Result => (
  { ...result, path: keyOnUpstreamOf(directory, result.path) }
);

export const networkRequestOnServer = (request: GitNetworkOperationRequest): GitNetworkOperationRequest => (
  request.operation === 'clone'
    ? { ...request, destinationPath: machinePathOf(request.destinationPath) }
    : { ...request, directory: machinePathOf(request.directory) }
);

const operationRoutes = new Map<string, string>();

export const routeOfOperation = (operationId: string, directory?: string | null): string | null => {
  if (directory) operationRoutes.set(operationId, directory);
  return operationRoutes.get(operationId) ?? null;
};
