import type { AccountKeysRuntime, AccountMembers, KeyState } from '@openchamber/account-core';
import { binding } from '../../native.js';

type Listener = (id: string, devices: ReadonlySet<string>) => void;
type Membership = Map<string, ReadonlySet<string>>;
const observe = binding<(heads: Map<string, string>, live: Membership, account: string, members: AccountMembers | null) =>
  ReadonlySet<string> | undefined>('core.observeMembers');
const pending = binding<(known: boolean, state?: KeyState) => boolean>('core.pendingMember');

export function createLiveMembers() {
  const live: Membership = new Map();
  const heads = new Map<string, string>();
  const states = new Map<string, KeyState>();
  const listeners = new Set<Listener>();
  return {
    async observe(keys: Pick<AccountKeysRuntime, 'members'>, accounts: readonly string[]) {
      for (const id of accounts) {
        const devices = observe(heads, live, id, await keys.members(id));
        if (devices) for (const listener of listeners) listener(id, devices);
      }
    },
    noteStates(entries: readonly { accountId: string; keys: KeyState }[]) {
      for (const { accountId, keys } of entries) states.set(accountId, keys);
    },
    pending: (id: string) => pending(live.has(id), states.get(id)),
    holds: (id: string, device: string | null) => device !== null && live.get(id)?.has(device) === true,
    onChange(listener: Listener) {
      listeners.add(listener);
      for (const [id, devices] of live) listener(id, devices);
      return () => { listeners.delete(listener); };
    },
  };
}
