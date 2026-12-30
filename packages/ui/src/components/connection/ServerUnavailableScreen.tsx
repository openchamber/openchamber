import React from 'react';
import { createPortal } from 'react-dom';
import { AuthShell } from '@/components/auth/SessionAuthGate';
import { isCapacitorMobileApp } from '@/apps/mobileNativeChrome';
import { DesktopHostSwitcherInline } from '@/components/desktop/DesktopHostSwitcherInline';
import { toast } from '@/components/ui';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useTransientFlag } from '@/hooks/useTransientFlag';
import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import { OverlayContainerContext } from '@/components/ui/overlay-container';
import type { RuntimeAPIs } from '@/lib/api/types';
import { copyTextToClipboard } from '@/lib/clipboard';
import { isDesktopLocalOriginActive, isDesktopShell, isVSCodeRuntime, restartDesktopApp } from '@/lib/desktop';
import { buildDiagnosticLog } from '@/lib/diagnostics/export';
import { useI18n } from '@/lib/i18n';
import { restartOpenCodeWithFeedback } from '@/lib/restartOpenCode';
import { checkServerAvailability, useServerAvailabilityStore, type ServerUnavailability } from '@/lib/serverAvailability';
import { MOBILE_DISCONNECTED_RUNTIME_KEY, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useConnectionNoticeHost, useReachedCurrentServer } from './connectionRecovery';

type RestartAction = 'opencode' | 'app' | null;
type RecoverySettings = Pick<RuntimeAPIs['settings'], 'restartOpenCode'>;

const leaveForServerList = async () => {
  const { suppressAutoConnectUntilManualConnect } = await import('@/apps/mobileConnections');
  suppressAutoConnectUntilManualConnect();
  switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: MOBILE_DISCONNECTED_RUNTIME_KEY });
};

export const ServerListButton: React.FC<{ size?: 'sm' }> = ({ size }) => {
  const { t } = useI18n();
  if (!isCapacitorMobileApp()) return null;
  return (
    <Button type="button" size={size} variant="outline" onClick={() => void leaveForServerList()}>
      {t('mobile.connect.cancelPassword')}
    </Button>
  );
};

const restartActionFor = (unavailable: ServerUnavailability): RestartAction => {
  if (isVSCodeRuntime() || unavailable === 'opencode') return 'opencode';
  return isDesktopLocalOriginActive() ? 'app' : null;
};

export const ServerUnavailableScreen: React.FC<{ apis: { settings: RecoverySettings }; reprobe?: () => Promise<void>; warmOnly?: boolean }> = ({ apis, reprobe, warmOnly }) => {
  const { t } = useI18n();
  const unavailable = useServerAvailabilityStore((state) => state.unavailable);
  const [overlays, setOverlays] = React.useState<HTMLDivElement | null>(null);
  const warm = useReachedCurrentServer();
  const host = useConnectionNoticeHost();
  const title = t(unavailable === 'opencode' ? 'connection.unavailable.opencode.title' : 'connection.unavailable.server.title');
  const warmMessage = warm && unavailable ? `${title} · ${t('connection.unavailable.keepWriting')}` : '';
  const notice = unavailable && (!warmOnly || warm) ? <ServerUnavailableNotice unavailable={unavailable} settings={apis.settings} title={title} warmMessage={warmMessage} reprobe={reprobe} /> : null;
  return (
    <>
      <span className="sr-only" role="status" aria-atomic="true">{warmMessage}</span>
      <OverlayContainerContext.Provider value={overlays}>
        {warmMessage ? host ? createPortal(notice, host) : (
          <div className="pointer-events-none fixed inset-x-0 bottom-safe-area z-30 flex justify-center px-3">
            <div className="pointer-events-auto max-w-full rounded-t-lg bg-background px-2">{notice}</div>
          </div>
        ) : notice}
      </OverlayContainerContext.Provider>
      <div ref={setOverlays} className="fixed start-0 top-0 z-[9998]" />
    </>
  );
};

const ServerUnavailableNotice: React.FC<{
  unavailable: ServerUnavailability;
  settings: RecoverySettings;
  title: string;
  warmMessage: string;
  reprobe?: () => Promise<void>;
}> = ({ unavailable, settings, title, warmMessage, reprobe }) => {
  const { t } = useI18n();
  const checking = useServerAvailabilityStore((state) => state.checking);
  const [busy, setBusy] = React.useState<'restart' | 'logs' | 'retry' | null>(null);
  const [logsCopied, confirmLogsCopied] = useTransientFlag();
  const restart = restartActionFor(unavailable);
  const remoteDesktop = isDesktopShell() && !isVSCodeRuntime() && !isDesktopLocalOriginActive();
  const warm = warmMessage !== '';

  const runRestart = async () => {
    setBusy('restart');
    try {
      if (restart === 'app') await restartDesktopApp();
      else if (isVSCodeRuntime()) await settings.restartOpenCode?.();
      else await restartOpenCodeWithFeedback(t);
      await checkServerAvailability();
    } finally {
      setBusy(null);
    }
  };

  const copyLogs = async () => {
    setBusy('logs');
    try {
      const copied = await copyTextToClipboard(await buildDiagnosticLog());
      if (copied.ok) confirmLogsCopied();
      else toast.error(t('connection.unavailable.logsCopyFailed'));
    } finally {
      setBusy(null);
    }
  };

  const retry = async () => {
    setBusy('retry');
    try {
      await reprobe?.();
      await checkServerAvailability();
    } finally {
      setBusy(null);
    }
  };
  const actions = (
    <div className={warm ? 'flex flex-wrap items-center gap-2 pb-2' : 'flex w-full flex-col gap-2'}>
      {restart ? (
        <Button type="button" size={warm ? 'sm' : undefined} onClick={() => void runRestart()} disabled={busy !== null} aria-busy={busy === 'restart'}>
          <ButtonFeedback state={busy === 'restart' ? 'pending' : null}>{restart === 'app' ? t('connection.unavailable.restartApp') : t('connection.unavailable.restartOpenCode')}</ButtonFeedback>
        </Button>
      ) : null}
      <Button type="button" size={warm ? 'sm' : undefined} variant={warm || restart ? 'outline' : 'default'} onClick={() => void (warm ? retry() : checkServerAvailability())} disabled={warm ? busy !== null || (checking && !reprobe) : checking || busy === 'restart'} aria-busy={checking || busy === 'retry'}>
        <ButtonFeedback state={checking || busy === 'retry' ? 'pending' : null}>{t('connection.unavailable.checkAgain')}</ButtonFeedback>
      </Button>
      {unavailable === 'server' ? <ServerListButton size={warm ? 'sm' : undefined} /> : null}
      <Button type="button" size={warm ? 'sm' : undefined} variant="ghost" onClick={() => void copyLogs()} disabled={warm ? busy !== null : busy === 'logs'}>
        <ButtonFeedback state={busy === 'logs' ? 'pending' : logsCopied ? 'success' : null}>{t('connection.unavailable.copyLogs')}</ButtonFeedback>
      </Button>
      <span aria-live="polite" className="sr-only">{logsCopied ? t('connection.unavailable.logsCopied') : null}</span>
      {warm && remoteDesktop ? <DesktopHostSwitcherInline /> : null}
    </div>
  );

  if (warm) return (
    <div data-connection-notice className="flex flex-wrap items-baseline gap-x-3 rounded-t-lg bg-background px-2 py-1 typography-meta text-muted-foreground">
      <div aria-hidden="true">{warmMessage}</div>
      <details className="open:basis-full">
        <DisclosureSummary className="py-1">{t('connection.unavailable.options')}</DisclosureSummary>
        {actions}
      </details>
    </div>
  );

  const description = unavailable === 'opencode'
    ? t('connection.unavailable.opencode.description')
    : restart === 'app'
      ? t('connection.unavailable.server.localDescription')
      : t('connection.unavailable.server.remoteDescription');

  return (
    <div className="fixed inset-0 z-[9998]" role="alertdialog" aria-modal="true" aria-labelledby="server-unavailable-title">
      <AuthShell>
        <div className="flex w-full max-w-xs flex-col items-center gap-6 text-center">
          <div className="space-y-2">
            <h1 id="server-unavailable-title" className="typography-ui-header font-semibold text-foreground">
              {title}
            </h1>
            <p className="typography-meta text-muted-foreground">{description}</p>
          </div>
          {actions}
          {remoteDesktop ? (
            <div className="w-full">
              <DesktopHostSwitcherInline />
            </div>
          ) : null}
        </div>
      </AuthShell>
    </div>
  );
};
