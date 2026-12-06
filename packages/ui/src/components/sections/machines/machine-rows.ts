import type { DesktopHost } from '@/lib/desktopHosts';
import type { Machine } from '@/lib/locations/nodes-api';

interface MachineListRow {
  key: string;
  machine: Machine | null;
  hosts: DesktopHost[];
}

export const joinMachineRows = (machines: readonly Machine[], hosts: readonly DesktopHost[]): MachineListRow[] => {
  const groups = new Map<string, DesktopHost[]>();
  for (const host of hosts) {
    const key = host.nodeId ?? `host:${host.id}`;
    groups.set(key, [...(groups.get(key) ?? []), host]);
  }
  const rows = machines.map((machine): MachineListRow => {
    const joined = groups.get(machine.id) ?? [];
    groups.delete(machine.id);
    return { key: machine.id, machine, hosts: joined };
  });
  return [...rows, ...Array.from(groups, ([key, grouped]): MachineListRow => ({ key, machine: null, hosts: grouped }))];
};
