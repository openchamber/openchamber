import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
type Contract = typeof import('../../../contracts/lib/git/planned-remotes.js');
export const authorityOf = binding<Contract['authorityOf']>('git.authority');
const key = binding<(authority: ReturnType<typeof authorityOf>) => string>('git.authorityKey');
const stale = binding<(value: unknown, thrown: boolean) => boolean>('git.staleHydration');
const revisions = new Map<string, { configRevision: string; step: number }>();
const pending = new Map<string, Promise<void>>();
let sequence = 0;

export const createWithPlannedRemote: Contract['createWithPlannedRemote'] = async ({
  directory, remote, serialize, readBinding, create,
}) => {
  const step = sequence;
  const initial = await readBinding(directory, serialize ? undefined : remote);
  if (!remote || !serialize || initial.repository.remotes.some(item => item.name === remote.name)) {
    return create({ authority: authorityOf(initial), step });
  }
  const id = initial.repository.repositoryId;
  const job = (pending.get(id) ?? Promise.resolve()).then(async () => {
    const start = sequence;
    const plan = await readBinding(directory, remote);
    const authority = authorityOf(plan);
    const live = await readBinding(directory);
    const before = authorityOf(live);
    const result = await create({ authority, step: start });
    const rest = plan.repository.remotes.filter(item => item.name !== remote.name);
    if (authority.configRevision !== before.configRevision && !live.repository.remotes.some(item => item.name === remote.name) &&
        isDeepStrictEqual(rest, live.repository.remotes) && before.bindingRevision === authority.bindingRevision) {
      revisions.set(key(before), { configRevision: authority.configRevision, step: ++sequence });
    }
    return result;
  });
  const tail = job.then(() => undefined, () => undefined);
  pending.set(id, tail);
  try { return await job; }
  finally { if (pending.get(id) === tail) pending.delete(id); }
};

export const hydrateFollowingPlannedRemotes: Contract['hydrateFollowingPlannedRemotes'] = async ({ authority, step }, hydrate) => {
  for (;;) {
    let result;
    let error;
    try {
      result = await hydrate(authority);
      if (!stale(result, false)) return result;
    } catch (cause) {
      if (!(cause instanceof Error) || !stale(cause, true)) throw cause;
      error = cause;
    }
    await pending.get(authority.repositoryId);
    const next = revisions.get(key(authority));
    if (!next || next.step <= step) {
      if (error) throw error;
      return result;
    }
    authority = { ...authority, configRevision: next.configRevision };
  }
};
