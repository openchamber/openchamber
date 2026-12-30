import type { SquadRow } from '@/hooks/usePoolDetails';

const squadGroups = ['blocked', 'running', 'queued', 'done', 'cancelled'] as const;
export type SquadGroup = { state: SquadRow['state']; tasks: SquadRow[] };

const addsNothing = ({ state, outcome, reasons }: SquadRow) => (state === 'queued' && !reasons) || (state === 'done' && outcome === 'pass');

export function squadList(tasks: SquadRow[]) {
  const keys = new Set(tasks.map(({ key }) => key));
  const checks = new Map<string, SquadRow>();
  for (const task of tasks) if (task.verifies && keys.has(task.verifies) && addsNothing(task)) checks.set(task.verifies, task);
  const folded = new Set(Array.from(checks.values(), ({ key }) => key));
  const groups: SquadGroup[] = squadGroups.map((state) => ({ state, tasks: tasks.filter((task) => task.state === state && !folded.has(task.key)) }))
    .filter((group) => group.tasks.length > 0);
  for (const { state, tasks: listed } of groups) if (state === 'done') listed.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  return { groups, checks };
}
