import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ActivityItem } from './composer/ui/SessionActivity';
import { useSessionStatus } from '@/sync/sync-context';
import { hasActiveSubagent, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useGoalObjectiveContent, useSessionGoal } from '@/hooks/useSessionGoal';
import { formatGoalTokens } from '@/lib/sessionGoalMetadata';
import { sessionGoalStatusColor, sessionGoalStatusLabelKey } from '@/lib/sessionGoalPresentation';
import { setSessionGoalStatus } from '@/lib/sessionGoalActions';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { Spinner } from '@/components/ui/spinner';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

interface SessionGoalRowProps {
  sessionId: string | null;
  directory?: string;
}

export const SessionGoalRow: React.FC<SessionGoalRowProps> = React.memo(({ sessionId, directory }) => {
  const { t } = useI18n();
  const { goal, enabled } = useSessionGoal(sessionId ?? '', directory);
  const objectiveContent = useGoalObjectiveContent(sessionId ?? '', goal);
  const sessionStatus = useSessionStatus(sessionId ?? '', directory);
  const archived = useGlobalSessionsStore((state) => Boolean(sessionId && state.entityById.get(sessionId)?.time?.archived !== undefined));
  const [busy, setBusy] = React.useState(false);
  const evaluating = Boolean(sessionId && !archived && enabled && goal?.status === 'active' && (!sessionStatus || sessionStatus.type === 'idle'));
  const waitingForSubagents = useGlobalSessionStatusStore((state) => evaluating && hasActiveSubagent(sessionId ?? '', state.activeSessionIds));

  const handleToggleStatus = React.useCallback(async (nextStatus: 'active' | 'paused') => {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      await setSessionGoalStatus(sessionId, directory, nextStatus);
    } catch (error) {
      console.warn('[session-goal] status change failed:', error);
      toast.error(t('chat.goal.toast.actionFailed'));
    } finally {
      setBusy(false);
    }
  }, [sessionId, directory, busy, t]);

  if (!sessionId || !enabled || !goal) {
    return null;
  }

  const usage = goal.tokenBudget
    ? t('chat.goal.usage.tokensWithBudget', {
        used: formatGoalTokens(goal.tokensUsed),
        budget: formatGoalTokens(goal.tokenBudget),
      })
    : (goal.tokensUsed > 0 ? t('chat.goal.usage.tokens', { used: formatGoalTokens(goal.tokensUsed) }) : null);

  const paused = goal.status === 'paused';
  const waitingLabel = t(waitingForSubagents ? 'chat.goal.status.waitingForSubagents' : 'chat.goal.status.evaluating');
  const pauseResume = goal.status === 'active'
    ? { icon: 'pause' as const, labelKey: 'chat.goal.action.pause' as const, tooltipKey: 'contextTooltips.chat.goalPause' as const, next: 'paused' as const }
    : (goal.status === 'paused' || goal.status === 'blocked' || goal.status === 'budgetLimited'
      ? { icon: 'play' as const, labelKey: 'chat.goal.action.resume' as const, tooltipKey: 'contextTooltips.chat.goalResume' as const, next: 'active' as const }
      : null);

  const action = pauseResume ? (
    <Button type="button" variant="ghost" size="sm" disabled={busy}
      onClick={() => void handleToggleStatus(pauseResume.next)}
      onMouseDown={event => event.preventDefault()} aria-label={t(pauseResume.labelKey)}
      title={t(pauseResume.tooltipKey)}>
      <Icon name={pauseResume.icon} className="size-3.5" />
    </Button>
  ) : null;
  const blocked = goal.status === 'blocked' || goal.status === 'budgetLimited';
  return (
    <ActivityItem kind="goal" icon="target" title={t('chat.goal.dialog.titleManage')}
      label={evaluating ? waitingLabel : goal.status === 'active' && objectiveContent ? objectiveContent : t(sessionGoalStatusLabelKey[goal.status])}
      color={sessionGoalStatusColor[goal.status]} quick={action} attention={blocked ? goal.status : undefined}>
    <div
      role="group"
      className="@container flex oc-composer-row min-w-0 items-center gap-2 border-b border-edge ps-3 pe-1.5"
      aria-label={t('chat.goal.row.aria')}
    >
      <Icon name="target" className="size-3.5 flex-shrink-0" style={{ color: sessionGoalStatusColor[goal.status] }} aria-hidden="true" />
      <span dir="auto" className={`${paused || evaluating ? 'min-w-6' : 'min-w-0'} flex-1 truncate oc-ui-start-align typography-meta text-foreground`} title={objectiveContent ?? undefined}>
        {objectiveContent || t('chat.goal.dialog.titleManage')}
      </span>
      {evaluating ? (
        <span className="flex min-w-0 items-center gap-1 typography-meta text-muted-foreground">
          <Spinner className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate" title={waitingLabel}>{waitingLabel}</span>
        </span>
      ) : paused ? (
        <span className="shrink-0 whitespace-nowrap typography-meta text-muted-foreground">
          {t('chat.goal.row.pausedHint')}
        </span>
      ) : (
        <span className="flex-shrink-0 typography-meta text-muted-foreground">
          {t(sessionGoalStatusLabelKey[goal.status])}
        </span>
      )}
      {usage ? (
        <span className={`${paused ? 'hidden min-w-0 max-w-fit flex-1 truncate @md:inline' : 'flex-shrink-0'} typography-meta tabular-nums text-muted-foreground`} title={paused ? usage : undefined}>
          {usage}
        </span>
      ) : null}
      {pauseResume ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleToggleStatus(pauseResume.next)}
                onMouseDown={(event) => event.preventDefault()}
                disabled={busy}
                className="typography-meta shrink-0"
              >
                <Icon name={pauseResume.icon} className="size-3" aria-hidden="true" />
                {t(pauseResume.labelKey)}
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>{t(pauseResume.tooltipKey)}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
    </ActivityItem>
  );
});

SessionGoalRow.displayName = 'SessionGoalRow';
