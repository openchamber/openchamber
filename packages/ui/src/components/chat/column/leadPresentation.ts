import type { OverviewState } from './useOverview';

type Overview = NonNullable<OverviewState['data']>;

export function summaryDeadline({ refresh, stale }: Pick<Overview, 'refresh' | 'stale'>, now: number) {
  const next = refresh.nextAllowedAt;
  return !stale && refresh.needed && next !== null && next > now ? next : null;
}

export function retainSummary(previous: Overview | undefined, next: Overview): Overview {
  if (!previous?.summary.trim() || previous.sessionId !== next.sessionId) return next;
  if (next.summary.trim() && (next.summaryAt ?? 0) >= (previous.summaryAt ?? 0)) return next;
  return { ...next, summary: previous.summary, summaryAt: previous.summaryAt };
}
