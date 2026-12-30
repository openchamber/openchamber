import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { MachineIcon } from '@/components/icon/MachineIcon';
import { machineGlyphs, machineIcon, type MachineIconId } from '@/lib/locations/machine-icons';
import { getRuntimeSettingsMirrorStorageKey } from '@/lib/persistence';

export function DesktopHostLabel({ active, label, runtimeKey, icon }: {
  active: boolean;
  label: string;
  runtimeKey: string;
  icon: MachineIconId | undefined;
}) {
  const cached = React.useMemo(() => {
    if (active || icon) return icon;
    try {
      const raw = localStorage.getItem(getRuntimeSettingsMirrorStorageKey(runtimeKey));
      return raw ? machineIcon.safeParse(JSON.parse(raw)?.nodeIcon).data : undefined;
    } catch {
      return undefined;
    }
  }, [active, runtimeKey, icon]);
  return (
    <>
      {active ? <MachineIcon nodeId={null} className="size-3.5 shrink-0" />
        : <Icon name={machineGlyphs[cached ?? 'server']} className="size-3.5 shrink-0" />}
      <span dir="auto" title={label} className="typography-ui-label font-medium truncate text-inherit">{label}</span>
    </>
  );
}
