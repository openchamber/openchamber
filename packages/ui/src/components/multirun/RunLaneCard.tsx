import React from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { Session } from '@/lib/opencode/model';
import type { LaneSummary } from '@/lib/multirun/useLaneSummaries';
import type { LaneStatus } from '@/lib/multirun/laneStatus';
import { getSessionGoal, type SessionGoalStatus } from '@/lib/sessionGoalMetadata';
import { sessionGoalMarkLabelKey, sessionGoalStatusColor } from '@/lib/sessionGoalPresentation';
import { SessionActivityIndicator } from '@/components/session/SessionActivityIndicator';
import { readableReplyText } from '@/components/chat/uiBlocks/replyBlocks';
import { LaneStatusIcon } from './LaneStatusIcon';
import { DiffCount } from '@/components/ui/diff-count';

const costFormatter = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDuration = (milliseconds: number): string => {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
};

function LaneDuration({ session, busy }: { session: Session; busy: boolean }): React.ReactNode {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!busy) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);
  const end = busy ? now : session.time.idle;
  if (!end) return null;
  return <span className="inline-flex items-center gap-1 tabular-nums"><Icon name="time" className="size-3" />{formatDuration(end - session.time.created)}</span>;
}

function LaneGoalMark({ status }: { status: SessionGoalStatus }): React.ReactNode {
  const { t } = useI18n();
  const label = t(sessionGoalMarkLabelKey[status]);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex shrink-0 items-center" role="img" aria-label={label}>
          <Icon name="target" className="size-3.5" style={{ color: sessionGoalStatusColor[status] }} />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

export type RunLaneCardProps = {
  session: Session;
  providerID: string;
  modelLabel: string;
  variantLabel: string | null;
  isFusion: boolean;
  busy: boolean;
  status: LaneStatus;
  unread: boolean;
  summary: LaneSummary | undefined;
  fuseSource: { checked: boolean; selectable: boolean } | null;
  hasWorktree: boolean;
  onToggleFuseSource: () => void;
  onKeep?: () => void;
  onDetach: () => void;
  onArchive: () => void;
  actionsDisabled: boolean;
  pendingAction: 'detach' | 'archive' | null;
  onOpenChat: () => void;
  onOpenDiff: () => void;
};

export function RunLaneCard({
  session,
  providerID,
  modelLabel,
  variantLabel,
  isFusion,
  busy,
  status,
  unread,
  summary,
  fuseSource,
  hasWorktree,
  onToggleFuseSource,
  onKeep,
  onDetach,
  onArchive,
  actionsDisabled,
  pendingAction,
  onOpenChat,
  onOpenDiff,
}: RunLaneCardProps): React.ReactNode {
  const { t } = useI18n();
  const reply = summary?.reply;
  const diff = summary?.diff;
  const excluded = fuseSource !== null && !fuseSource.checked;
  const goal = getSessionGoal(session);
  const replyText = reply?.state === 'ready' ? reply.text : '';
  const replyPreview = React.useMemo(() => readableReplyText(replyText) || replyText, [replyText]);

  let body: React.ReactNode;
  if (status === 'permission') body = <span className="text-foreground">{t('multirun.overview.card.body.permission')}</span>;
  else if (status === 'question') body = <span className="text-foreground">{t('multirun.overview.card.body.question')}</span>;
  else if (busy) body = <span className="text-muted-foreground italic">{t('multirun.overview.card.working')}</span>;
  else if (status === 'failed') {
    const error = reply?.state === 'ready' ? reply.error : null;
    body = <span className="text-[var(--status-error-text)]">{error ?? t('multirun.overview.card.body.failed')}</span>;
  } else if (status === 'notStarted') body = <span className="text-muted-foreground">{t('multirun.overview.card.body.notStarted')}</span>;
  else if (!reply || reply.state === 'loading') body = <span className="text-muted-foreground">…</span>;
  else if (reply.state === 'error') body = <span className="text-muted-foreground">{t('multirun.overview.card.replyUnavailable')}</span>;
  else if (!replyText) {
    body = <span className="text-muted-foreground">{status === 'stopped' ? t('multirun.overview.card.body.stopped') : t('multirun.overview.card.noReply')}</span>;
  } else body = replyPreview;

  let changes: React.ReactNode = null;
  if (diff?.state === 'ready') {
    changes = diff.stat.files === 0
      ? <span>{t('multirun.overview.card.noChanges')}</span>
      : (
        <span className="inline-flex items-center gap-1">
          <DiffCount added={diff.stat.insertions} removed={diff.stat.deletions} />
          <span>· {diff.stat.files === 1
            ? t('multirun.overview.card.filesSingle', { count: diff.stat.files })
            : t('multirun.overview.card.filesPlural', { count: diff.stat.files })}</span>
        </span>
      );
  } else if (diff?.state === 'error') {
    changes = <span>{t('multirun.overview.card.changesUnavailable')}</span>;
  }

  return (
    <div
      role={fuseSource ? 'checkbox' : undefined}
      tabIndex={fuseSource ? 0 : undefined}
      aria-checked={fuseSource ? fuseSource.checked : undefined}
      aria-label={fuseSource ? t('multirun.overview.card.selectAria', { name: modelLabel }) : undefined}
      onClick={fuseSource ? onToggleFuseSource : undefined}
      onKeyDown={fuseSource ? (event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onToggleFuseSource();
        }
      } : undefined}
      className={cn(
        'oc-tile oc-control-focus relative flex min-h-[184px] flex-col gap-2 rounded-[var(--oc-radius-tile)] p-3 text-start outline-none transition-colors',
        isFusion && 'col-span-full min-h-0',
        fuseSource?.selectable && 'oc-tile-hover cursor-pointer',
        fuseSource?.checked && 'shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_45%,transparent)]',
        excluded && 'opacity-50',
        fuseSource && !fuseSource.selectable && 'cursor-not-allowed',
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <ProviderLogo providerId={providerID} className="h-4 w-4 shrink-0" />
        <span className="min-w-0 truncate typography-ui-label font-medium text-foreground">{modelLabel}</span>
        {variantLabel ? (
          <span className="oc-tile-inset shrink-0 rounded-[calc(5px*var(--oc-corners,1))] px-1.5 typography-micro text-muted-foreground">{variantLabel}</span>
        ) : null}
        {goal ? <LaneGoalMark status={goal.status} /> : null}
        <span className="ms-auto inline-flex shrink-0 items-center">
          {fuseSource ? (
            <span
              aria-hidden="true"
              className={cn(
                'oc-control-ink inline-flex size-3.5 items-center justify-center rounded-[calc(4px*var(--oc-corners,1))] border',
                fuseSource.checked ? 'border-transparent bg-[var(--oc-control-solid)] text-[var(--oc-control-ink)]' : 'border-[color-mix(in_srgb,var(--foreground)_40%,var(--interactive-border))]',
              )}
            >
              {fuseSource.checked ? <Icon name="check" className="size-2.5" /> : null}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              {unread && status !== 'working' ? (
                <SessionActivityIndicator state="unread" />
              ) : null}
              <LaneStatusIcon status={status} />
            </span>
          )}
        </span>
      </div>
      <div className={cn('typography-meta text-foreground', isFusion ? 'line-clamp-4' : 'line-clamp-5 flex-1', 'whitespace-pre-line break-words')}>
        {body}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 typography-micro text-muted-foreground">
        {changes}
        <LaneDuration session={session} busy={busy} />
        {session.cost > 0 ? <span>{costFormatter.format(session.cost)}</span> : null}
      </div>
      {fuseSource ? null : (
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="xs"
            onClick={(event) => {
              event.stopPropagation();
              onOpenChat();
            }}
          >
            <Icon name="chat-3" className="size-3.5" />
            {t('multirun.overview.card.openChat')}
          </Button>
          {onKeep ? (
            <Button variant="outline" size="xs" onClick={onKeep}>
              <Icon name="check" className="size-3.5" />
              {t('multirun.overview.card.keep')}
            </Button>
          ) : null}
          {hasWorktree && diff?.state === 'ready' && diff.stat.files > 0 ? (
            <Button
              variant="ghost"
              size="xs"
              onClick={(event) => {
                event.stopPropagation();
                onOpenDiff();
              }}
            >
              <Icon name="arrow-left-right" className="size-3.5" />
              {t('multirun.overview.card.diff')}
            </Button>
          ) : null}
          <span className="ms-auto inline-flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  disabled={actionsDisabled}
                  aria-label={t('multirun.overview.card.detach')}
                  aria-busy={pendingAction === 'detach'}
                  onClick={onDetach}
                >
                  {pendingAction === 'detach' ? <Spinner className="size-3.5" aria-hidden /> : <Icon name="external-link" className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{t('multirun.overview.card.detachHint')}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  disabled={actionsDisabled}
                  aria-label={t('multirun.overview.card.archive')}
                  aria-busy={pendingAction === 'archive'}
                  onClick={onArchive}
                >
                  {pendingAction === 'archive' ? <Spinner className="size-3.5" aria-hidden /> : <Icon name="inbox-archive" className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{t('multirun.overview.card.archive')}</TooltipContent>
            </Tooltip>
          </span>
        </div>
      )}
    </div>
  );
}
