import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import type { AccountMachine } from '@/lib/locations/machine-work-api';
import { AccountWindowNotice } from './AccountWindowNotice';
import { MachineAccountMenuItems, MachineAccountNotice, type MachineAccount } from './MachineAccountFacts';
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
    <div className="oc-tile flex min-w-0 flex-col gap-3 rounded-xl p-3.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-h-7 min-w-0 items-center gap-1.5">
            <Icon name="server" className="size-4 shrink-0 text-muted-foreground" />
            <span dir="auto" className="truncate typography-ui-label font-medium" title={machine.name}>{machine.name}</span>
            {machine.state === 'connecting' && <Spinner aria-hidden className="size-3.5" />}
          </div>
          <span className="block truncate typography-meta text-muted-foreground" title={machine.error ?? undefined}>
            {t(STATE_KEY[machine.state])}
            {machine.error ? <span dir="auto"> · {machine.error}</span> : null}
          </span>
          <AccountWindowNotice action={accountWindow} name={machine.name} />
        </div>
        {canConnect && onConnect && (
          <Button size="xs" variant="outline" className="shrink-0 !font-normal" disabled={busy} onClick={onConnect}>
            {busy ? <Spinner aria-hidden className="size-3" /> : null}
            {t('machineWork.accountMachines.connect')}
          </Button>
        )}
        {(accountWindow || account) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size={isMobile ? 'icon' : 'xs'} variant="ghost" className="-me-1.5 shrink-0" aria-label={t('settings.machines.actions', { name: machine.name })}>
                <Icon name="more" className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {accountWindow && <DropdownMenuItem disabled={accountWindow.disabled} onClick={accountWindow.open}>{t('settings.machines.window.switch')}</DropdownMenuItem>}
              {accountWindow && account && <DropdownMenuSeparator />}
              <MachineAccountMenuItems account={account} />
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <MachineAccountNotice account={account} />
    </div>
  );
}
