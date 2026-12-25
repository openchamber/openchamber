import { MachineIcon } from '@/components/icon/MachineIcon';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ContentState } from '@/components/ui/content-state';
import { useI18n } from '@/lib/i18n';
import { SettingsTargetSelection, type SettingsTargetArea } from '@/lib/settings/machine-target';
import { MachineUpdateCall } from '@/components/sections/machines/MachineUpdateAction';
import { SettingsProjectSelector } from './SettingsProjectSelector';

export type MachineUnavailableReason = 'offline' | 'outdated' | 'forbidden' | 'checkout' | 'failed';

const COPY = {
  offline: { title: 'settings.machineUnavailable.offline.title', description: 'settings.machineUnavailable.offline.description' },
  outdated: { title: 'settings.machineUnavailable.outdated.title', description: 'settings.machineUnavailable.outdated.description' },
  forbidden: { title: 'settings.machineUnavailable.forbidden.title', description: 'settings.machineUnavailable.forbidden.description' },
  checkout: { title: 'settings.machineUnavailable.checkout.title', description: 'settings.machineUnavailable.checkout.description' },
  failed: { title: 'settings.machineUnavailable.failed.title', description: 'settings.machineUnavailable.failed.description' },
} as const;

const USAGE_DESCRIPTION: Partial<Record<MachineUnavailableReason, 'settings.machineUnavailable.outdated.usageDescription' | 'settings.machineUnavailable.forbidden.usageDescription'>> = {
  outdated: 'settings.machineUnavailable.outdated.usageDescription',
  forbidden: 'settings.machineUnavailable.forbidden.usageDescription',
};

export function SettingsMachineUnavailable({ area, machine, name, reason, onRetry }: {
  area: SettingsTargetArea;
  machine: string | null;
  name: string;
  reason: MachineUnavailableReason;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const select = React.useContext(SettingsTargetSelection);
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto">
      {reason === 'checkout' && <SettingsProjectSelector className="w-56 max-w-full px-4 pt-3" />}
      <ContentState
        className="my-auto h-auto flex-none"
        icon={(
          <span className="flex size-12 items-center justify-center rounded-[var(--oc-radius-tile)] bg-foreground/[0.04] text-muted-foreground">
            <MachineIcon nodeId={machine} className="size-6" />
          </span>
        )}
        title={<span role="status" className="font-medium">{reason === 'checkout' && !machine ? t('settings.machineUnavailable.checkout.titleLocal') : t(COPY[reason].title, { machine: name })}</span>}
        description={t((area === 'usage' ? USAGE_DESCRIPTION[reason] : undefined) ?? COPY[reason].description, { machine: name })}
        actions={(
          <>
            {machine && (reason === 'outdated' || reason === 'offline') && <MachineUpdateCall machineId={machine} />}
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              <Icon name="refresh" className="size-4" />
              {t('settings.machineUnavailable.retry')}
            </Button>
            {machine && (
              <Button type="button" variant="ghost" size="sm" onClick={() => select?.(area, null, null)}>
                <Icon name="computer" className="size-4" />
                {t('settings.machineUnavailable.useThisComputer')}
              </Button>
            )}
          </>
        )}
      />
    </div>
  );
}
