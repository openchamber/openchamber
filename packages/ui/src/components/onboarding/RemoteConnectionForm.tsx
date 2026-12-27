import { useState, useCallback, useEffect } from 'react';
import {
  desktopHostsGet,
  desktopHostsSet,
  desktopHostProbe,
  resolveDesktopHostUrl,
  importDesktopHostPairing,
  type DesktopHost,
  type HostProbeResult,
} from '@/lib/desktopHosts';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Banner } from '@/components/ui/banner';
import { StableLabel } from '@/components/ui/StableLabel';
import { Input } from '@/components/ui/input';
import { isDesktopShell, restartDesktopApp } from '@/lib/desktop';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { parsePairingConnectionPayload } from '@/lib/connectionPayload';
import { confirmConnectLinkHeaders, invalidConnectLinkKey } from '@/lib/connectLinkHeadersConfirm';

type ConnectionState = 'idle' | 'testing' | 'success' | 'error';

export interface RemoteConnectionFormProps {
  onBack: () => void;
  showBackButton?: boolean;
  initialUrl?: string;
  isRecoveryMode?: boolean;
  onSwitchToLocal?: () => void;
  showInstancePicker?: boolean;
}

type ProbeStatus = HostProbeResult['status'] | null;

function getProbeStatusMessageKey(status: ProbeStatus): I18nKey | null {
  switch (status) {
    case 'ok':
      return null;
    case 'auth':
      return 'onboarding.remoteConnection.probe.authMessage';
    case 'update-recommended':
      return 'onboarding.remoteConnection.probe.updateRecommendedMessage';
    case 'incompatible':
      return 'onboarding.remoteConnection.probe.incompatibleMessage';
    case 'wrong-service':
      return 'onboarding.remoteConnection.probe.wrongServiceMessage';
    case 'unreachable':
      return 'onboarding.remoteConnection.probe.unreachableMessage';
    default:
      return null;
  }
}

function isBlockingStatus(status: ProbeStatus): boolean {
  return status === 'wrong-service' || status === 'unreachable' || status === 'incompatible';
}

export function RemoteConnectionForm({
  onBack,
  showBackButton = true,
  initialUrl = '',
  isRecoveryMode = false,
  onSwitchToLocal,
  showInstancePicker = false,
}: RemoteConnectionFormProps) {
  const { t } = useI18n();
  const headersConfirm = useConfirmDialog();
  const [url, setUrl] = useState(initialUrl);
  const [label, setLabel] = useState('');
  const [state, setState] = useState<ConnectionState>('idle');
  const [connecting, setConnecting] = useState(false);
  const [probeResult, setProbeResult] = useState<HostProbeResult | null>(null);
  const [error, setError] = useState('');
  const [hosts, setHosts] = useState<DesktopHost[]>([]);
  const [view, setView] = useState<'instances' | 'add' | 'import'>(() => showInstancePicker ? 'instances' : 'add');
  const [connectLink, setConnectLink] = useState('');

  useEffect(() => {
    if (!showInstancePicker) return;
    void desktopHostsGet().then((config) => setHosts(config.hosts)).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
  }, [showInstancePicker]);

  const resolvedUrl = resolveDesktopHostUrl(url);
  const normalizedUrl = resolvedUrl?.persistedUrl ?? null;

  const handleUrlChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setUrl(e.target.value);
    setState('idle');
    setProbeResult(null);
    setError('');
  }, []);

  const handleLabelChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setLabel(e.target.value);
  }, []);

  const handleTest = useCallback(async () => {
    if (!normalizedUrl) return;

    setConnecting(false);
    setState('testing');
    setProbeResult(null);
    setError('');

    try {
      const result = await desktopHostProbe(normalizedUrl);
      setProbeResult(result);
      setState(result.status === 'ok' || result.status === 'update-recommended' ? 'success' : 'error');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('onboarding.remoteConnection.errors.connectionTestFailed'));
      setState('error');
    }
  }, [normalizedUrl, t]);

  const handleConnect = useCallback(async () => {
    if (!resolvedUrl) return;
    const targetUrl = resolvedUrl.persistedUrl;

    setConnecting(true);
    setState('testing');
    setProbeResult(null);
    setError('');

    try {
      const probe = await desktopHostProbe(targetUrl);
      setProbeResult(probe);

      if (isBlockingStatus(probe.status)) {
        setState('error');
        return;
      }

      const config = await desktopHostsGet();
      const existingHost = config.hosts.find(
        (h) => h.url === targetUrl
      );

      const hostId = existingHost ? existingHost.id : `host-${Date.now().toString(16)}`;

      const newHost = {
        ...existingHost,
        id: hostId,
        label: label.trim() || existingHost?.label || targetUrl,
        url: targetUrl,
        apiUrl: targetUrl,
      };

      const updatedHosts = existingHost
        ? config.hosts.map((h) => (h.id === hostId ? newHost : h))
        : [...config.hosts, newHost];

      await desktopHostsSet({
        hosts: updatedHosts,
        defaultHostId: hostId,
        initialHostChoiceCompleted: true,
      });

      if (resolvedUrl.redeemUrl) {
        window.location.assign(resolvedUrl.redeemUrl);
        return;
      }

      if (isDesktopShell()) {
        await restartDesktopApp();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('onboarding.remoteConnection.errors.failedToSaveConnection'));
      setState('error');
    }
  }, [resolvedUrl, label, t]);

  const selectHost = useCallback(async (hostId: string) => {
    const config = await desktopHostsGet();
    await desktopHostsSet({
      hosts: config.hosts,
      defaultHostId: hostId,
      initialHostChoiceCompleted: true,
    });
    await restartDesktopApp();
  }, []);

  const handleImport = useCallback(async () => {
    setError('');
    const payload = parsePairingConnectionPayload(connectLink);
    if (!payload) {
      setError(t(invalidConnectLinkKey(connectLink)));
      setState('error');
      return;
    }
    if (!await confirmConnectLinkHeaders(payload, headersConfirm.confirm, t)) return;
    setState('testing');
    try {
      const config = await desktopHostsGet();
      const imported = await importDesktopHostPairing(connectLink, config.hosts);
      await desktopHostsSet({
        hosts: imported.hosts,
        defaultHostId: imported.hostId,
        initialHostChoiceCompleted: true,
      });
      await restartDesktopApp();
    } catch (err) {
      setError(
        err instanceof Error && err.message === 'invalid-connect-link'
          ? t('settings.remoteInstances.direct.error.invalidConnectLink')
          : t('onboarding.remoteConnection.errors.failedToSaveConnection'),
      );
      setState('error');
    }
  }, [connectLink, headersConfirm.confirm, t]);

  const isTesting = state === 'testing';
  const canTest = normalizedUrl !== null && !isTesting;
  const canConnect = normalizedUrl !== null && !isTesting && !isBlockingStatus(probeResult?.status ?? null);

  const probeMessageKey = getProbeStatusMessageKey(probeResult?.status ?? null);
  const isSuccess = probeResult?.status === 'ok';
  const isUpdateRecommended = probeResult?.status === 'update-recommended';
  const isAuth = probeResult?.status === 'auth';
  const isBlocking = isBlockingStatus(probeResult?.status ?? null);

  if (showInstancePicker && view === 'instances') {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8">
        <div className="w-full max-w-md space-y-6">
          <div className="space-y-2 text-center">
            <h1 className="typography-ui-header text-xl font-semibold text-foreground">
              {t('desktopHostSwitcher.actions.switchInstance')}
            </h1>
            <p className="text-muted-foreground text-sm">{t('settings.remoteInstances.direct.description')}</p>
          </div>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="space-y-2">
            {hosts.length === 0 ? (
              <div className="py-4 text-center text-sm text-muted-foreground">
                {t('settings.remoteInstances.direct.state.empty')}
              </div>
            ) : hosts.map((host) => (
              <Button
                key={host.id}
                variant="outline"
                className="w-full justify-start"
                onClick={() => void selectHost(host.id)}
              >
                <span className="min-w-0 truncate">{host.label}</span>
              </Button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setView('import')}>
              {t('settings.remoteInstances.direct.import.action')}
            </Button>
            <Button className="flex-1" onClick={() => setView('add')}>
              {t('settings.remoteInstances.direct.actions.add')}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (showInstancePicker && view === 'import') {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8">
        <div className="w-full max-w-md space-y-6">
          <Button variant="ghost" onClick={() => setView('instances')} className="p-0">
            {t('onboarding.common.actions.back')}
          </Button>
          <div className="space-y-2 text-center">
            <h1 className="typography-ui-header text-xl font-semibold text-foreground">
              {t('settings.remoteInstances.direct.import.action')}
            </h1>
            <p className="text-muted-foreground text-sm">{t('settings.remoteInstances.direct.import.description')}</p>
          </div>
          <Input
            value={connectLink}
            onChange={(event) => setConnectLink(event.target.value)}
            placeholder={t('settings.remoteInstances.direct.import.placeholder')}
            disabled={isTesting}
            autoFocus
          />
          <Button onClick={() => void handleImport()} disabled={isTesting || !connectLink.trim()} aria-busy={isTesting}>
            <ButtonFeedback state={isTesting ? 'pending' : null}>{t('settings.remoteInstances.direct.import.action')}</ButtonFeedback>
          </Button>
          <div role="alert" className="min-h-16 text-sm text-[var(--error-text)]">{error}</div>
          {headersConfirm.dialog}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center h-full p-8">
      <div className="w-full max-w-md space-y-6">
        {(showBackButton || showInstancePicker) && (
          <div className="flex items-center">
            <Button variant="ghost" onClick={showInstancePicker ? () => setView('instances') : onBack} className="p-0">
              {t('onboarding.common.actions.back')}
            </Button>
          </div>
        )}

        <div className="space-y-2 text-center">
            <h1 className="typography-ui-header text-xl font-semibold text-foreground">
            {isRecoveryMode
              ? t('onboarding.remoteConnection.titleRecovery')
              : t('onboarding.remoteConnection.title')}
            </h1>
            <p className="text-muted-foreground text-sm">
              {t('onboarding.remoteConnection.description')}
            </p>
          </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="remote-url" className="text-sm text-foreground">
              {t('onboarding.remoteConnection.field.serverAddress')}
            </label>
            <Input
              id="remote-url"
              type="url"
              value={url}
              onChange={handleUrlChange}
              placeholder={t('onboarding.remoteConnection.field.serverAddressPlaceholder')}
              disabled={isTesting}
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="remote-label" className="text-sm text-foreground">
              {t('onboarding.remoteConnection.field.nameOptional')}
            </label>
            <Input
              id="remote-label"
              type="text"
              value={label}
              onChange={handleLabelChange}
              placeholder={t('onboarding.remoteConnection.field.namePlaceholder')}
              disabled={isTesting}
            />
          </div>
        </div>

        <div className="flex gap-3">
          <Button
            variant="outline"
            onClick={handleTest}
            disabled={!canTest}
          >
            <StableLabel
              value={t(isTesting && !connecting ? 'onboarding.remoteConnection.actions.testing' : 'onboarding.remoteConnection.actions.testConnection')}
              variants={[t('onboarding.remoteConnection.actions.testing'), t('onboarding.remoteConnection.actions.testConnection')]}
            />
          </Button>
          <Button
            onClick={handleConnect}
            disabled={!canConnect}
            aria-busy={isTesting && connecting}
          >
            <ButtonFeedback state={isTesting && connecting ? 'pending' : null}>{t('onboarding.remoteConnection.actions.connectAndRestart')}</ButtonFeedback>
          </Button>
        </div>

        <div className="min-h-44 space-y-3">
          <div role="status" className="space-y-3">
          {probeResult && isSuccess && (
            <Banner tone="success">{t('onboarding.remoteConnection.status.connectedSuccessfully', { latencyMs: probeResult.latencyMs })}</Banner>
          )}
          {probeResult && isAuth && <Banner tone="warning">{t('onboarding.remoteConnection.status.authWarning')}</Banner>}
          {isUpdateRecommended && probeMessageKey && <Banner tone="warning">{t(probeMessageKey)}</Banner>}
          {probeResult && isBlocking && (
            <Banner tone="error" title={t('onboarding.remoteConnection.status.connectionFailed')}>
              {probeMessageKey ? <p>{t(probeMessageKey)}</p> : null}
              <p className="mt-1">
                {probeResult.status === 'unreachable'
                  ? t('onboarding.remoteConnection.status.suggestionsUnreachable')
                  : t('onboarding.remoteConnection.status.suggestionsWrongService')}
              </p>
            </Banner>
          )}
          {error && <Banner tone="error">{error}</Banner>}
          </div>

          {isBlocking && (
            <div className="flex flex-col gap-2">
              <div className="text-xs text-muted-foreground text-center">{t('onboarding.remoteConnection.actions.whatToDo')}</div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={showInstancePicker && !isRecoveryMode ? () => setView('instances') : onBack}
                  className="flex-1"
                >
                  {t('onboarding.remoteConnection.actions.chooseDifferentServer')}
                </Button>
                {!isRecoveryMode && onSwitchToLocal && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onSwitchToLocal}
                    className="flex-1"
                  >
                    {t('onboarding.remoteConnection.actions.useLocalInstead')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
