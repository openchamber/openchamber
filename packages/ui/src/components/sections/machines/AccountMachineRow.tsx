import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import type { AccountMachine } from '@/lib/locations/machine-work-api';
import { AccountWindowNotice } from './AccountWindowNotice';
import { MachineAccountFacts, type MachineAccount } from './MachineAccountFacts';
import type { AccountWindowAction } from './useAccountWindows';

const STATE_KEY = {
  connecting: 'machineWork.accountMachines.connecting',
  'not-connected': 'machineWork.accountMachines.notConnected',
  offline: 'machineWork.accountMachines.notConnected',
  'needs-keys': 'machineWork.accountMachines.needsKeys',
  failed: 'machineWork.accountMachines.failed',
  removed: 'machineWork.accountMachines.removed',
  'no-route': 'machineWork.accountMachines.noRoute',
} as const;

export function AccountMachineRow({ machine, busy, onConnect, accountWindow, account }: {
  machine: Pick<AccountMachine, 'name' | 'serverId' | 'state' | 'error'>;
  busy?: boolean;
  onConnect?: () => void;
  accountWindow?: AccountWindowAction | null;
  account?: MachineAccount;
}) {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  if (machine.state === 'connected' || machine.state === 'not-a-server') return null;
  const canConnect = (machine.state === 'not-connected' || machine.state === 'failed' || machine.state === 'offline' || machine.state === 'removed') && machine.serverId !== null;
  return (
    <div>
      <div className="flex min-h-11 items-center gap-2 py-1.5">
        <Icon name="computer" className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <span dir="auto" className="block truncate typography-ui-label" title={machine.name}>{machine.name}</span>
          <span className="block truncate typography-meta text-muted-foreground" title={machine.error ?? undefined}>
            {t(STATE_KEY[machine.state])}
            {machine.error ? <span dir="auto"> · {machine.error}</span> : null}
          </span>
          <AccountWindowNotice action={accountWindow} name={machine.name} />
        </div>
        {machine.state === 'connecting' && <Spinner aria-hidden className="size-4" />}
        {canConnect && onConnect && (
          <Button size="xs" variant="ghost" disabled={busy} onClick={onConnect}>
            {busy ? <Spinner aria-hidden className="size-3" /> : null}
            {t('machineWork.accountMachines.connect')}
          </Button>
        )}
        {accountWindow && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size={isMobile ? 'icon' : 'xs'} variant="ghost" aria-label={t('settings.machines.actions', { name: machine.name })}>
                <Icon name="more" className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={accountWindow.disabled} onClick={accountWindow.open}>{t('settings.machines.window.switch')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {account && <div className="ps-6"><MachineAccountFacts account={account} /></div>}
    </div>
  );
}
