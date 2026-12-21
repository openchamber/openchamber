import type { DirectionPreview, OverviewState } from './useOverview';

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

export function outcome(item: DirectionPreview) {
  const results = item.results.map((text) => text.trim()).filter(Boolean);
  const line = item.line.trim();
  const phrases = item.state === 'closed' && results.length ? results : [line, ...results];
  return [...new Set(phrases.filter(Boolean))];
}

export function directionLabel(item: DirectionPreview) {
  const title = item.title.trim();
  if (title && !item.sessions.some((agent) => agent.title?.trim() === title)) return title;
  return item.goal?.trim() || outcome(item)[0] || title;
}

export function leadPresentation(data: OverviewState['data'], news: readonly { text: string; at: number }[]) {
  const directions = data?.directions ?? [];
  const seen = new Set(directions.flatMap((item) => {
    const lines = outcome(item);
    return lines.length ? lines : [directionLabel(item)];
  }));
  const summary = data?.summary.trim() ?? '';
  const recent = [...news].reverse().filter(({ text }) => text.trim() && text.trim() !== summary);
  const updates = [...new Set(recent.map(({ text }) => text.trim()).filter((text) => !seen.has(text)))];
  let latest: DirectionPreview | undefined;
  for (const item of directions) {
    if (!item.line.trim() && !item.results.length) continue;
    if (!latest || (item.state === latest.state ? item.updatedAt > latest.updatedAt : item.state === 'active')) latest = item;
  }
  const hasCurrentLine = latest?.state === 'active' && latest.line.trim() !== '';
  const update = recent.find((item) => item.at >= (latest?.updatedAt ?? 0));
  const fallback = summary || hasCurrentLine ? '' : update?.text.trim() || (latest ? outcome(latest)[0] : '') || '';
  return {
    updates: updates.filter((text) => text !== fallback),
    summary,
    fallback,
    at: summary ? data?.summaryAt : update?.at,
  };
}
