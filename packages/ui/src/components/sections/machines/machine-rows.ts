import type { DesktopHost } from '@/lib/desktopHosts';
import type { Machine } from '@/lib/locations/nodes-api';

interface MachineListRow {
  key: string;
  machine: Machine | null;
  host: DesktopHost | null;
}

export const joinMachineRows = (machines: readonly Machine[], hosts: readonly DesktopHost[]): MachineListRow[] => {
  const byNode = new Map(hosts.flatMap((host) => (host.nodeId ? [[host.nodeId, host] as const] : [])));
  const joined = new Set<DesktopHost>();
  const rows = machines.map((machine): MachineListRow => {
    const host = byNode.get(machine.id) ?? null;
    if (host) joined.add(host);
    return { key: machine.id, machine, host };
  });
  return [...rows, ...hosts.filter((host) => !joined.has(host)).map((host): MachineListRow => ({ key: `host:${host.id}`, machine: null, host }))];
};
