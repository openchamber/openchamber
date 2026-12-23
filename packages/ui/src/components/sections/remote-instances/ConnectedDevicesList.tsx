import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { SettingsCheckboxRow } from '@/components/sections/shared/SettingsSection';
import { useId } from 'react';
import type { PendingPairingRecord, RemoteClientRecord } from '@/lib/api/types';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { formatDateTimeForPreference } from '@/lib/timeFormat';
import { useUIStore } from '@/stores/useUIStore';
import { allowHubAgents, type HubAgentsActions } from './hubAgents';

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

export function ConnectedDevicesList({ clients, pending, loading, onRevoke, agents, onCancelPending }: {
  clients: RemoteClientRecord[];
  pending: PendingPairingRecord[];
  loading: boolean;
  onRevoke: (client: RemoteClientRecord) => void;
  agents: HubAgentsActions;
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
    <ul className="oc-tile rounded-xl px-3.5 py-1">
      {rows.map((client) => {
        const name = client.authMethod === 'account-grant' ? client.deviceName || client.label : client.label;
        const hubs = active.filter((entry) => entry.agentsOff !== undefined && (entry.id === client.id || entry.issuedBy === client.id));
        const isComputer = client.clientKind === 'hub'
          || client.clientKind === 'desktop'
          || client.clientKind === 'desktop-local'
          || client.authMethod === 'desktop';
        const created = new Date(client.createdAt);
        const since = Number.isFinite(created.getTime()) && created.getTime() > 0
          ? created.toDateString() === now.toDateString()
            ? formatDateTimeForPreference(created.getTime(), timeFormatPreference, { hour: 'numeric', minute: '2-digit' })
            : new Intl.DateTimeFormat(getCurrentIntlLocale(), { dateStyle: 'medium' }).format(created)
          : null;
        return (
          <li key={client.id} className="py-1.5">
            <div className="flex min-h-8 items-center gap-2">
              <Icon name={isComputer ? 'machine' : 'smartphone'} className="size-4 shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span dir="auto" className="shrink-0 truncate typography-ui-label font-medium max-w-[60%]" title={name}>{name}</span>
                <span id={`${descriptionId}-${client.id}`} className="min-w-0 truncate typography-meta text-muted-foreground">
                  {t(accessMethod(client))}
                  {since && <> · {t('settings.machines.devices.usesSince', { time: since })}</>}
                </span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="-me-1.5 shrink-0 !font-normal text-muted-foreground hover:text-destructive"
                aria-label={t('settings.machines.devices.revoke', { name })}
                aria-describedby={`${descriptionId}-${client.id}`}
                onClick={() => onRevoke(client)}
              >
                {t('settings.remoteInstances.clientAuth.actions.revoke')}
              </Button>
            </div>
            {hubs.length > 0 ? (
              <SettingsCheckboxRow
                className="ms-6 pb-1"
                checked={hubs.every((hub) => !hub.agentsOff)}
                onChange={(allowed) => void allowHubAgents(hubs, allowed, agents)}
                label={t('settings.machines.devices.agents', { name })}
                ariaLabel={t('settings.machines.devices.agents', { name })}
                description={t('settings.machines.devices.agentsHint', { name })}
              />
            ) : null}
          </li>
        );
      })}
      {pending.map((entry) => (
        <li key={`pending-${entry.id}`} className="flex min-h-11 items-center gap-2 py-1.5">
          <Icon name="smartphone" className="size-4 shrink-0 text-muted-foreground" />
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            <span dir="auto" className="shrink-0 truncate typography-ui-label font-medium max-w-[60%]">{entry.label || t('settings.remoteInstances.clientAuth.field.labelPlaceholder')}</span>
            <span className="min-w-0 truncate typography-meta text-muted-foreground">{t('settings.remoteInstances.clientAuth.state.pending')}</span>
          </span>
          <Button type="button" variant="ghost" size="xs" className="-me-1.5 shrink-0 !font-normal text-muted-foreground hover:text-foreground" onClick={() => onCancelPending(entry.id)}>
            {t('settings.common.actions.cancel')}
          </Button>
        </li>
      ))}
    </ul>
  );
}
