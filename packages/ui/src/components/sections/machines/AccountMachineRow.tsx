import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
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

export interface AccountMachineLink {
  machine: Pick<AccountMachine, 'name' | 'serverId' | 'state' | 'error'>;
  busy?: boolean;
  onConnect?: () => void;
}

export function AccountMachineState({ machine }: AccountMachineLink) {
  const { t } = useI18n();
  if (machine.state === 'connected' || machine.state === 'not-a-server') return null;
  return (
    <span className="block truncate typography-meta text-muted-foreground" title={machine.error ?? undefined}>
      {t(STATE_KEY[machine.state])}
      {machine.error ? <span dir="auto"> · {machine.error}</span> : null}
    </span>
  );
}

export function AccountMachineConnect({ machine, busy, onConnect }: AccountMachineLink) {
  const { t } = useI18n();
  const canConnect = (machine.state === 'not-connected' || machine.state === 'failed' || machine.state === 'offline' || machine.state === 'removed') && machine.serverId !== null;
  if (!canConnect || !onConnect) return null;
  return (
    <Button size="sm" variant="outline" className="shrink-0" disabled={busy} aria-busy={busy} onClick={onConnect}>
      <ButtonFeedback state={busy ? 'pending' : null}>{t('machineWork.accountMachines.connect')}</ButtonFeedback>
    </Button>
  );
}

export function AccountMachineRow({ accountWindow, account, ...link }: AccountMachineLink & {
  accountWindow?: AccountWindowAction | null;
  account?: MachineAccount;
}) {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const { machine } = link;
  if (machine.state === 'connected' || machine.state === 'not-a-server') return null;
  return (
    <div className="oc-tile flex min-w-0 flex-col gap-3 rounded-[var(--oc-radius-tile)] p-3.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-h-7 min-w-0 items-center gap-1.5">
            <Icon name="machine" className="size-4 shrink-0 text-muted-foreground" />
            <span dir="auto" className="truncate typography-ui-label font-medium" title={machine.name}>{machine.name}</span>
            {machine.state === 'connecting' && <Spinner aria-hidden className="size-3.5" />}
          </div>
          <AccountMachineState {...link} />
          <span className="block typography-micro text-muted-foreground">{t('settings.machines.unknown')}</span>
          <AccountWindowNotice action={accountWindow} name={machine.name} />
        </div>
        <AccountMachineConnect {...link} />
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
