import { binding } from '../../native.js';
import { forkRemoteName } from '../git/contributor-remote.js';
import { hasProperties } from '../shared/guards.js';
import { redactSensitiveText } from './url-redaction.js';
import type { ReadContextOptions, ChangeRequestWorktreeOptions, ChangeRequestHead } from '../../../contracts/lib/source-control/change-request-worktree.js';
export type { ReadContextOptions, ChangeRequestWorktreeOptions, ChangeRequestHead };
type Api = typeof import('../../../contracts/lib/source-control/change-request-worktree.js');
type Contexts = Awaited<ReturnType<ReturnType<Api['createReadContexts']>>>;
type HeadInput = Parameters<ChangeRequestWorktreeOptions['readChangeRequestHead']>[0];
type Identity = Parameters<ReadContextOptions['readCurrentAccountId']>[0];
type Read = Awaited<ReturnType<ReadContextOptions['readBinding']>>;
type Remote = Read['repository']['remotes'][number];
type Frame = { contexts: Contexts; remotes: Remote[] };
type Providers = ReadContextOptions['providers'];
type Auth = NonNullable<Awaited<ReturnType<Providers['implementation']>>>['auth'];
type Owner = { provider: string; auth: Auth; knownInstances: readonly string[];
  knownSshHosts: Awaited<ReturnType<NonNullable<Auth['listSshHosts']>>> };
const originFirst = (a: Remote, b: Remote) => a.name === 'origin' ? -1 : b.name === 'origin' ? 1 : 0;
const begin = binding<(directory: string, read: Read, order: typeof originFirst) => Frame>('forges.contexts');
const identify = binding<(frame: Frame, remote: Remote, owners: Owner[]) => Identity | null>('forges.identify');
const add = binding<(frame: Frame, id: Identity, account: string | null, remote: string) => void>('forges.context');
const select = binding<(contexts: Contexts, order: ReturnType<Providers['list']>) => Contexts[number]>('forges.select');
const result = binding<(input: HeadInput, head: ChangeRequestHead, fork: typeof forkRemoteName) =>
  Awaited<ReturnType<ReturnType<Api['createChangeRequestWorktreeSource']>>>>('forges.head');
export const createReadContexts: Api['createReadContexts'] = ({ readBinding, providers, readCurrentAccountId }) => async directory => {
  const frame = begin(directory, await readBinding(directory), originFirst);
  const owners: Owner[] = [];
  for (const descriptor of providers.list()) {
    try {
      const impl = await providers.implementation(descriptor.id);
      if (!(impl?.auth?.ownsHost instanceof Function)) continue;
      const { auth } = impl;
      const knownInstances = [...descriptor.instance.defaultInstances, ...await auth.listInstances?.() ?? []];
      const knownSshHosts = await auth.listSshHosts?.() ?? [];
      owners.push({ provider: descriptor.id, auth, knownInstances, knownSshHosts });
    } catch (error) {
      const message = hasProperties(error) ? error.message : undefined;
      console.warn(`Skipping ${descriptor.label} for a change request worktree:`, redactSensitiveText(message));
    }
  }
  for (const remote of frame.remotes) {
    const identity = identify(frame, remote, owners);
    if (identity) add(frame, identity, await readCurrentAccountId(identity), remote.name);
  }
  return frame.contexts;
};
export const createChangeRequestWorktreeSource: Api['createChangeRequestWorktreeSource'] = ({ readChangeRequestHead, ...options }) => {
  const read = createReadContexts(options);
  return async ({ directory, number }) => {
    const context = select(await read(directory), options.providers.list());
    const head = await readChangeRequestHead({ context, number });
    return result({ context, number }, head, forkRemoteName);
  };
};
