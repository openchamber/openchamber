import * as React from 'react';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { Icon } from '@/components/icon/Icon';
import { Spinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/ui/banner';
import { StableLabel } from '@/components/ui/StableLabel';
import { DesktopHostSwitcherInline } from '@/components/desktop/DesktopHostSwitcherInline';
import { ServerListButton } from '@/components/connection/ServerUnavailableScreen';
import { useI18n } from '@/lib/i18n';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { recoverOpenCode, type OpenCodeCompatibility } from '@/lib/opencode/compatibility';
import { runCompatibilityCheck, takeCompatibilityCheck, type CompatibilityCheck } from './openCodeCompatibilityCheck';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

type CompatibilityGateProps = React.PropsWithChildren<{
  enabled?: boolean;
  subscribeForRecheck?: (recheck: () => void) => () => void;
}>;

export const OpenCodeCompatibilityGate: React.FC<CompatibilityGateProps> = ({ children, enabled = true, subscribeForRecheck }) => {
  const { t } = useI18n();
  const [compatibility, setCompatibility] = React.useState<OpenCodeCompatibility | null>(null);
  const titleId = React.useId();
  const [operation, setOperation] = React.useState<'install-v2' | 'reconnect' | null>(null);
  const [failed, setFailed] = React.useState(false);
  const generation = React.useRef(0);
  const recoveryRevision = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    const check = async (request: CompatibilityCheck) => {
      const revision = ++generation.current;
      try {
        const result = await request;
        if (result && mounted && revision === generation.current) setCompatibility(result);
      } catch {
        // An unavailable host or an older OpenChamber host keeps its existing
        // connection UI. Failed reads never dismiss a known incompatible CLI.
      }
    };
    void check(takeCompatibilityCheck());
    const stopRechecking = subscribeForRecheck?.(() => {
      if (recoveryRevision.current === null) void check(runCompatibilityCheck());
    });
    const unsubscribe = subscribeRuntimeEndpointChanged(() => {
      generation.current += 1;
      recoveryRevision.current = null;
      setCompatibility(null);
      setOperation(null);
      setFailed(false);
      void check(runCompatibilityCheck());
    });
    return () => { mounted = false; generation.current += 1; unsubscribe(); stopRechecking?.(); };
  }, [enabled, subscribeForRecheck]);

  React.useEffect(() => {
    if (compatibility?.state === 'incompatible') {
      document.getElementById('initial-loading')?.remove();
    }
  }, [compatibility]);

  const recover = async (action: 'install-v2' | 'reconnect') => {
    if (recoveryRevision.current !== null) return;
    const revision = ++generation.current;
    recoveryRevision.current = revision;
    setOperation(action);
    setFailed(false);
    try {
      const result = await recoverOpenCode(action);
      if (revision !== generation.current) return;
      if (result.state === 'incompatible') setCompatibility(result.compatibility);
      else window.location.reload();
    } catch {
      if (revision === generation.current) setFailed(true);
    } finally {
      if (recoveryRevision.current === revision) {
        recoveryRevision.current = null;
        setOperation(null);
      }
    }
  };

  if (!enabled || compatibility?.state !== 'incompatible') return <>{children}</>;
  const external = compatibility.installation === 'external';
  const bundled = compatibility.installation === 'bundled';
  const minimum = compatibility.minimumVersion;
  const outdated = Boolean(minimum && compatibility.version?.startsWith('2.'));
  const descriptionKey = bundled
    ? 'opencodeCompatibility.bundled'
    : outdated
      ? external ? 'opencodeCompatibility.outdatedExternal' : 'opencodeCompatibility.outdatedLocal'
      : external ? 'opencodeCompatibility.external' : 'opencodeCompatibility.local';
  return (
    <ScrollableOverlay as="section" outerClassName="h-full min-h-0 bg-background" className="app-region-drag flex items-center justify-center px-6 py-10 text-foreground select-none" aria-labelledby={titleId} disableHorizontal>
      <div className="flex w-full max-w-sm flex-col items-center text-center">
        <OpenChamberLogo width={48} height={48} />
        <h1 id={titleId} className="mt-6 text-xl font-semibold tracking-tight">{t(outdated ? 'opencodeCompatibility.outdatedTitle' : 'opencodeCompatibility.title')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground text-balance">
          {t(descriptionKey, { version: compatibility.version ?? '', minimum: minimum ?? '' })}
          {compatibility.canInstall && <> {t('opencodeCompatibility.installDescription')}</>}
        </p>
        {compatibility.version && (
          <div className="mt-5 inline-flex items-center gap-2 oc-tile rounded-md px-2.5 py-1 font-mono text-xs" aria-hidden>
            <span className="text-muted-foreground">{compatibility.version}</span>
            <Icon name="arrow-right" className="size-3.5 text-muted-foreground" />
            <span className="text-foreground">{outdated ? `${minimum}+` : '2.x'}</span>
          </div>
        )}
        {compatibility.binary && (
          <p className="mt-2 max-w-full break-all font-mono text-xs text-muted-foreground select-text">{compatibility.binary}</p>
        )}
        <div className="app-region-no-drag mt-7 flex flex-wrap items-center justify-center gap-2">
          {compatibility.canInstall && (
            <Button disabled={operation !== null} onClick={() => void recover('install-v2')}>
              {operation === 'install-v2' ? <Spinner className="size-4" /> : <Icon name="download" className="size-4" />}
              <span role={operation === 'install-v2' ? 'status' : undefined}>
                <StableLabel
                  value={t(operation === 'install-v2' ? 'opencodeCompatibility.installing' : outdated ? 'opencodeCompatibility.update' : 'opencodeCompatibility.install')}
                  variants={[t('opencodeCompatibility.installing'), t(outdated ? 'opencodeCompatibility.update' : 'opencodeCompatibility.install')]}
                />
              </span>
            </Button>
          )}
          <Button variant={compatibility.canInstall ? 'ghost' : 'default'} disabled={operation !== null} onClick={() => void recover('reconnect')}>
            {operation === 'reconnect' ? <Spinner className="size-4" /> : <Icon name="refresh" className="size-4" />}
            <span role={operation === 'reconnect' ? 'status' : undefined}>
              <StableLabel
                value={t(operation === 'reconnect' ? 'opencodeCompatibility.reconnecting' : 'opencodeCompatibility.reconnect')}
                variants={[t('opencodeCompatibility.reconnecting'), t('opencodeCompatibility.reconnect')]}
              />
            </span>
          </Button>
          <ServerListButton />
        </div>
        {failed && <div role="alert" className="app-region-no-drag mt-3 w-full select-text text-start"><Banner tone="error">{t('opencodeCompatibility.failed')}</Banner></div>}
        <a
          className="app-region-no-drag mt-6 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          href={bundled ? 'https://github.com/openchamber/openchamber/releases/latest' : 'https://opencode.ai/download'}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('opencodeCompatibility.guide')}
          <Icon name="external-link" className="size-3" />
        </a>
        <div className="app-region-no-drag mt-3 w-full">
          <DesktopHostSwitcherInline />
        </div>
      </div>
    </ScrollableOverlay>
  );
};
