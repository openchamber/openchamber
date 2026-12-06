import type { AccountKeysRuntime, KeyState } from '@openchamber/account-core';

export type MembersChanged = (accountId: string, liveDeviceIds: ReadonlySet<string>) => void;

export const createLiveMembers = () => {
  const heads = new Map<string, string>();
  const live = new Map<string, ReadonlySet<string>>();
  const listeners = new Set<MembersChanged>();
  const states = new Map<string, KeyState>();

  const observe = async (keys: Pick<AccountKeysRuntime, 'members'>, accountIds: readonly string[]) => {
    for (const accountId of accountIds) {
      const members = await keys.members(accountId);
      if (!members) {
        heads.delete(accountId);
        live.delete(accountId);
        continue;
      }
      if (heads.get(accountId) === members.head.digest) continue;
      heads.set(accountId, members.head.digest);
      const ids = new Set(members.devices.filter((device) => !device.revoked).map((device) => device.id));
      live.set(accountId, ids);
      for (const listener of listeners) listener(accountId, ids);
    }
  };

  return {
    observe,
    noteStates: (accounts: readonly { accountId: string; keys: KeyState }[]) => {
      for (const entry of accounts) states.set(entry.accountId, entry.keys);
    },
    pending: (accountId: string) => !live.has(accountId) && [undefined, 'checking'].includes(states.get(accountId)),
    holds: (accountId: string, deviceId: string | null) => deviceId !== null && live.get(accountId)?.has(deviceId) === true,
    onChange: (listener: MembersChanged) => {
      listeners.add(listener);
      for (const [accountId, ids] of live) listener(accountId, ids);
      return () => { listeners.delete(listener); };
    },
  };
};

export type LiveMembers = ReturnType<typeof createLiveMembers>;
