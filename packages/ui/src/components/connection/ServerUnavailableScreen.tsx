import React from 'react';
import { AuthShell } from '@/components/auth/SessionAuthGate';
import { isCapacitorMobileApp } from '@/apps/mobileNativeChrome';
import { DesktopHostSwitcherInline } from '@/components/desktop/DesktopHostSwitcher';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { OverlayContainerContext } from '@/components/ui/overlay-container';
import { Spinner } from '@/components/ui/spinner';
import type { RuntimeAPIs } from '@/lib/api/types';
import { copyTextToClipboard } from '@/lib/clipboard';
import { isDesktopLocalOriginActive, isDesktopShell, isVSCodeRuntime, restartDesktopApp } from '@/lib/desktop';
import { buildDiagnosticLog } from '@/lib/diagnostics/export';
import { useI18n } from '@/lib/i18n';
import { restartOpenCodeWithFeedback } from '@/lib/restartOpenCode';
import { checkServerAvailability, useServerAvailabilityStore, type ServerUnavailability } from '@/lib/serverAvailability';
import { MOBILE_DISCONNECTED_RUNTIME_KEY, switchRuntimeEndpoint } from '@/lib/runtime-switch';

type RestartAction = 'opencode' | 'app' | null;

const leaveForServerList = async () => {
  const { suppressAutoConnectUntilManualConnect } = await import('@/apps/mobileConnections');
  suppressAutoConnectUntilManualConnect();
  switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: MOBILE_DISCONNECTED_RUNTIME_KEY });
};

const restartActionFor = (unavailable: ServerUnavailability): RestartAction => {
  if (isVSCodeRuntime() || unavailable === 'opencode') return 'opencode';
  return isDesktopLocalOriginActive() ? 'app' : null;
};

export const ServerUnavailableScreen: React.FC<{ apis: RuntimeAPIs }> = ({ apis }) => {
  const unavailable = useServerAvailabilityStore((state) => state.unavailable);
  const [overlays, setOverlays] = React.useState<HTMLDivElement | null>(null);
  return (
    <>
      {unavailable ? <ServerUnavailableNotice unavailable={unavailable} settings={apis.settings} overlays={overlays} /> : null}
      <div ref={setOverlays} className="fixed start-0 top-0 z-[9998]" />
    </>
  );
};

const ServerUnavailableNotice: React.FC<{ unavailable: ServerUnavailability; settings: RuntimeAPIs['settings']; overlays: HTMLElement | null }> = ({ unavailable, settings, overlays }) => {
  const { t } = useI18n();
  const checking = useServerAvailabilityStore((state) => state.checking);
  const [busy, setBusy] = React.useState<'restart' | 'logs' | null>(null);
  const restart = restartActionFor(unavailable);
  const remoteDesktop = isDesktopShell() && !isVSCodeRuntime() && !isDesktopLocalOriginActive();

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
      if (copied.ok) toast.success(t('connection.unavailable.logsCopied'));
      else toast.error(t('connection.unavailable.logsCopyFailed'));
    } finally {
      setBusy(null);
    }
  };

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
              {unavailable === 'opencode' ? t('connection.unavailable.opencode.title') : t('connection.unavailable.server.title')}
            </h1>
            <p className="typography-meta text-muted-foreground">{description}</p>
          </div>
          <div className="flex w-full flex-col gap-2">
            {restart ? (
              <Button type="button" className="w-full" onClick={() => void runRestart()} disabled={busy !== null}>
                {busy === 'restart' ? <Spinner className="size-4" aria-hidden /> : null}
                {restart === 'app' ? t('connection.unavailable.restartApp') : t('connection.unavailable.restartOpenCode')}
              </Button>
            ) : null}
            <Button type="button" variant={restart ? 'outline' : 'default'} className="w-full" onClick={() => void checkServerAvailability()} disabled={checking || busy === 'restart'}>
              {checking ? <Spinner className="size-4" aria-hidden /> : null}
              {t('connection.unavailable.checkAgain')}
            </Button>
            {unavailable === 'server' && isCapacitorMobileApp() ? (
              <Button type="button" variant="outline" className="w-full" onClick={() => void leaveForServerList()}>
                {t('mobile.connect.cancelPassword')}
              </Button>
            ) : null}
            <Button type="button" variant="ghost" className="w-full" onClick={() => void copyLogs()} disabled={busy === 'logs'}>
              {t('connection.unavailable.copyLogs')}
            </Button>
          </div>
          {remoteDesktop ? (
            <div className="w-full">
              <OverlayContainerContext.Provider value={overlays}>
                <DesktopHostSwitcherInline />
              </OverlayContainerContext.Provider>
            </div>
          ) : null}
        </div>
      </AuthShell>
    </div>
  );
};
