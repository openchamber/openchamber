import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import React from 'react';
import { isDesktopShell, requestFileAccess, startDesktopWindowDrag } from '@/lib/desktop';
import { Input } from '@/components/ui/input';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { StableLabel } from '@/components/ui/StableLabel';
import { Icon } from "@/components/icon/Icon";
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';
import { restartDesktopApp } from '@/lib/desktop';
import { cn } from '@/lib/utils';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import { InstallCommand } from './InstallCommand';
import { RemoteConnectionForm } from './RemoteConnectionForm';
import { desktopHostsGet, desktopHostsSet } from '@/lib/desktopHosts';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

const DOCS_URL = 'https://opencode.ai/download';
const POLL_INTERVAL_MS = 2500;

type OnboardingPlatform = 'macos' | 'linux' | 'windows' | 'unknown';

type ChooserScreenProps = {
  onCliAvailable?: () => void;
  localAvailable?: boolean;
};

function WatchingDot() {
  const blink = useWaitingBlink(true);
  return <span className={cn('absolute inset-0 rounded-full', blink)} style={{ backgroundColor: 'var(--primary-base)' }} />;
}

export function ChooserScreen({ onCliAvailable, localAvailable = true }: ChooserScreenProps) {
  const { t } = useI18n();
  const [isDesktopApp, setIsDesktopApp] = React.useState(false);
  const [isApplyingPath, setIsApplyingPath] = React.useState(false);
  const [isManualChecking, setIsManualChecking] = React.useState(false);
  const [opencodeBinary, setOpencodeBinary] = React.useState('');
  const pinnedBinary = useEnterprisePolicyStore((state) => state.opencodeBinary);
  const [platform, setPlatform] = React.useState<OnboardingPlatform>('unknown');
  const [activeTab, setActiveTab] = React.useState<'local' | 'remote'>(() => localAvailable ? 'local' : 'remote');
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [troubleOpen, setTroubleOpen] = React.useState(false);

  React.useEffect(() => {
    setIsDesktopApp(isDesktopShell());
  }, []);

  React.useEffect(() => {
    const ua = navigator.userAgent || '';
    if (/Windows/i.test(ua)) setPlatform('windows');
    else if (/Macintosh|Mac OS X/i.test(ua)) setPlatform('macos');
    else if (/Linux/i.test(ua)) setPlatform('linux');
    else setPlatform('unknown');
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await loadDesktopSettings();
        if (!data || cancelled) return;
        const value = data.opencodeBinary ?? '';
        if (value) setOpencodeBinary(value);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDragStart = React.useCallback(async (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('.app-region-no-drag')) return;
    if (target.closest('button, a, input, select, textarea, code, summary, details')) return;
    if (e.button !== 0) return;
    if (isDesktopApp) {
      await startDesktopWindowDrag();
    }
  }, [isDesktopApp]);

  const checkCliAvailability = React.useCallback(async (): Promise<boolean> => {
    try {
      const response = await runtimeFetch('/health');
      if (!response.ok) return false;
      const data = await response.json();
      return data.openCodeRunning === true || data.isOpenCodeReady === true;
    } catch {
      return false;
    }
  }, []);

  const persistFirstChoice = React.useCallback(async () => {
    if (!isDesktopApp) return;

    const config = await desktopHostsGet();
    await desktopHostsSet({
      ...config,
      defaultHostId: 'local',
      initialHostChoiceCompleted: true,
    });
  }, [isDesktopApp]);

  const announceAvailable = React.useCallback(async () => {
    await persistFirstChoice();
    onCliAvailable?.();
  }, [onCliAvailable, persistFirstChoice]);

  React.useEffect(() => {
    if (!localAvailable || activeTab !== 'local') return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (cancelled) return;
      try {
        const available = await checkCliAvailability();
        if (cancelled) return;
        if (available) {
          await announceAvailable();
          return;
        }
      } catch {
        // ignore
      }
      if (!cancelled) {
        timer = setTimeout(tick, POLL_INTERVAL_MS);
      }
    };

    timer = setTimeout(tick, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeTab, checkCliAvailability, announceAvailable, localAvailable]);

  const handleManualCheck = React.useCallback(async () => {
    setIsManualChecking(true);
    try {
      const available = await checkCliAvailability();
      if (available) await announceAvailable();
    } finally {
      setIsManualChecking(false);
    }
  }, [checkCliAvailability, announceAvailable]);

  const handleBrowse = React.useCallback(async () => {
    if (!isDesktopApp) return;

    try {
      const selected = await requestFileAccess();
      if (selected.success && selected.path && selected.path.trim().length > 0) {
        setOpencodeBinary(selected.path.trim());
      }
    } catch {
      // ignore
    }
  }, [isDesktopApp]);

  const handleApplyPath = React.useCallback(async () => {
    setIsApplyingPath(true);
    try {
      await updateDesktopSettings({ opencodeBinary: opencodeBinary.trim() });
      if (isDesktopApp) {
        await persistFirstChoice();
        await restartDesktopApp();
        return;
      }
      await runtimeFetch('/api/config/reload', { method: 'POST' });
    } finally {
      setTimeout(() => setIsApplyingPath(false), 1000);
    }
  }, [isDesktopApp, opencodeBinary, persistFirstChoice]);

  const docsUrl = DOCS_URL;
  const binaryPlaceholder =
    platform === 'windows'
      ? 'C:\\Users\\you\\AppData\\Roaming\\npm\\opencode.cmd'
      : platform === 'linux'
        ? '/home/you/.opencode/bin/opencode'
        : '/Users/you/.opencode/bin/opencode';

  const showLocal = localAvailable && (!isDesktopApp || activeTab === 'local');

  return (
    <ScrollableOverlay
      outerClassName="h-full bg-transparent"
      className="app-region-drag flex items-center justify-center p-8 cursor-default select-none"
      onMouseDown={handleDragStart}
      disableHorizontal
    >
      <div className="w-full max-w-md">
        <header className="flex flex-col items-center text-center">
          <OpenChamberLogo width={48} height={48} />
          <h1 className="mt-6 text-xl font-semibold tracking-tight text-foreground">
            {t('onboarding.chooser.title')}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t('onboarding.chooser.description')}
          </p>
        </header>

        {isDesktopApp && localAvailable && (
          <div role="tablist" className="app-region-no-drag mx-auto mt-7 flex w-fit max-w-full gap-0.5 rounded-[var(--oc-radius-tile)] bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] p-0.5">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'local'}
              className={cn(
                'min-h-7 rounded-md px-3 py-1 text-sm transition-colors',
                activeTab === 'local'
                  ? 'oc-raised bg-[var(--surface-background)] text-foreground dark:bg-[var(--surface-elevated)] forced-colors:outline'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              onClick={() => setActiveTab('local')}
            >
              {t('onboarding.chooser.tabs.localInstall')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'remote'}
              className={cn(
                'min-h-7 rounded-md px-3 py-1 text-sm transition-colors',
                activeTab === 'remote'
                  ? 'oc-raised bg-[var(--surface-background)] text-foreground dark:bg-[var(--surface-elevated)] forced-colors:outline'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              onClick={() => setActiveTab('remote')}
            >
              {t('onboarding.chooser.tabs.connectRemote')}
            </button>
          </div>
        )}

        {isDesktopApp && activeTab === 'remote' ? (
          <div className="app-region-no-drag mt-6">
            <RemoteConnectionForm
              onBack={() => localAvailable && setActiveTab('local')}
              showBackButton={false}
              showInstancePicker={!localAvailable}
              onSwitchToLocal={localAvailable ? () => setActiveTab('local') : undefined}
            />
          </div>
        ) : null}

        {showLocal && (
          <div className="mt-6">
            {platform === 'windows' && (
              <div className="oc-tile mb-4 rounded-[var(--oc-radius-tile)] p-4">
                <div className="text-sm text-foreground">{t('onboarding.localSetup.windows.title')}</div>
                <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm text-muted-foreground">
                  <li>{t('onboarding.localSetup.windows.stepRunInstallInWsl')}</li>
                  <li>{t('onboarding.localSetup.windows.stepSetBinaryPath')}</li>
                </ol>
              </div>
            )}

            <p className="text-center text-sm leading-relaxed text-muted-foreground text-balance">
              {t('onboarding.localSetup.intro')}
            </p>

            <InstallCommand windows={platform === 'windows'} className="app-region-no-drag mt-3" />

            <div className="app-region-no-drag mt-3 flex items-center gap-2.5 px-1" role="status" aria-live="polite">
              <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden>
                <WatchingDot />
              </span>
              <span className="min-w-0 flex-1 text-xs text-muted-foreground">
                <span className="text-foreground">{t('onboarding.localSetup.status.watching')}</span>
                {' · '}
                {t('onboarding.localSetup.status.autoContinue')}
              </span>
              <button
                type="button"
                onClick={handleManualCheck}
                disabled={isManualChecking}
                className="shrink-0 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
              >
                <StableLabel
                  value={t(isManualChecking ? 'onboarding.localSetup.actions.checking' : 'onboarding.localSetup.actions.checkNow')}
                  variants={[t('onboarding.localSetup.actions.checking'), t('onboarding.localSetup.actions.checkNow')]}
                />
              </button>
            </div>

            <div className="mt-6 divide-y divide-edge border-y border-edge">
              <details
                className="app-region-no-drag group"
                open={advancedOpen}
                onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
              >
                <summary className="flex cursor-pointer list-none items-center justify-between py-3 text-sm text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
                  <span>{t('onboarding.localSetup.advanced.title')}</span>
                  <Icon name="arrow-down-s" className="h-4 w-4 transition-transform group-open:rotate-180" />
                </summary>
                <div className="space-y-2 pb-4">
                  <div className="flex gap-2">
                    <Input
                      value={pinnedBinary ?? opencodeBinary}
                      onChange={(e) => setOpencodeBinary(e.target.value)}
                      placeholder={binaryPlaceholder}
                      disabled={isApplyingPath || pinnedBinary !== null}
                      className="flex-1 font-mono text-xs"
                    />
                    {pinnedBinary === null && (
                      <>
                        <Button type="button" variant="outline" onClick={handleBrowse} disabled={isApplyingPath || !isDesktopApp}>
                          {t('onboarding.localSetup.actions.browse')}
                        </Button>
                        <Button type="button" onClick={handleApplyPath} disabled={isApplyingPath || !opencodeBinary.trim()} aria-busy={isApplyingPath}>
                          <ButtonFeedback state={isApplyingPath ? 'pending' : null}>{t('onboarding.localSetup.actions.apply')}</ButtonFeedback>
                        </Button>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t(pinnedBinary === null ? 'onboarding.localSetup.helper.saveAndReload' : 'onboarding.localSetup.helper.pinnedByAdministrator')}
                  </p>
                </div>
              </details>
              <details
                className="app-region-no-drag group"
                open={troubleOpen}
                onToggle={(e) => setTroubleOpen(e.currentTarget.open)}
              >
                <summary className="flex cursor-pointer list-none items-center justify-between py-3 text-sm text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
                  <span>{t('onboarding.localSetup.troubleshoot.title')}</span>
                  <Icon name="arrow-down-s" className="h-4 w-4 transition-transform group-open:rotate-180" />
                </summary>
                <ul className="list-disc space-y-1.5 pb-4 ps-4 text-xs text-muted-foreground">
                  {platform === 'windows' ? (
                    <li>{t('onboarding.localSetup.windows.hintDetectionFailed')}</li>
                  ) : (
                    <>
                      <li>{t('onboarding.localSetup.hint.ensurePath')}</li>
                      <li>{t('onboarding.localSetup.hint.setEnv')}</li>
                      <li>{t('onboarding.localSetup.hint.missingRuntime')}</li>
                    </>
                  )}
                </ul>
              </details>
            </div>

            <div className="app-region-no-drag mt-5 text-center">
              <a
                href={docsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
              >
                {platform === 'windows' ? t('onboarding.localSetup.docs.windows') : t('onboarding.localSetup.docs.default')}
                <Icon name="external-link" className="h-3 w-3" />
              </a>
            </div>
          </div>
        )}
      </div>
    </ScrollableOverlay>
  );
}
