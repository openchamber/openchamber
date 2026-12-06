import React from 'react';
import { Button } from '@/components/ui/button';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import type { PendingPairingRecord, RemoteClientRecord } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { formatDateTimeForPreference } from '@/lib/timeFormat';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { deviceNamesOf } from './deviceNames';

const devicePlatformLabel = (platform?: string | null): string | null => {
  switch ((platform || '').toLowerCase()) {
    case 'ios': return 'iOS';
    case 'android': return 'Android';
    case 'macos':
    case 'darwin': return 'macOS';
    case 'windows':
    case 'win32': return 'Windows';
    case 'linux': return 'Linux';
    default: return null;
  }
};

const ONLINE_WINDOW_MS = 90_000;

const PendingDot: React.FC = () => {
  const blink = useWaitingBlink(true);
  return <span className={cn('size-1.5 shrink-0 rounded-full bg-[var(--status-warning)]', blink)} />;
};

interface ConnectedDevicesListProps {
  clients: RemoteClientRecord[];
  pending: PendingPairingRecord[];
  loading: boolean;
  onRevoke: (client: RemoteClientRecord) => void;
  onCancelPending: (id: string) => void;
  onClearRevoked: () => void;
}

export function ConnectedDevicesList({ clients, pending, loading, onRevoke, onCancelPending, onClearRevoked }: ConnectedDevicesListProps) {
  const { t } = useI18n();
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const names = deviceNamesOf(clients);
  const time = (value: number, withDay: boolean) => formatDateTimeForPreference(value, timeFormatPreference, withDay
    ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { hour: 'numeric', minute: '2-digit' });

  if (loading && clients.length === 0 && pending.length === 0) {
    return <p className="typography-meta text-muted-foreground">{t('settings.remoteInstances.clientAuth.state.loading')}</p>;
  }
  if (clients.length === 0 && pending.length === 0) {
    return <p className="typography-meta text-muted-foreground">{t('settings.remoteInstances.clientAuth.state.empty')}</p>;
  }
  return (
    <div className="space-y-2.5">
      {pending.map((entry) => (
        <div key={`pending-${entry.id}`} className="flex items-center justify-between gap-3 py-1.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <PendingDot />
              <p className="typography-ui-label text-foreground truncate">{entry.label || t('settings.remoteInstances.clientAuth.field.labelPlaceholder')}</p>
              {entry.usesRelay ? (
                <span className="typography-micro text-muted-foreground oc-tile-inset px-1 rounded shrink-0 leading-none pb-px">{t('settings.remoteInstances.clientAuth.state.viaRelay')}</span>
              ) : null}
            </div>
            <p className="typography-micro text-muted-foreground truncate">{t('settings.remoteInstances.clientAuth.state.pending')}</p>
          </div>
          <Button type="button" variant="ghost" size="xs" className="!font-normal" onClick={() => onCancelPending(entry.id)}>
            {t('settings.common.actions.cancel')}
          </Button>
        </div>
      ))}
      {clients.map((client) => {
        const isThisDevice = client.clientKind === 'desktop-local';
        const lastUsedMs = client.lastUsedAt ? Date.parse(client.lastUsedAt) : Number.NaN;
        const createdMs = Date.parse(client.createdAt);
        const isOnline = !client.revokedAt && (isThisDevice || (Number.isFinite(lastUsedMs) && Date.now() - lastUsedMs < ONLINE_WINDOW_MS));
        const name = names.get(client.id) ?? client.label;
        const isHub = client.clientKind === 'hub';
        const statusText = client.revokedAt
          ? isHub ? t('settings.machines.devices.hubRevoked', { name }) : t('settings.remoteInstances.clientAuth.state.revoked')
          : isOnline && Number.isFinite(createdMs)
            ? t('settings.machines.devices.usesSince', { time: time(createdMs, Date.now() - createdMs > 86_400_000) })
            : Number.isFinite(lastUsedMs)
              ? t('settings.remoteInstances.clientAuth.lastUsed', { date: time(lastUsedMs, true) })
              : t('settings.remoteInstances.clientAuth.neverUsed');
        const platform = devicePlatformLabel(client.devicePlatform);
        return (
          <div key={client.id} className="flex items-center justify-between gap-3 py-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className={cn('size-1.5 shrink-0 rounded-full', client.revokedAt ? 'bg-muted-foreground/20' : isOnline ? 'bg-[var(--status-success)]' : 'bg-muted-foreground/30')} />
              <p dir="auto" className="typography-ui-label text-foreground truncate">{name}</p>
              {isHub ? <span className="typography-micro text-muted-foreground shrink-0">· {t('settings.machines.devices.hubAccess')}</span> : null}
              {platform ? <span className="typography-micro text-muted-foreground oc-tile-inset px-1 rounded shrink-0 leading-none pb-px">{platform}</span> : null}
              {isThisDevice ? <span className="typography-micro text-muted-foreground oc-tile-inset px-1 rounded shrink-0 leading-none pb-px">{t('settings.remoteInstances.clientAuth.state.thisDevice')}</span> : null}
              <span className={cn('typography-micro truncate', isOnline ? 'text-[var(--status-success)]' : 'text-muted-foreground')}>{statusText}</span>
            </div>
            {client.revokedAt ? null : (
              <Button type="button" variant="ghost" size="xs" className="!font-normal shrink-0" onClick={() => onRevoke(client)}>
                {t('settings.machines.devices.revoke', { name })}
              </Button>
            )}
          </div>
        );
      })}
      {clients.some((client) => client.revokedAt) ? (
        <Button type="button" variant="ghost" size="xs" className="!font-normal" onClick={onClearRevoked}>
          {t('settings.remoteInstances.clientAuth.actions.clearRevoked')}
        </Button>
      ) : null}
    </div>
  );
}
