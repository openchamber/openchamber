import React from 'react';
import QRCode from 'qrcode';
import { Icon } from '@/components/icon/Icon';
import { SettingsInlineLink } from '@/components/sections/classification/JevAccessNote';
import { SettingsChipGroup, SettingsStackedField } from '@/components/sections/shared/SettingsSection';
import { SettingsStackedPanels } from '@/components/sections/shared/SettingsStackedPanels';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { copyTextToClipboard } from '@/lib/clipboard';
import { buildPairingConnectionPayload, encodeCompactPairingConnectionPayload, encodePairingConnectionPayload, normalizePairingCandidate } from '@/lib/connectionPayload';
import { isDesktopLocalOriginActive, isDesktopShell } from '@/lib/desktop';
import type { ClientAuthAPI } from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useUIStore } from '@/stores/useUIStore';
import { AddDeviceFallbackOption } from './AddDeviceFallbackOption';
import { hubPairingUrl, pairingTransportFor, type PairingTransportOptions } from './pairingTransport';

type Transport = 'local' | 'lan' | 'relay';
type Result = { link: string; qr: string | null };

export function ConnectComputerDialog({ clientAuth, options, startWithPhone, onCreated, onClose }: {
  clientAuth: ClientAuthAPI;
  options: PairingTransportOptions | null;
  startWithPhone?: boolean;
  onCreated: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const remoteMachines = useEnterprisePolicyStore((state) => state.remoteMachines);
  const lanBlocked = useEnterprisePolicyStore((state) => state.networkAccessBlocked);
  const [phoneMode, setPhoneMode] = React.useState(startWithPhone ?? false);
  const phone = phoneMode || !remoteMachines;
  const [selectedTransport, setTransport] = React.useState<Transport | null>(null);
  const transport = selectedTransport ?? (options?.relayAvailable ? 'relay' : options?.lanUrl ? 'lan' : 'local');
  const [fallback, setFallback] = React.useState(true);
  const [computerName, setComputerName] = React.useState('');
  const [phoneName, setPhoneName] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<Result | null>(null);
  const [copied, setCopied] = React.useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!clientAuth.createPairingSession || !options || creating) return;
    const isCurrentRuntime = captureRuntimeInstance();
    setCreating(true);
    setError(null);
    try {
      const address = phone ? null : hubPairingUrl(options, getRuntimeApiBaseUrl() || window.location.origin);
      if (!phone && !address && !options.relayAvailable) {
        setError(t('settings.remoteInstances.clientAuth.addDevice.hubNeedsAddress'));
        return;
      }
      const deviceName = (phone ? phoneName : computerName).trim() || undefined;
      const { pairing, server } = await clientAuth.createPairingSession({
        label: deviceName,
        clientName: phone ? undefined : deviceName,
        allowedClientKinds: phone ? ['mobile', 'desktop'] : ['hub'],
        ...pairingTransportFor(options, phone ? transport : 'relay', phone && fallback && options.relayAvailable, address),
      });
      const payload = buildPairingConnectionPayload({
        pairingId: pairing.id,
        secret: pairing.secret,
        label: server.label,
        ...(!phone && server.serverId && { serverId: server.serverId }),
        fingerprint: pairing.fingerprint ?? undefined,
        expiresAt: pairing.expiresAt,
        candidates: server.candidates.flatMap((candidate) => normalizePairingCandidate(candidate) ?? []),
      });
      const encoded = encodePairingConnectionPayload(payload);
      const qr = phone ? await QRCode.toDataURL(encodeCompactPairingConnectionPayload({ ...payload, fingerprint: undefined }), { width: 1024, margin: 4, errorCorrectionLevel: 'L' }) : null;
      if (isCurrentRuntime()) {
        setResult({ link: phone ? encoded : `${encoded}&computer=1`, qr });
        onCreated(pairing.id);
      }
    } catch (failure) {
      if (isCurrentRuntime()) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (isCurrentRuntime()) setCreating(false);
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
  const transports: Array<{ key: Transport; available: boolean; hint: React.ReactNode }> = [
    { key: 'relay', available: Boolean(options?.relayAvailable), hint: t('settings.remoteInstances.clientAuth.addDevice.transport.relayHint') },
    { key: 'lan', available: Boolean(options?.lanUrl), hint: t('settings.remoteInstances.clientAuth.addDevice.transport.lanHint') },
    { key: 'local', available: Boolean(options?.localUrl), hint: t('settings.remoteInstances.clientAuth.addDevice.transport.localHint') },
  ];
  const phoneDirections = t('settings.remoteInstances.clientAuth.addDevice.subtitle');
  const computerDirections = t('settings.machines.devices.computerDirections');
  const canCreate = options && (!phone || (transport === 'local' ? options.localUrl : transport === 'lan' ? options.lanUrl : options.relayAvailable));
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !creating) onClose(); }}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!creating}>
        <DialogHeader className="pe-6">
          <DialogTitle>{t(remoteMachines ? 'settings.machines.devices.connectComputer' : 'settings.machines.devices.connectPhoneAction')}</DialogTitle>
          <DialogDescription className={!result && remoteMachines ? 'sr-only' : undefined}>
            {phone ? result ? t('settings.remoteInstances.clientAuth.qrScanHint') : phoneDirections : computerDirections}
          </DialogDescription>
        </DialogHeader>
        {!result ? (
          <form className="space-y-4" onSubmit={(event) => void submit(event)}>
            {remoteMachines && (
              <SettingsChipGroup
                value={phone ? 'phone' : 'computer'}
                aria-label={t('settings.machines.devices.connectComputer')}
                options={[
                  { value: 'computer', label: t('settings.machines.devices.computerOption'), disabled: creating },
                  { value: 'phone', label: t('settings.machines.devices.connectPhone'), disabled: creating },
                ]}
                onChange={(value) => { setError(null); setPhoneMode(value === 'phone'); }}
              />
            )}
            <fieldset disabled={creating} className="min-w-0">
              <SettingsStackedPanels
                active={phone ? 'phone' : 'computer'}
                panels={[
                  ['computer', (
                    <div className="space-y-4">
                      <p className="typography-meta text-muted-foreground">{computerDirections}</p>
                      <SettingsStackedField controlClassName="max-w-none" label={<label htmlFor="pairing-computer-name">{t('settings.machines.devices.computerName')}</label>}>
                        <Input id="pairing-computer-name" value={computerName} onChange={(event) => setComputerName(event.target.value)} placeholder={t('settings.machines.devices.hubNamePlaceholder')} />
                      </SettingsStackedField>
                    </div>
                  )],
                  ['phone', (
                    <div className="space-y-4">
                      {remoteMachines && <p className="typography-meta text-muted-foreground">{phoneDirections}</p>}
                      <SettingsStackedField controlClassName="max-w-none" label={<label htmlFor="pairing-phone-name">{t('settings.machines.devices.phoneName')}</label>}>
                        <Input id="pairing-phone-name" value={phoneName} onChange={(event) => setPhoneName(event.target.value)} placeholder={t('settings.machines.devices.phoneNamePlaceholder')} />
                      </SettingsStackedField>
                      <SettingsStackedField label={transportLabel} info={options && !options.lanUrl ? lanHint : undefined} controlClassName="max-w-none flex-col items-stretch gap-2">
                        <SettingsChipGroup
                          className="self-start"
                          value={transport}
                          aria-label={transportLabel}
                          options={transports.map(({ key, available, hint }) => ({
                            value: key,
                            label: t(`settings.remoteInstances.clientAuth.addDevice.transport.${key}`),
                            disabled: !options || !available,
                            tooltip: available ? undefined : hint,
                          }))}
                          onChange={setTransport}
                        />
                        <SettingsStackedPanels
                          active={transport}
                          panels={transports.map(({ key, hint }) => [key, (
                            <div className="space-y-1">
                              <p className="typography-meta text-muted-foreground">{hint}</p>
                              {options?.lanUrl && options.relayAvailable && <AddDeviceFallbackOption transport={key} checked={fallback} onChange={setFallback} />}
                            </div>
                          )] as const)}
                        />
                      </SettingsStackedField>
                    </div>
                  )],
                ]}
              />
            </fieldset>
            <DialogFooter className="flex-row items-center justify-end">
              <div className="min-w-0 flex-1 typography-meta text-destructive" role="status" dir="auto">{error}</div>
              <Button type="submit" className="shrink-0" aria-busy={creating} disabled={creating || !canCreate}>
                <ButtonFeedback state={creating ? 'pending' : null}>{t(phone ? 'settings.remoteInstances.clientAuth.addDevice.create' : 'settings.machines.devices.createLink')}</ButtonFeedback>
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            {result.qr && (
              <div className="flex min-h-0 flex-1 justify-center">
                <img src={result.qr} alt={t('settings.remoteInstances.clientAuth.qrAlt')} className="w-64 max-w-full rounded-md bg-white object-contain" />
              </div>
            )}
            <div className="oc-tile-inset flex items-center gap-2 rounded-md p-2">
              <code dir="ltr" className="min-w-0 flex-1 truncate typography-code text-muted-foreground">{result.link}</code>
              <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={async () => {
                if (!(await copyTextToClipboard(result.link)).ok) return;
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2_000);
              }}>
                <ButtonFeedback state={copied ? 'success' : null}>
                  <Icon name="file-copy" className="size-3.5" />
                    {t('settings.machines.devices.copyLink')}
                </ButtonFeedback>
              </Button>
              <span role="status" className="sr-only">{copied ? t('settings.remoteInstances.clientAuth.actions.copied') : ''}</span>
            </div>
            <Button type="button" className="ms-auto mt-auto" onClick={onClose}>{t('settings.remoteInstances.clientAuth.addDevice.done')}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
