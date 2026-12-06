import { Button } from '@/components/ui/button';
import { useId } from 'react';
import type { PendingPairingRecord, RemoteClientRecord } from '@/lib/api/types';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { formatDateTimeForPreference } from '@/lib/timeFormat';
import { useUIStore } from '@/stores/useUIStore';

function accessMethod(client: RemoteClientRecord) {
  if (client.clientKind === 'desktop-local' || client.authMethod === 'desktop') return 'settings.machines.devices.byDesktop';
  switch (client.authMethod) {
    case 'pairing': return 'settings.machines.devices.byLink';
    case 'password': return 'settings.machines.devices.byPassword';
    case 'passkey': return 'settings.machines.devices.byPasskey';
    case 'account-grant': return 'settings.machines.devices.byAccount';
    case 'open': return 'settings.machines.devices.withoutPassword';
    default: return 'settings.machines.devices.unknownMethod';
  }
}

export function ConnectedDevicesList({ clients, pending, loading, onRevoke, onCancelPending }: {
  clients: RemoteClientRecord[];
  pending: PendingPairingRecord[];
  loading: boolean;
  onRevoke: (client: RemoteClientRecord) => void;
  onCancelPending: (id: string) => void;
}) {
  const { t } = useI18n();
  const descriptionId = useId();
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const now = new Date();
  const active = clients.filter((client) => !client.revokedAt && client.usable !== false
    && !(client.expiresAt && Date.parse(client.expiresAt) <= now.getTime()));
  const activeIds = new Set(active.map((client) => client.id));
  // A credential exchanged from a device's existing access is revoked with that device.
  const rows = active.filter((client) => !client.issuedBy || !activeIds.has(client.issuedBy));

  if (rows.length === 0 && pending.length === 0) {
    return <p className="typography-meta text-muted-foreground">{t(loading
      ? 'settings.remoteInstances.clientAuth.state.loading'
      : 'settings.remoteInstances.clientAuth.state.empty')}</p>;
  }

  return (
    <ul className="space-y-1">
      {rows.map((client) => {
        const name = client.authMethod === 'account-grant' ? client.deviceName || client.label : client.label;
        const created = new Date(client.createdAt);
        const since = Number.isFinite(created.getTime()) && created.getTime() > 0
          ? created.toDateString() === now.toDateString()
            ? formatDateTimeForPreference(created.getTime(), timeFormatPreference, { hour: 'numeric', minute: '2-digit' })
            : new Intl.DateTimeFormat(getCurrentIntlLocale(), { dateStyle: 'medium' }).format(created)
          : null;
        return (
          <li key={client.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 py-1.5">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span dir="auto" className="truncate typography-ui-label" title={name}>{name}</span>
              <span id={`${descriptionId}-${client.id}`} className="typography-meta text-muted-foreground">
                {t(accessMethod(client))}
                {since && <> · {t('settings.machines.devices.usesSince', { time: since })}</>}
              </span>
            </div>
            <Button type="button" variant="ghost" size="xs" className="!font-normal" aria-describedby={`${descriptionId}-${client.id}`} onClick={() => onRevoke(client)}>
              {t('settings.machines.devices.revoke', { name })}
            </Button>
          </li>
        );
      })}
      {pending.map((entry) => (
        <li key={`pending-${entry.id}`} className="flex min-h-11 items-center justify-between gap-3 py-1.5">
          <div className="min-w-0">
            <p dir="auto" className="truncate typography-ui-label">{entry.label || t('settings.remoteInstances.clientAuth.field.labelPlaceholder')}</p>
            <p className="typography-meta text-muted-foreground">{t('settings.remoteInstances.clientAuth.state.pending')}</p>
          </div>
          <Button type="button" variant="ghost" size="xs" className="!font-normal" onClick={() => onCancelPending(entry.id)}>
            {t('settings.common.actions.cancel')}
          </Button>
        </li>
      ))}
    </ul>
  );
}
