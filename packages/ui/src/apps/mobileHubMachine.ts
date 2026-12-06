import { isConnectable, type AccountMachine } from '@/lib/account/machines';
import type { Machine } from '@/lib/locations/nodes-api';

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i;

export type PhoneConnectTarget = { kind: 'address'; url: string; label: string } | { kind: 'pairing'; label: string };

export const phoneConnectTarget = (machine: Machine): PhoneConnectTarget => {
  const url = machine.routes.flatMap((route) => {
    if (route.kind !== 'direct' || !route.url) return [];
    try {
      return LOOPBACK.test(new URL(route.url).hostname) ? [] : [route.url];
    } catch {
      return [];
    }
  })[0];
  return url ? { kind: 'address', url, label: machine.name } : { kind: 'pairing', label: machine.name };
};

type AccountEntry = { accountId: string; machine: AccountMachine };

export type PhoneMachineRow = {
  key: string;
  name: string;
  account: AccountEntry | null;
  connect: { via: 'account'; entry: AccountEntry } | { via: 'hub'; target: PhoneConnectTarget } | null;
};

export const isListedAccountMachine = (machine: AccountMachine): boolean =>
  !machine.current && (isConnectable(machine) || machine.routeCheck === 'refused');

export const phoneMachineRows = (
  accounts: ReadonlyArray<{ accountId: string; machines: readonly AccountMachine[] }>,
  hubMachines: readonly Machine[],
  savedIds: ReadonlySet<string>,
  failedAccountMachineId: string | null = null,
): PhoneMachineRow[] => {
  const rows = new Map<string, PhoneMachineRow>();
  for (const { accountId, machines } of accounts) {
    for (const machine of machines) {
      if (!isListedAccountMachine(machine) || savedIds.has(machine.instanceId ?? '') || savedIds.has(machine.serverId ?? '')) continue;
      const key = machine.serverId ?? `device:${machine.id}`;
      const entry = { accountId, machine };
      const connect = isConnectable(machine) && machine.routes.some((route) => route.kind === 'relay')
        ? { via: 'account', entry } as const
        : null;
      const listed = rows.get(key);
      if (listed && (listed.connect || !connect)) continue;
      rows.set(key, { key, name: machine.name, account: entry, connect });
    }
  }
  for (const machine of hubMachines) {
    if (!machine.serverId || savedIds.has(machine.serverId)) continue;
    const listed = rows.get(machine.serverId);
    if (listed?.connect && listed.account?.machine.id !== failedAccountMachineId) continue;
    const connect = { via: 'hub', target: phoneConnectTarget(machine) } as const;
    rows.set(machine.serverId, listed ? { ...listed, connect } : { key: machine.serverId, name: machine.name, account: null, connect });
  }
  return [...rows.values()];
};
