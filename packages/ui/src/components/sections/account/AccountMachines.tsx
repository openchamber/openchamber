import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { useAccountMachineConnect, type MachineConnectState } from '@/hooks/useAccountMachineConnect';
import { useAccountMachines } from '@/hooks/useAccountMachines';
import type { MachineConnector } from '@/lib/account/machineConnectFlow';
import { isConnectable, type AccountMachine } from '@/lib/account/machines';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { openExternalUrl } from '@/lib/url';
import { cn } from '@/lib/utils';

import { machineConnectProblemText } from './machineConnectProblem';

type T = ReturnType<typeof useI18n>['t'];

const SURFACE_ICONS = {
  desktop: 'macbook',
  server: 'server',
  mobile: 'smartphone',
  browser: 'global',
} satisfies Record<AccountMachine['surface'], IconName>;

const surfaceLabel = (t: T, surface: AccountMachine['surface']) => {
  switch (surface) {
    case 'desktop':
      return t('settings.account.machines.surface.desktop');
    case 'server':
      return t('settings.account.machines.surface.server');
    case 'mobile':
      return t('settings.account.machines.surface.mobile');
    case 'browser':
      return t('settings.account.machines.surface.browser');
  }
};

const platformLabel = (platform: string | null) => {
  switch (platform) {
    case 'macos':
      return 'macOS';
    case 'windows':
      return 'Windows';
    case 'linux':
      return 'Linux';
    case 'ios':
      return 'iOS';
    case 'android':
      return 'Android';
    default:
      return platform;
  }
};

const lastSeenLabel = (t: T, machine: AccountMachine) => {
  if (machine.online) return t('settings.account.machines.online');
  if (machine.lastSeenAt === null) return t('settings.account.machines.neverSeen');
  const minutes = Math.max(1, Math.round((Date.now() / 1000 - machine.lastSeenAt) / 60));
  const format = new Intl.RelativeTimeFormat(getCurrentIntlLocale(), { numeric: 'auto' });
  const time = minutes < 60 ? format.format(-minutes, 'minute') : minutes < 60 * 24 ? format.format(-Math.round(minutes / 60), 'hour') : format.format(-Math.round(minutes / 1440), 'day');
  return t('settings.account.machines.lastSeen', { time });
};

const relayLabel = (t: T, machine: AccountMachine) => {
  if (machine.relay === 'connected') return t('settings.account.machines.relay.connected');
  if (machine.relay === 'claimed') return t('settings.account.machines.relay.offline');
  return null;
};

const MachineRow: React.FC<{
  machine: AccountMachine;
  connectState: MachineConnectState;
  onConnect: ((machine: AccountMachine) => void) | null;
}> = ({ machine, connectState, onConnect }) => {
  const { t } = useI18n();
  const own = connectState?.machineId === machine.id ? connectState : null;
  const details = [surfaceLabel(t, machine.surface), platformLabel(machine.platform), machine.version, relayLabel(t, machine)].filter(Boolean);
  return (
    <div className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0 @xl:flex-row @xl:items-center @xl:gap-3" data-account-machine={machine.id}>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <Icon name={SURFACE_ICONS[machine.surface]} className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate typography-ui-label text-foreground">{machine.name}</span>
          {machine.current ? <span className="shrink-0 oc-tile-inset rounded-full px-1.5 typography-micro text-muted-foreground">{t('settings.account.machines.thisDevice')}</span> : null}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 ps-6 typography-meta text-muted-foreground">
          <span className={cn('inline-flex items-center gap-1', machine.online && 'text-foreground')}>
            <span className={cn('size-1.5 rounded-full', machine.online ? 'bg-[var(--status-success)]' : 'bg-[var(--surface-subtle)]')} aria-hidden="true" />
            {lastSeenLabel(t, machine)}
          </span>
          {details.map((detail) => (
            <React.Fragment key={detail}>
              <span aria-hidden="true">·</span>
              <span>{detail}</span>
            </React.Fragment>
          ))}
        </div>
        {own?.phase === 'approval' ? <p className="ps-6 typography-meta text-[var(--status-warning)]">{t('settings.account.machines.approvalNeeded')}</p> : null}
        {own?.phase === 'failed' ? <p className="ps-6 typography-meta text-[var(--status-warning)]">{machineConnectProblemText(t, own.problem, machine.name)}</p> : null}
        {machine.routeCheck === 'refused' && own?.phase !== 'failed' ? <p className="ps-6 typography-meta text-[var(--status-warning)]">{t('settings.account.machines.routeRefused', { machine: machine.name })}</p> : null}
      </div>
      {onConnect && isConnectable(machine) ? (
        <div className="ps-6 @xl:ps-0">
          <Button size="sm" variant="outline" disabled={connectState?.phase === 'connecting'} onClick={() => onConnect(machine)}>
            {own?.phase === 'connecting' ? t('settings.account.machines.connecting') : t('settings.account.machines.connect')}
          </Button>
        </div>
      ) : null}
    </div>
  );
};

export const AccountMachines: React.FC<{
  accountId: string;
  siteUrl: string;
  connector: MachineConnector | null;
  surfaces?: ReadonlyArray<AccountMachine['surface']>;
}> = ({ accountId, siteUrl, connector, surfaces }) => {
  const { t } = useI18n();
  const { state, reload } = useAccountMachines(accountId);
  const { connectState, connect } = useAccountMachineConnect(accountId, connector, reload);

  if (state.status === 'loading') return <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.machines.loading')}</p>;
  if (state.status === 'failed') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.machines.loadFailed')}</p>
        <Button size="sm" variant="ghost" onClick={reload}>{t('settings.account.machines.retry')}</Button>
      </div>
    );
  }
  const machines = surfaces ? state.machines.filter((machine) => surfaces.includes(machine.surface)) : state.machines;
  return (
    <div className="space-y-3">
      {machines.length === 0 ? (
        <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.machines.empty')}</p>
      ) : (
        <div className="divide-y divide-[var(--surface-subtle)]">
          {machines.map((machine) => (
            <MachineRow key={machine.id} machine={machine} connectState={connectState} onConnect={connector ? connect : null} />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={reload}>
          <Icon name="refresh" className="size-3.5" />
          {t('settings.account.machines.refresh')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void openExternalUrl(`${siteUrl}/account/`)}>
          {t('settings.account.machines.manageDevices')}
          <Icon name="external-link" className="size-3.5" />
        </Button>
      </div>
    </div>
  );
};
