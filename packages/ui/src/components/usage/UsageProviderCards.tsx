import React from 'react';
import { QuotaProviderLogo } from '@/components/usage/QuotaProviderLogo';
import { formatQuotaResetLabel, formatQuotaResetRelative, formatQuotaWindowValueLabel } from '@/lib/quota';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useQuotaStore } from '@/stores/useQuotaStore';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import type { TimeFormatPreference } from '@/stores/useUIStore';
import type { UsageWindow } from '@/types';
import type { UsageProviderGroup } from './usageGroups';

const getWindowValueClass = (window: UsageWindow): string => {
  const usedPercent = window.usedPercent;
  if (typeof usedPercent !== 'number' || !Number.isFinite(usedPercent)) return 'text-foreground';
  if (usedPercent >= 80) return 'text-[var(--status-error)]';
  if (usedPercent >= 50) return 'text-[var(--status-warning)]';
  return 'text-foreground';
};

/**
 * One lightly tinted card per provider, each holding a run of quota windows.
 *
 * Built for narrow columns: labels truncate, values stay pinned right, and
 * nothing relies on horizontal room the container may not have. Shared by the
 * mobile session-metadata popover and the work-status panel.
 */
export const UsageProviderCards: React.FC<{
  groups: UsageProviderGroup[];
  displayMode: 'usage' | 'remaining';
  timeFormatPreference: TimeFormatPreference;
  className?: string;
}> = ({ groups, displayMode, timeFormatPreference, className }) => {
  const { t } = useI18n();
  const resetDisplay = useQuotaStore((state) => state.resetDisplay);
  const now = useMinuteTickerNow(resetDisplay === 'relative');
  return (
  <div className={cn('space-y-1.5', className)}>
    {groups.map((group) => (
      <div key={group.providerId} className="min-w-0 rounded-xl bg-foreground/[0.03] p-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <QuotaProviderLogo providerId={group.providerId} className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate typography-ui-label font-medium text-foreground">
            {group.providerName}
          </span>
          {group.planLabel ? (
            <span className="shrink-0 typography-micro capitalize text-muted-foreground">
              {group.planLabel}
            </span>
          ) : null}
          {group.accountLabel ? (
            <span className="min-w-0 truncate typography-micro text-muted-foreground" title={group.accountLabel}>
              {group.accountLabel}
            </span>
          ) : null}
          {group.staleSince !== null ? (
            <span className="shrink-0 typography-micro text-[var(--status-warning)]">{t('chat.workStatus.usageAccounts.stale')}</span>
          ) : null}
          {group.status && group.rows.length === 0 ? (
            <span className="shrink-0 truncate typography-micro text-muted-foreground">{group.status}</span>
          ) : null}
        </div>

        {group.rows.length > 0 ? (
          <div className="mt-1.5 space-y-1">
            {group.rows.map((row) => {
              const displayPercent = displayMode === 'remaining'
                ? row.window.remainingPercent
                : row.window.usedPercent;
              const metricLabel = formatQuotaWindowValueLabel(row.window, displayPercent, t, displayMode);
              const resetLabel = (resetDisplay === 'relative' ? formatQuotaResetRelative(row.window.resetAt, { now }) : null)
                ?? formatQuotaResetLabel(
                  row.window.resetAt,
                  row.window.resetAfterFormatted ?? row.window.resetAtFormatted,
                  timeFormatPreference,
                  group.providerId,
                );
              return (
                <div key={row.key} className="flex min-w-0 items-baseline justify-between gap-3">
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="shrink-0 truncate typography-ui-label text-muted-foreground">
                      {row.subtitle ? `${row.subtitle} · ${row.label}` : row.label}
                    </span>
                    {resetLabel ? (
                      <span className="min-w-0 truncate typography-micro text-muted-foreground">
                        {resetLabel}
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 typography-ui-label font-semibold tabular-nums',
                      getWindowValueClass(row.window),
                    )}
                  >
                    {metricLabel === '-' ? '' : metricLabel}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}

        {group.staleSince !== null ? (
          <div className="mt-1.5 typography-micro text-muted-foreground">
            {t('chat.workStatus.usageAccounts.sampledAt', { time: new Date(group.staleSince).toLocaleString(getCurrentIntlLocale()) })}
          </div>
        ) : null}
        {group.status && group.rows.length > 0 ? (
          <div className="mt-1.5 typography-micro text-muted-foreground">{group.status}</div>
        ) : null}
      </div>
    ))}
  </div>
  );
};
