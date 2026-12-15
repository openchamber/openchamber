import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { formatTelemetryDuration } from '../work-status/telemetry';
import type { LeadStats } from './useOverview';

type Metric = keyof LeadStats['coverage'];

export function LeadFooter({ stats }: { stats: LeadStats }) {
  const { t, locale } = useI18n();
  const [shown, setShown] = React.useState<Metric | null>(null);
  const { gaps, coverage } = stats;
  const known = (key: Metric) => stats[key] !== null && coverage[key] !== 'unknown'
    && (stats[key] !== 0 || coverage[key] === 'complete');
  const number = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 12 });
  const compact = (n: number) => n.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const money = (n: number, exact = false) => n.toLocaleString(locale, {
    style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2, maximumFractionDigits: exact ? 12 : 2,
  });
  const unknown = t('quota.value.unknown');
  const sessions = (n: number) => n === 1 ? t('mobile.sessions.project.sessionsSingle')
    : t('mobile.sessions.project.sessionsPlural', { count: number(n) });
  const missing = (key: 'lead.noTime' | 'lead.noTokens' | 'lead.noCache' | 'lead.noCost' | 'lead.zero', count?: number) =>
    count && gaps ? t(key, { count: number(count), sessions: sessions(count), total: sessions(gaps.usageSessions), size: number(gaps.usageSessions) }) : '';
  const agents = (value: string) => t('lead.activeAgents', { active: value });
  const activity = coverage.activeAgents === 'partial' && !stats.activeAgents
    ? t('lead.unconfirmed') : agents(known('activeAgents') ? number(stats.activeAgents) : unknown);
  const remote = gaps?.unknownRemoteActive === 1 ? 'lead.remoteOne' : 'lead.remote';
  const status = gaps?.unknownActive ? t(gaps.unknownRemoteActive === gaps.unknownActive ? remote : 'lead.noStatus',
    { count: number(gaps.unknownActive), sessions: sessions(gaps.unknownActive) }) : '';
  const scope = [
    gaps?.indexIncomplete && t('lead.incomplete'),
    gaps?.leadMissing && t('lead.missingLead'),
    gaps?.missingLinks ? `${t('lead.missingLinks')}: ${number(gaps.missingLinks)}` : '',
  ];
  const allZero = stats.cost === 0 && coverage.cost === 'complete' && gaps && gaps.usageSessions > 1
    && gaps.missingCost === 0 && gaps.zeroCostSessions === gaps.usageSessions;
  const metrics = [
    { key: 'activeAgents', lines: [activity,
      known('agents') && t('lead.totalAgents', { count: number(stats.agents), sessions: sessions(stats.agents) }), status],
      value: compact(stats.activeAgents), icon: 'ai-agent' },
    { key: 'activeMs', lines: [
      `${t('lead.observed')}: ${known('activeMs') ? formatTelemetryDuration(stats.activeMs) : unknown}`,
      known('activeMs') && t('lead.overlap'),
      missing('lead.noTime', gaps?.missingTime),
    ], value: formatTelemetryDuration(stats.activeMs), icon: 'time' },
    { key: 'tokens', lines: [
      `${t('chat.workStatus.telemetry.tokens')}: ${known('tokens') ? number(stats.tokens ?? 0) : unknown}`,
      gaps?.cacheReadTokens != null && `${t('contextSidebar.tokens.cacheRead')}: ${number(gaps.cacheReadTokens)}`,
      missing('lead.noTokens', gaps?.missingTokens), missing('lead.noCache', gaps?.missingCacheRead),
    ], value: compact(stats.tokens ?? 0), icon: 'stack' },
    { key: 'cost', lines: allZero ? [t('lead.allZero', { count: number(gaps.usageSessions), sessions: sessions(gaps.usageSessions) })] : [
      stats.cost !== null && coverage.cost !== 'unknown' ? t('lead.recorded', { value: money(stats.cost, true) })
        : `${t('contextSidebar.stats.cost')}: ${unknown}`,
      stats.cost !== 0 && missing('lead.zero', gaps?.zeroCostSessions), missing('lead.noCost', gaps?.missingCost),
    ], icon: known('cost') ? null : 'money-dollar-circle',
    value: (stats.cost ?? 0) >= 10000 ? `$${compact(stats.cost ?? 0)}` : money(stats.cost ?? 0) },
  ] as const;
  return (
    <footer data-lead-stats="" className="@container flex shrink-0 items-center overflow-x-auto whitespace-nowrap border-t border-edge px-2 typography-micro tabular-nums text-muted-foreground">
      {metrics.map(({ key, lines, value: formatted, icon }, index) => {
        const value = known(key) ? formatted : '—';
        const details = [...lines, ...scope].filter(Boolean);
        if (!gaps && coverage[key] === 'partial') details.push(t('lead.stale'));
        const hint = details.join('\n');
        return (
          <React.Fragment key={key}>
            {index ? <span aria-hidden="true" className="hidden @min-[24rem]:inline">·</span> : null}
            <Tooltip open={shown === key} onOpenChange={(open) => setShown((current) => open ? key : current === key ? null : current)}>
              <TooltipTrigger asChild>
                <button type="button" data-lead-metric={key} aria-label={hint} onClick={() => setShown(key)}
                  onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setShown(key); }}
                  onBlur={() => setShown((current) => current === key ? null : current)}
                  className="flex h-8 shrink-0 items-center gap-1 rounded-md px-1 hover:text-foreground focus-visible:text-foreground @min-[24rem]:px-2 pointer-coarse:h-10">
                  {icon ? <Icon name={icon} className="size-3 shrink-0" aria-hidden="true" /> : null}
                  {key === 'activeAgents' ? <>
                    <span className="hidden text-foreground @min-[24rem]:inline">{agents(value)}</span>
                    <bdi className="text-foreground @min-[24rem]:hidden">{value}</bdi>
                  </> : <bdi dir="ltr">{value}</bdi>}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-[min(18rem,calc(100vw-1rem))] whitespace-normal">
                <div className="whitespace-pre-line text-start">{hint}</div>
              </TooltipContent>
            </Tooltip>
          </React.Fragment>
        );
      })}
    </footer>
  );
}
