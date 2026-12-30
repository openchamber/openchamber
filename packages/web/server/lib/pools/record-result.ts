import type { Pool } from './contracts.js';

export function composeRecords(tasks: Pool['tasks']) {
  const passed = tasks.filter(t => t.outcome === 'pass' && t.state === 'done').length;
  const problems = tasks.filter(t => t.outcome !== 'pass' || t.state !== 'done');
  const pending = tasks.filter(t => t.question).map(t => `${t.key}: ${t.question}`);
  return {
    source: 'records' as const, at: Math.max(0, ...tasks.map(t => t.finishedAt ?? 0)),
    conclusion: !passed ? 'not met' : problems.length ? 'partly' : 'met',
    summary: `${passed} of ${tasks.length} tasks passed. Based on task verdicts only. No squad-wide assessment was submitted.`,
    evidence: tasks.slice(0, 32).map(t => `${t.key} (${t.outcome ?? t.state}): ${[t.summary, ...t.evidence ?? []].filter(Boolean).join('; ')}`.slice(0, 8000)),
    remaining: [...problems.map(t => `${t.key}: ${t.summary ?? t.reason ?? t.state}`), 'Integration has not been independently established by this summary.'].join('\n').slice(0, 8000),
    decision: pending.join('\n').slice(0, 8000) || undefined,
  } satisfies NonNullable<Pool['result']>;
}
