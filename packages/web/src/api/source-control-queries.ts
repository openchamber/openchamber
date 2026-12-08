import type { SourceControlReadContext } from '@openchamber/ui/lib/api/types';
import { nodeIdOfLocation } from '@openchamber/ui/lib/locations/location';

export const machineScopeQuery = (directory?: string): URLSearchParams | undefined =>
  directory && nodeIdOfLocation(directory) ? new URLSearchParams({ directory }) : undefined;

export const boundReadQuery = (context: SourceControlReadContext): URLSearchParams => {
  const query = new URLSearchParams({
    directory: context.directory,
    repositoryId: context.repositoryId,
    accountId: context.accountId,
    bindingRevision: String(context.bindingRevision),
    primaryRemote: context.primaryRemote,
  });
  if (context.linked) query.set('linked', '1');
  return query;
};
