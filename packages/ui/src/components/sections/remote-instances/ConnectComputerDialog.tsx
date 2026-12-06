import React from 'react';
import QRCode from 'qrcode';
import { Icon } from '@/components/icon/Icon';
import { SettingsInlineLink } from '@/components/sections/classification/JevAccessNote';
import { SettingsGroupTitle, SettingsRadioGroup, SettingsRadioOption, SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { copyTextToClipboard } from '@/lib/clipboard';
import { buildPairingConnectionPayload, encodeCompactPairingConnectionPayload, encodePairingConnectionPayload, normalizePairingCandidate } from '@/lib/connectionPayload';
import { isDesktopLocalOriginActive, isDesktopShell } from '@/lib/desktop';
import type { ClientAuthAPI, PendingPairingRecord, RemoteClientRecord } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useUIStore } from '@/stores/useUIStore';
import { AddDeviceFallbackOption } from './AddDeviceFallbackOption';
import { hubPairingUrl, pairingTransportFor } from './pairingTransport';

type Transport = 'local' | 'lan' | 'relay';
type TransportOptions = { localUrl: string | null; lanUrl: string | null; relayAvailable: boolean };
type Result = { id: string; link: string; qr: string | null };

export function ConnectComputerDialog({ clientAuth, resolveTransports, clients, pending, onCreated, onClose }: {
  clientAuth: ClientAuthAPI;
  resolveTransports: () => Promise<TransportOptions>;
  clients: RemoteClientRecord[];
  pending: PendingPairingRecord[];
  onCreated: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const remoteMachines = useEnterprisePolicyStore((state) => state.remoteMachines);
  const lanBlocked = useEnterprisePolicyStore((state) => state.networkAccessBlocked);
  const [phoneMode, setPhoneMode] = React.useState(false);
  const phone = phoneMode || !remoteMachines;
  const [options, setOptions] = React.useState<TransportOptions | null>(null);
  const [transport, setTransport] = React.useState<Transport>('relay');
  const [fallback, setFallback] = React.useState(true);
  const [name, setName] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<Result | null>(null);
  const [copied, setCopied] = React.useState(false);
  const seenPending = React.useRef(false);
  const mounted = React.useRef(false);

  React.useEffect(() => {
    mounted.current = true;
    void Promise.all([resolveTransports(), useEnterprisePolicyStore.getState().load()]).then(([next]) => {
      if (!mounted.current) return;
      setOptions(next);
      setTransport(next.relayAvailable ? 'relay' : next.lanUrl ? 'lan' : 'local');
    });
    return () => { mounted.current = false; };
  }, [resolveTransports]);

  React.useEffect(() => {
    if (!result) return;
    if (clients.some((client) => client.pairingId === result.id && !client.revokedAt)) {
      toast.success(t('settings.remoteInstances.clientAuth.addDevice.connectedToast'));
      onClose();
    } else if (pending.some((entry) => entry.id === result.id)) {
      seenPending.current = true;
    } else if (seenPending.current) {
      onClose();
    }
  }, [clients, onClose, pending, result, t]);

  React.useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2_000);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!clientAuth.createPairingSession || !options || creating) return;
    setCreating(true);
    setError(null);
    try {
      const address = phone ? null : hubPairingUrl(options, getRuntimeApiBaseUrl() || window.location.origin);
      if (!phone && !address && !options.relayAvailable) {
        setError(t('settings.remoteInstances.clientAuth.addDevice.hubNeedsAddress'));
        return;
      }
      const { pairing, server } = await clientAuth.createPairingSession({
        label: name.trim() || undefined,
        allowedClientKinds: phone ? ['mobile', 'desktop'] : ['hub'],
        ...pairingTransportFor(options, phone ? transport : 'relay', phone ? fallback : false, address),
      });
      const payload = buildPairingConnectionPayload({
        pairingId: pairing.id,
        secret: pairing.secret,
        label: server.label,
        fingerprint: pairing.fingerprint ?? undefined,
        expiresAt: pairing.expiresAt,
        candidates: server.candidates.flatMap((candidate) => normalizePairingCandidate(candidate) ?? []),
      });
      const encoded = encodePairingConnectionPayload(payload);
      const qr = phone ? await QRCode.toDataURL(encodeCompactPairingConnectionPayload({ ...payload, fingerprint: undefined }), { width: 1024, margin: 4, errorCorrectionLevel: 'L' }) : null;
      if (mounted.current) {
        setResult({ id: pairing.id, link: phone ? encoded : `${encoded}&computer=1`, qr });
        onCreated();
      }
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (mounted.current) setCreating(false);
    }
  };

  const lanHint = (() => {
    if (!options || options.lanUrl || (isDesktopShell() && !isDesktopLocalOriginActive())) return t('settings.remoteInstances.clientAuth.addDevice.transport.lanHint');
    if (!isDesktopShell()) return t('settings.remoteInstances.clientAuth.addDevice.transport.lanUnavailableServerHint');
    if (lanBlocked) return t('settings.openchamber.desktopNetwork.field.enterpriseBlocked');
    return (
      <>
        {t('settings.remoteInstances.clientAuth.addDevice.transport.lanNeedsDesktopAccess')}{' '}
        <SettingsInlineLink onClick={() => {
          onClose();
          useUIStore.getState().openSettingsAt('general', 'sessions.desktop-ui-password');
        }}>{t('settings.remoteInstances.clientAuth.addDevice.transport.openNetworkSettings')}</SettingsInlineLink>
      </>
    );
  })();

  const transportLabel = t('settings.remoteInstances.clientAuth.addDevice.transportLabel');
  const canCreate = options && (!phone || (transport === 'local' ? options.localUrl : transport === 'lan' ? options.lanUrl : options.relayAvailable));
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !creating) onClose(); }}>
      <DialogContent className="h-[min(34rem,100%)]" showCloseButton={!creating}>
        <DialogHeader>
          <DialogTitle>{t(phone ? 'settings.remoteInstances.clientAuth.qrDialogTitle' : 'settings.remoteInstances.clientAuth.actions.addDevice')}</DialogTitle>
          <DialogDescription>{t(phone
            ? result ? 'settings.remoteInstances.clientAuth.qrScanHint' : 'settings.remoteInstances.clientAuth.addDevice.subtitle'
            : 'settings.remoteInstances.clientAuth.addDevice.hubCopy')}</DialogDescription>
        </DialogHeader>
        {!result ? (
          <form className="flex min-h-0 flex-1 flex-col gap-3" onSubmit={(event) => void submit(event)}>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-1">
              <SettingsStackedField label={<label htmlFor="pairing-device-name">{t(phone ? 'settings.remoteInstances.clientAuth.field.labelPlaceholder' : 'settings.machines.devices.computerName')}</label>}>
                <Input id="pairing-device-name" value={name} onChange={(event) => setName(event.target.value)} disabled={creating}
                  placeholder={t(phone ? 'settings.remoteInstances.clientAuth.field.labelPlaceholder' : 'settings.machines.devices.hubNamePlaceholder')} />
              </SettingsStackedField>
              {phone && (
                <>
                  <SettingsGroupTitle>{transportLabel}</SettingsGroupTitle>
                  <SettingsRadioGroup aria-label={transportLabel}>
                    {([
                      { key: 'relay', available: options?.relayAvailable, description: t('settings.remoteInstances.clientAuth.addDevice.transport.relayHint') },
                      { key: 'lan', available: options?.lanUrl, description: lanHint },
                      { key: 'local', available: options?.localUrl, description: t('settings.remoteInstances.clientAuth.addDevice.transport.localHint') },
                    ] as const).map(({ key, available, description }) => (
                      <SettingsRadioOption key={key} selected={transport === key} onSelect={() => setTransport(key)} disabled={!available || creating}
                        label={t(`settings.remoteInstances.clientAuth.addDevice.transport.${key}`)} description={description} />
                    ))}
                  </SettingsRadioGroup>
                  <AddDeviceFallbackOption transport={transport} hasLanUrl={Boolean(options?.lanUrl)} checked={fallback} onChange={setFallback} />
                </>
              )}
            </div>
            <div className="min-h-4 typography-meta text-destructive" role="status" dir="auto">{error}</div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {remoteMachines && (
                <Button type="button" variant="ghost" size="xs" disabled={creating} onClick={() => { setError(null); setPhoneMode(!phoneMode); }}>
                  {t(phone ? 'settings.remoteInstances.clientAuth.actions.addDevice' : 'settings.machines.devices.connectPhone')}
                </Button>
              )}
              <Button type="submit" size="xs" className="ms-auto" disabled={creating || !canCreate}>
                {t(phone ? 'settings.remoteInstances.clientAuth.addDevice.create' : 'settings.machines.devices.createLink')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            {result.qr && (
              <div className="flex min-h-0 flex-1 justify-center">
                <img src={result.qr} alt={t('settings.remoteInstances.clientAuth.qrAlt')} className="max-w-full rounded-md bg-white object-contain" />
              </div>
            )}
            <div className="oc-tile-inset flex items-center gap-2 rounded-md p-2">
              <code dir="ltr" className="min-w-0 flex-1 truncate typography-code text-muted-foreground">{result.link}</code>
              <Button type="button" variant="outline" size="xs" className="shrink-0" onClick={() => void copyTextToClipboard(result.link).then(({ ok }) => setCopied(ok))}>
                <Icon name={copied ? 'check' : 'file-copy'} className="size-3.5" />
                {t(copied ? 'settings.remoteInstances.clientAuth.actions.copied' : 'settings.machines.devices.copyLink')}
              </Button>
            </div>
            <Button type="button" size="xs" className="ms-auto mt-auto" onClick={onClose}>{t('settings.remoteInstances.clientAuth.addDevice.done')}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
