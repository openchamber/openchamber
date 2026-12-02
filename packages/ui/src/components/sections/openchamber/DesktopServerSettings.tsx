import * as React from 'react';

import { Button } from '@/components/ui/button';
import { SettingsCheckboxRow } from '@/components/sections/shared/SettingsSection';
import type { useDesktopServerService } from '@/hooks/useDesktopServerService';
import {
  isDesktopServerServiceActive,
  quitAndStopDesktopServer,
  restartDesktopServer,
  setDesktopKeepServerRunning,
} from '@/lib/desktopServerService';
import { getIntlLocale, useI18n } from '@/lib/i18n';
import { useGlobalSessionStatusStore } from '@/sync/global-session-status';

type DesktopServerSettingsProps = {
  onError: (message: string | null) => void;
  service: ReturnType<typeof useDesktopServerService>;
};

export const DesktopServerSettings: React.FC<DesktopServerSettingsProps> = ({ onError, service: { status, refresh } }) => {
  const { t, locale } = useI18n();
  const active = isDesktopServerServiceActive();
  const workingSessions = useGlobalSessionStatusStore((state) => state.activeSessionIds.size);
  const [busy, setBusy] = React.useState(false);

  if (!active || !status?.supported) return null;

  const intlLocale = getIntlLocale(locale);
  const since = status.startedAt === null ? null : new Intl.DateTimeFormat(intlLocale, { hour: '2-digit', minute: '2-digit' }).format(status.startedAt);
  const memory = status.memoryBytes === null ? null
    : new Intl.NumberFormat(intlLocale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 }).format(status.memoryBytes / 1_000_000);
  const blocked = status.blockedReason === 'appimage' ? t('settings.openchamber.desktopNetwork.field.keepWorkingAppImage')
    : status.blockedReason === 'policy' ? t('settings.openchamber.desktopNetwork.field.keepWorkingPolicy')
      : null;
  const running = status.running && since && memory
    ? workingSessions > 0
      ? t('settings.openchamber.desktopNetwork.field.serverRunningWorking', { time: since, memory, count: workingSessions })
      : t('settings.openchamber.desktopNetwork.field.serverRunning', { time: since, memory })
    : null;

  const run = async (action: () => Promise<boolean>, failure: string) => {
    setBusy(true);
    onError(null);
    const ok = await action();
    if (!ok) onError(failure);
    await refresh();
    setBusy(false);
  };

  return (
    <SettingsCheckboxRow
      settingsItem="sessions.desktop-keep-working"
      checked={status.keepRunning}
      onChange={(checked) => void run(() => setDesktopKeepServerRunning(checked), t('settings.openchamber.desktopNetwork.error.keepWorkingSaveFailed'))}
      disabled={busy || blocked !== null}
      label={t('settings.openchamber.desktopNetwork.field.keepWorking')}
      info={t('settings.openchamber.desktopNetwork.field.keepWorkingDescription')}
      ariaLabel={t('settings.openchamber.desktopNetwork.field.keepWorkingAria')}
      description={blocked ?? running}
      footer={(
        <div className="flex flex-wrap gap-2 ps-6">
          <Button type="button" size="xs" variant="outline" className="!font-normal" disabled={busy} onClick={() => void quitAndStopDesktopServer()}>
            {t('settings.openchamber.desktopNetwork.actions.quitAndStopServer')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="!font-normal"
            disabled={busy || !status.running}
            onClick={() => void run(restartDesktopServer, t('settings.openchamber.desktopNetwork.error.restartServerFailed'))}
          >
            {t('settings.openchamber.desktopNetwork.actions.restartServer')}
          </Button>
        </div>
      )}
    />
  );
};
