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

export function leadPresentation(data: OverviewState['data'], news: readonly { text: string; at: number }[]) {
  const summary = data?.summary.trim() ?? '';
  const recent = [...news].reverse().filter(({ text }) => text.trim() && text.trim() !== summary);
  const latest = summary ? undefined : recent[0];
  const fallback = latest?.text.trim() ?? '';
  return {
    updates: [...new Set(recent.map(({ text }) => text.trim()))].filter((text) => text !== fallback),
    summary,
    fallback,
    at: summary ? data?.summaryAt : latest?.at,
  };
}
