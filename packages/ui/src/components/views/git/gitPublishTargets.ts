import type { GitPublishContext, GitPublishTargets } from '@/lib/boundGitNetworkOperation';
import { effectiveRepositoryBinding } from '@/lib/source-control/types';

/**
 * The remote an upstream branch belongs to. The longest matching name wins: with remotes `team`
 * and `team/fork`, `team/fork/main` tracks `team/fork`, not `team`.
 */
export const trackedRemote = <Remote extends { name: string }>(remotes: readonly Remote[], tracking: string): Remote | undefined => remotes
  .filter((remote) => tracking.startsWith(`${remote.name}/`))
  .reduce<Remote | undefined>((best, remote) => (!best || remote.name.length > best.name.length ? remote : best), undefined);

export const obviousPublishTargets = (context: GitPublishContext): GitPublishTargets | null => {
  const remotes = effectiveRepositoryBinding(context.bindingRead).remotes
    .filter((remote) => remote.readiness === 'ready' && remote.mode !== 'anonymous');
  const branch = context.status.current;
  const tracking = context.status.tracking ?? '';
  const tracked = trackedRemote(remotes, tracking);
  if (tracked) {
    const ref = `refs/heads/${tracking.slice(tracked.name.length + 1)}`;
    return context.action === 'sync'
      ? { push: { remoteName: tracked.name, ref }, fetch: { remoteName: tracked.name, ref } }
      : { push: { remoteName: tracked.name, ref } };
  }
  if (context.action !== 'push' || tracking) return null;
  const binding = effectiveRepositoryBinding(context.bindingRead);
  const own = remotes.filter((remote) => !remote.inherited);
  const home = remotes.find((remote) => remote.name === binding.providers[0]?.primaryRemote)
    ?? (own.length === 1 ? own[0] : null)
    ?? (remotes.length === 1 ? remotes[0] : null);
  return home ? { push: { remoteName: home.name, ref: `refs/heads/${branch}` } } : null;
};
