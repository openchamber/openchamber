import * as React from 'react';

import { Icon } from '@/components/icon/Icon';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { SettingsCheckboxRow, SettingsSection, SETTINGS_OPTION_STACK_CLASS } from '@/components/sections/shared/SettingsSection';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import type { useDesktopServerService } from '@/hooks/useDesktopServerService';
import {
  quitAndStopDesktopServer,
  restartDesktopServer,
  setDesktopKeepServerRunning,
} from '@/lib/desktopServerService';
import { getIntlLocale, useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type DesktopServerSectionProps = {
  service: ReturnType<typeof useDesktopServerService>;
  launchAtLogin: React.ReactNode;
};

type ServerState = 'loading' | 'unavailable' | 'restarting' | 'running' | 'notResponding';

const DOT_TONE = {
  loading: null,
  unavailable: null,
  running: 'bg-[var(--status-success)]',
  restarting: 'bg-[var(--status-info)]',
  notResponding: 'bg-[var(--status-error)]',
} satisfies Record<ServerState, string | null>;

export const DesktopServerSection: React.FC<DesktopServerSectionProps> = ({ service: { status, loaded, refresh }, launchAtLogin }) => {
  const { t, locale } = useI18n();
  const [busy, setBusy] = React.useState<'restart' | 'keepWorking' | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const state: ServerState = busy === 'restart' ? 'restarting'
    : !loaded ? 'loading'
      : status === null ? 'unavailable'
        : status.running && status.startedAt !== null ? 'running' : 'notResponding';
  const blink = useWaitingBlink(state === 'restarting');

  const run = async (kind: 'restart' | 'keepWorking', action: () => Promise<boolean>, failure: string) => {
    setBusy(kind);
    setError(null);
    if (!await action()) setError(failure);
    await refresh();
    setBusy(null);
  };

  const since = status?.startedAt == null ? '' : new Intl.DateTimeFormat(getIntlLocale(locale), { hour: '2-digit', minute: '2-digit' }).format(status.startedAt);
  const statusText = {
    loading: ' ',
    unavailable: t('settings.desktopServer.status.unavailable'),
    restarting: t('settings.desktopServer.status.restarting'),
    running: t('settings.desktopServer.status.running', { time: since }),
    notResponding: t('settings.desktopServer.status.notResponding'),
  }[state];
  const blocked = status?.blockedReason === 'appimage' ? t('settings.openchamber.desktopNetwork.field.keepWorkingAppImage')
    : status?.blockedReason === 'policy' ? t('settings.openchamber.desktopNetwork.field.keepWorkingPolicy')
      : null;

  return (
    <SettingsSection
      settingsItem="general.desktop-server"
      title={t('settings.layout.general.server.title')}
      info={t('settings.layout.general.server.info')}
      description={(
        <span className="flex items-center gap-1.5" role="status">
          {DOT_TONE[state] ? <span className={cn('size-1.5 shrink-0 rounded-full', DOT_TONE[state], blink)} aria-hidden /> : null}
          <span>{statusText}{state === 'restarting' ? <BusyDots /> : null}</span>
        </span>
      )}
      headerAction={(
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="!font-normal"
            disabled={busy !== null || state !== 'running'}
            onClick={() => void run('restart', restartDesktopServer, t('settings.openchamber.desktopNetwork.error.restartServerFailed'))}
          >
            {t('settings.desktopServer.actions.restart')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="w-6 px-0 text-muted-foreground hover:text-foreground"
                aria-label={t('settings.desktopServer.actions.moreAria')}
              >
                <Icon name="more" className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void quitAndStopDesktopServer()}>
                {t('settings.openchamber.desktopNetwork.actions.quitAndStopServer')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      contentClassName="space-y-3"
    >
      <div className={SETTINGS_OPTION_STACK_CLASS}>
        {status?.supported === false ? null : (
          <SettingsCheckboxRow
            settingsItem="sessions.desktop-keep-working"
            checked={status?.keepRunning ?? false}
            onChange={(checked) => void run('keepWorking', () => setDesktopKeepServerRunning(checked), t('settings.openchamber.desktopNetwork.error.keepWorkingSaveFailed'))}
            disabled={busy !== null || status === null || blocked !== null}
            label={t('settings.openchamber.desktopNetwork.field.keepWorking')}
            info={t('settings.openchamber.desktopNetwork.field.keepWorkingDescription')}
            ariaLabel={t('settings.openchamber.desktopNetwork.field.keepWorkingAria')}
            description={blocked ?? undefined}
          />
        )}
        {launchAtLogin}
      </div>
      {error ? <p className="typography-micro text-[var(--status-error)]">{error}</p> : null}
    </SettingsSection>
  );
};
