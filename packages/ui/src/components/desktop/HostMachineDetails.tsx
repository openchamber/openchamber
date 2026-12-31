import { MachineStateLine } from '@/components/machine-work/MachineStateLine';
import { machineActivity } from '@/hooks/useMachineList';
import type { Machine, MachineActivity } from '@/lib/locations/nodes-api';
import { cn } from '@/lib/utils';

export function HostMachineDetails({ machine, current, embedded, address, detail }: {
  machine: Machine | null;
  current: MachineActivity;
  embedded: boolean;
  address: string;
  detail: string;
}) {
  return <>
    <MachineStateLine activity={current ?? machineActivity(machine)} />
    <div dir="auto" title={embedded ? address : undefined} className={cn('typography-micro text-muted-foreground truncate', !embedded && 'font-mono')}>
      {embedded ? detail : address}
    </div>
  </>;
}
