import React from 'react';

import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { useUIStore } from '@/stores/useUIStore';
import { isChannelBuild } from '@maduoduo/ui/build-profile';

type LicenseSnapshot = {
  license?: { state?: string };
  quota?: { started?: number };
  limit?: number;
};

export const LicenseStatusChip: React.FC = () => {
  const { t } = useI18n();
  const setSettingsPage = useUIStore((state) => state.setSettingsPage);
  const setSettingsDialogOpen = useUIStore((state) => state.setSettingsDialogOpen);
  const [snapshot, setSnapshot] = React.useState<LicenseSnapshot | null>(null);

  const refresh = React.useCallback(async () => {
    try {
      const response = await runtimeFetch('/api/license/status');
      if (!response.ok) return;
      setSnapshot(await response.json());
    } catch {
      setSnapshot(null);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    const unsubscribe = subscribeOpenchamberEvents((event) => {
      if (event.type === 'license-updated') void refresh();
    });
    window.addEventListener('focus', refresh);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  const state = snapshot?.license?.state;
  const isValid = state === 'valid';
  const isInvalid = state === 'invalid' || state === 'expired';
  const label = isValid
    ? t(isChannelBuild ? 'sessions.sidebar.footer.license.channelEdition' : 'sessions.sidebar.footer.license.commercialEdition')
    : t('sessions.sidebar.footer.license.trial');
  const started = Math.max(0, snapshot?.quota?.started ?? 0);
  const limit = Math.max(0, snapshot?.limit ?? 20);

  return (
    <button
      type="button"
      onClick={() => {
        setSettingsPage('license');
        setSettingsDialogOpen(true);
      }}
      className={cn(
        'inline-flex h-6 min-w-0 shrink-0 items-center gap-2 rounded-full border px-2.5 text-[12px] font-medium leading-[18px] transition-colors',
        isValid
          ? 'border-[var(--primary-base)] bg-[color-mix(in_srgb,var(--primary-base)_10%,transparent)] text-[var(--primary-base)]'
          : isInvalid
            ? 'border-[var(--status-error-border)] bg-[var(--status-error-background)] text-[var(--status-error)]'
            : 'border-[var(--status-warning-border)] bg-[var(--status-warning-background)] text-[var(--status-warning)]',
      )}
    >
      <span className="shrink-0">{label}</span>
      {!isValid ? (
        <span className="shrink-0 tabular-nums opacity-80">
          {t('sessions.sidebar.footer.license.todayUsage', { used: started, limit })}
        </span>
      ) : null}
    </button>
  );
};
