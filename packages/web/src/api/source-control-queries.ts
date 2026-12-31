import type { ProviderReadsRefreshScope, SourceControlReadContext } from '@openchamber/ui/lib/api/types';
import { nodeIdOfLocation } from '@openchamber/ui/lib/locations/location';

export const machineScopeQuery = (directory?: string): URLSearchParams | undefined =>
  directory && nodeIdOfLocation(directory) ? new URLSearchParams({ directory }) : undefined;

export const capabilitiesQuery = (directory?: string, options?: { noDeviceGrant?: boolean }): URLSearchParams | undefined => {
  if (!options?.noDeviceGrant) return machineScopeQuery(directory);
  const query = machineScopeQuery(directory) ?? new URLSearchParams();
  query.set('noDeviceGrant', '1');
  return query;
};

export const providerReadsRefreshQuery = (scope: ProviderReadsRefreshScope): URLSearchParams => {
  const query = new URLSearchParams('item' in scope
    ? { scope: 'item', owner: scope.item.owner, repo: scope.item.repo, number: String(scope.item.number) }
    : { scope: 'lists' });
  for (const [key, value] of machineScopeQuery(scope.directory) ?? []) query.set(key, value);
  return query;
};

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
