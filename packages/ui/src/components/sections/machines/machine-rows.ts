import type { DesktopHost } from '@/lib/desktopHosts';
import type { Machine } from '@/lib/locations/nodes-api';

interface MachineListRow {
  key: string;
  machine: Machine | null;
  hosts: DesktopHost[];
  serverId: string | undefined;
}

const hostServerId = (host: DesktopHost) => host.serverId ?? host.relay?.serverId;

export const machineOfHost = (machines: readonly Machine[], host: DesktopHost): Machine | undefined => {
  const serverId = hostServerId(host);
  return machines.find((machine) => (serverId && machine.serverId ? machine.serverId === serverId : machine.id === host.nodeId));
};

export const joinMachineRows = (machines: readonly Machine[], hosts: readonly DesktopHost[], sameList: boolean): MachineListRow[] => {
  const groups = new Map<string, DesktopHost[]>();
  for (const host of hosts) {
    const key = machineOfHost(machines, host)?.id ?? hostServerId(host) ?? host.nodeId ?? host.id;
    groups.set(key, [...(groups.get(key) ?? []), host]);
  }
  const rows = machines.map((machine): MachineListRow => {
    const joined = groups.get(machine.id) ?? [];
    groups.delete(machine.id);
    return { key: machine.id, machine, hosts: joined, serverId: machine.serverId || undefined };
  });
  return [...rows, ...Array.from(groups.values(), (grouped): MachineListRow => {
    const [{ id, nodeId }] = grouped;
    return { key: sameList && nodeId ? nodeId : `host:${id}`, machine: null, hosts: grouped, serverId: hostServerId(grouped[0]) };
  })];
};
