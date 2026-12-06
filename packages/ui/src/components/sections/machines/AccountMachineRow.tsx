import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import type { AccountMachine } from '@/lib/locations/machine-work-api';

const STATE_KEY = {
  connecting: 'machineWork.accountMachines.connecting',
  offline: 'machineWork.accountMachines.offline',
  'needs-keys': 'machineWork.accountMachines.needsKeys',
  failed: 'machineWork.accountMachines.failed',
  removed: 'machineWork.accountMachines.removed',
  'no-route': 'machineWork.accountMachines.noRoute',
} as const;

export function AccountMachineRow({ machine, busy, onConnect }: { machine: AccountMachine; busy: boolean; onConnect: () => void }) {
  const { t } = useI18n();
  if (machine.state === 'connected' || machine.state === 'not-a-server') return null;
  const canConnect = (machine.state === 'failed' || machine.state === 'offline' || machine.state === 'removed') && machine.serverId !== null;
  return (
    <div className="flex min-h-11 items-center gap-2 py-1.5">
      <Icon name="computer" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="flex items-center gap-2">
          <span dir="auto" className="truncate typography-ui-label" title={machine.name}>{machine.name}</span>
          <span className="shrink-0 rounded bg-[var(--surface-elevated)] px-1.5 typography-micro text-muted-foreground">{t('machineWork.accountMachines.badge')}</span>
        </span>
        <span className="block break-words typography-meta text-muted-foreground" title={machine.error ?? undefined}>
          {t(STATE_KEY[machine.state])}
          {machine.error ? <span dir="auto"> · {machine.error}</span> : null}
        </span>
      </span>
      {machine.state === 'connecting' && <Spinner aria-hidden className="size-4" />}
      {canConnect && (
        <Button size="xs" variant="ghost" disabled={busy} onClick={onConnect}>
          {busy ? <Spinner aria-hidden className="size-3" /> : null}
          {t('machineWork.accountMachines.connect')}
        </Button>
      )}
    </div>
  );
}
