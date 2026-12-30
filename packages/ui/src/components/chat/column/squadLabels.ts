import type { SquadRow } from '@/hooks/usePoolDetails';
import type { useI18n } from '@/lib/i18n';
import type { OverviewState } from './useOverview';

type Translate = ReturnType<typeof useI18n>['t'];
export type Squad = NonNullable<OverviewState['data']>['pools'][number];

const WORDY_KEY = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)+$/i;

export const isFinished = ({ state, closedAt }: Squad) => closedAt !== undefined || state === 'done' || state === 'stopped';

export function squadOutcome(outcome: SquadRow['outcome'], t: Translate) {
  return outcome ? t(`lead.squad.${outcome}`) : '';
}

export function squadTaskTitle(task: SquadRow, tasks: SquadRow[], t: Translate) {
  const title = task.title?.trim();
  if (title && title !== task.key) return title;
  if (WORDY_KEY.test(task.key)) {
    const words = task.key.replace(/[-_]+/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return t('lead.squad.task', { number: tasks.indexOf(task) + 1 });
}

export function squadTitle(pool: Squad, pools: Squad[], t: Translate) {
  const goal = pool.goal.trim();
  if (pool.title?.trim()) return pool.title.trim();
  if (goal.length <= 120 && !goal.includes('\n')) return goal;
  return t('lead.squad.unnamed', { number: pools.length - pools.findIndex(item => item.poolId === pool.poolId) });
}

export const storedPoolId = (id: string) => id.replace(/^squad_/, 'pool_');
