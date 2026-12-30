import type { SquadRow } from '@/hooks/usePoolDetails';
import type { useI18n } from '@/lib/i18n';
import type { OverviewState } from './useOverview';

type Translate = ReturnType<typeof useI18n>['t'];
export type Squad = NonNullable<OverviewState['data']>['pools'][number];

export const isFinished = ({ state, closedAt }: Squad) => closedAt !== undefined || state === 'done' || state === 'stopped';

export function squadOutcome(outcome: SquadRow['outcome'], t: Translate) {
  return outcome ? t(`lead.squad.${outcome}`) : '';
}

export function squadTaskTitle(task: SquadRow, t: Translate) {
  const title = task.title?.trim();
  return title && title !== task.key && !/^task\s*\d+$/i.test(title) ? title : t('subagents.panel.task');
}

export function squadTitle(pool: Squad, t: Translate) {
  const goal = pool.goal.trim();
  if (pool.title?.trim()) return pool.title.trim();
  if (goal && goal.length <= 120 && !goal.includes('\n')) return goal;
  return t('memoryDebugPanel.common.untitled');
}

export const storedPoolId = (id: string) => id.replace(/^squad_/, 'pool_');
