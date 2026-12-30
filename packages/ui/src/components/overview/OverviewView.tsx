import { nodeIdOfLocation } from '@/lib/locations/location';
import { MachineIcon } from '@/components/icon/MachineIcon';
import React from 'react';
import { useOpenReceivedPage } from '@/components/chat/sharePages/received/openReceivedPage';
import { useReceivedPagesStore } from '@/components/chat/sharePages/received/receivedPagesStore';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { SessionActivityDuration } from '@/components/session/SessionActivityDuration';
import { SessionActivityIndicator } from '@/components/session/SessionActivityIndicator';
import { RowMarkTooltip } from '@/components/session/sidebar/sessions/RowMarkTooltip';
import { formatSessionCompactDateLabel } from '@/components/session/sidebar/utils';
import { useOpenTrackerItem } from '@/components/sourceBoard/openTrackerItem';
import { toast } from '@/components/ui';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { getCurrentIntlLocale, useI18n, type I18nKey } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import {
  isNothingLost,
  type OverviewCleanupRow,
  type OverviewDoneSignal,
  type OverviewSessionSections,
  type OverviewWaitingReason,
  type OverviewWorktreeLosses,
} from '@/lib/overview/overviewModel';
import { normalizePath } from '@/lib/pathNormalization';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { getCurrentSessionAssist } from '@/lib/sessionAssistMetadata';
import { getSessionWork, isSessionInWork } from '@/lib/sessionWorkMetadata';
import { cn } from '@/lib/utils';
import { getWorktreeDisplayName } from '@/lib/worktrees/worktreeManager';
import { deleteWithoutTeardownToast } from '@/lib/worktrees/worktreeRemovalFlow';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { settleRunningOperatorChildren } from '@/sync/operator-children-done';
import { OverviewAnswer, OverviewAnswerButton } from './OverviewAnswer';
import { dismissibleWaits, SIGNAL_KEY, VETO_KEY, WAITING_KEY } from './overviewReasons';
import { markOverviewSessionsDone, removeOverviewWorktree, type OverviewRemoveOutcome, type OverviewWorktreeTarget } from './overviewActions';
import { ACTIVITY_KEY } from './overviewActivityLabels';
import { answerableFields, useAskedText, useHeldRows, withOpenRow, useOverviewAnswering, useOverviewData, useOverviewReviewRequests, type OverviewAsk, type OverviewData, type OverviewWorktree } from './useOverviewData';
import { revealPanelQuestion } from '@/lib/workflows/panel';
import { openQuestionOf, openTriggeredRun, useTriggeredRunsAskingYou } from '@/lib/workflows/triggered';

type Layout = 'page' | 'mobile';


type Mark = { icon: IconName; color: string; tint?: boolean };

const WAITING_MARK = {
  permission: { icon: 'shield', color: 'var(--status-warning)', tint: true },
  question: { icon: 'question', color: 'var(--status-warning)', tint: true },
  error: { icon: 'error-warning', color: 'var(--status-error)' },
  conflict: { icon: 'git-pull-request', color: 'var(--pr-blocked)' },
  checks: { icon: 'git-pull-request', color: 'var(--pr-blocked)' },
  waitingOnYou: { icon: 'question', color: 'var(--status-info)' },
  finished: { icon: 'checkbox-circle', color: 'var(--status-success)' },
} satisfies Record<OverviewWaitingReason, Mark>;

const SIGNAL_MARK = {
  merged: { icon: 'git-merge', color: 'var(--pr-merged)' },
  issueClosed: { icon: 'record-circle', color: 'var(--pr-merged)' },
  issueDropped: { icon: 'close-circle', color: 'var(--pr-closed)' },
  hint: { icon: 'sparkling', color: 'var(--status-info)' },
} satisfies Record<OverviewDoneSignal, Mark>;

const NAMED_WAITING = new Set<OverviewWaitingReason>(['permission', 'question', 'error', 'conflict', 'checks', 'waitingOnYou']);

const LEFT_AS_IS_KEY = {
  busy: 'overview.toast.busy',
  inUse: 'overview.toast.inUse',
  unknown: 'overview.toast.unknown',
  changed: 'overview.toast.changed',
} satisfies Record<Exclude<OverviewRemoveOutcome['kind'], 'removed' | 'failed'>, I18nKey>;

type SectionId = 'waiting' | 'running' | 'done' | 'working' | 'cleanup';

const RowMark: React.FC<{ mark: Mark; label: string }> = ({ mark, label }) => (
  <RowMarkTooltip label={label}>
    <span
      aria-label={label}
      className={cn('inline-flex shrink-0 items-center justify-center rounded', mark.tint && 'px-1 py-0.5')}
      style={{ color: mark.color, backgroundColor: mark.tint ? `color-mix(in srgb, ${mark.color} 12%, transparent)` : undefined }}
    >
      <Icon name={mark.icon} className="size-3" />
    </span>
  </RowMarkTooltip>
);

function ReceivedPageWaitTime({ receivedAt }: { receivedAt: number }) {
  const { t } = useI18n();
  const now = useMinuteTickerNow(true);
  return now - receivedAt < 60_000 ? t('common.relative.justNow') : formatSessionCompactDateLabel(receivedAt);
}

const OverviewRow: React.FC<{
  layout: Layout;
  mark?: React.ReactNode;
  title: string;
  strong?: boolean;
  plain?: boolean;
  note?: string | null;
  noteColor?: string;
  sub?: string | null;
  subHidden?: boolean;
  end?: React.ReactNode;
  fixed?: React.ReactNode;
  actions?: React.ReactNode;
  onOpen?: (event: React.MouseEvent) => void;
  settled?: boolean;
  blank?: boolean;
}> = ({ layout, mark, title, strong, plain, note, noteColor, sub, subHidden, end, fixed, actions, onOpen, settled, blank }) => {
  const touch = layout === 'mobile';
  const noteText = note ? (
    <span className={cn('whitespace-nowrap typography-micro text-muted-foreground', touch ? 'max-w-full shrink-0 truncate' : 'shrink-0')} style={noteColor ? { color: noteColor } : undefined}>{note}</span>
  ) : null;
  const fixedPart = fixed ? <span className="shrink-0">{fixed}</span> : null;
  const body = (
    <>
      <span className="flex min-h-6 min-w-0 items-center gap-2">
        <span className="inline-flex w-4 shrink-0 justify-center">{mark}</span>
        <span
          dir="auto"
          className={cn(
            'min-w-0 shrink truncate oc-ui-start-align typography-ui-label text-foreground',
            strong ? 'font-semibold' : plain ? 'font-normal' : 'font-medium',
          )}
        >
          {title}
        </span>
        {touch ? null : noteText}
      </span>
      {touch && (note || end || fixed) ? <span className="flex min-w-0 items-center gap-3 overflow-hidden whitespace-nowrap ps-6 typography-micro tabular-nums text-muted-foreground"><span className="flex min-w-0 items-center gap-3 overflow-hidden empty:hidden">{noteText}{end}</span>{fixedPart}</span> : null}
      {sub ? <span dir="auto" title={sub} className={cn(touch ? 'line-clamp-2 [overflow-wrap:anywhere]' : 'truncate', 'oc-ui-start-align ps-6 typography-micro text-muted-foreground', subHidden && 'invisible')}>{sub}</span> : null}
    </>
  );
  const bodyClass = 'flex min-w-0 flex-1 flex-col gap-0.5 text-start';
  return (
    <div className={cn('group flex min-w-0 items-center gap-4 rounded-lg px-2 py-1.5', blank && 'invisible')}>
      {onOpen && !settled ? (
        <button type="button" onClick={onOpen} className={cn(bodyClass, 'cursor-pointer focus-visible:outline-none')}>{body}</button>
      ) : (
        <div className={bodyClass}>{body}</div>
      )}
      {(end || fixed) && !touch ? <span className="flex min-h-6 shrink-0 items-center gap-3 whitespace-nowrap typography-micro tabular-nums text-muted-foreground">{end}{fixedPart}</span> : null}
      {actions ? (
        <span className={cn('flex min-h-6 shrink-0 items-center gap-1', !touch && 'opacity-70 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100', settled && 'invisible')}>
          {actions}
        </span>
      ) : null}
    </div>
  );
};

const ProjectLabel: React.FC<{ label: string; color: string | null }> = ({ label, color }) => (
  <span className="inline-flex min-w-0 overflow-hidden max-w-44 items-center gap-1.5">
    {color ? <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} /> : null}
    <span dir="auto" className="truncate">{label}</span>
  </span>
);

const Section = React.forwardRef<HTMLElement, {
  label: string;
  count: string;
  action?: React.ReactNode;
  divider: boolean;
  children: React.ReactNode;
}>(({ label, count, action, divider, children }, ref) => (
  <section ref={ref} className={cn('flex min-w-0 scroll-mt-4 flex-col gap-0.5', divider && 'border-t border-edge pt-5')}>
    <div className="mb-0.5 flex min-h-7 items-center gap-2 px-2">
      <span className="typography-ui-label font-medium text-foreground">{label}</span>
      <span className="typography-ui-label tabular-nums text-muted-foreground">{count}</span>
      <span className="flex h-0 flex-1 items-center justify-end">{action}</span>
    </div>
    <div className="flex flex-col">{children}</div>
  </section>
));
Section.displayName = 'OverviewSection';

type DrawnRow = { key: string; props: React.ComponentProps<typeof OverviewRow>; settled?: boolean };

type BulkItem = { key: string; title: string; reason: string };

const BulkConfirmDialog: React.FC<{
  request: { title: string; description: string; action: string; items: BulkItem[]; leftOut: BulkItem[] } | null;
  onSettle: (confirmed: boolean) => void;
}> = ({ request, onSettle }) => {
  const { t } = useI18n();
  const [showLeftOut, setShowLeftOut] = React.useState(false);
  React.useEffect(() => {
    if (!request) setShowLeftOut(false);
  }, [request]);
  const itemLine = (item: BulkItem) => (
    <li key={item.key} className="flex min-w-0 items-baseline gap-2 py-0.5">
      <span dir="auto" className="min-w-0 flex-1 truncate oc-ui-start-align typography-ui-label text-foreground">{item.title}</span>
      <span className="shrink-0 typography-micro text-muted-foreground">{item.reason}</span>
    </li>
  );
  return (
    <Dialog open={request !== null} onOpenChange={(open) => { if (!open) onSettle(false); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          <DialogDescription>{request?.description}</DialogDescription>
        </DialogHeader>
        <ScrollableOverlay as="ul" outerClassName="max-h-64" disableHorizontal>{request?.items.map(itemLine)}</ScrollableOverlay>
        {request && request.leftOut.length > 0 ? (
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => setShowLeftOut((value) => !value)}
              aria-expanded={showLeftOut}
              className="flex items-center gap-1 self-start typography-micro text-muted-foreground transition-colors hover:text-foreground"
            >
              <Icon name="arrow-right-s" className={cn('size-3.5 transition-transform', showLeftOut && 'rotate-90 rtl:-rotate-90')} />
              {t('overview.bulk.leftOut', { count: request.leftOut.length })}
            </button>
            {showLeftOut ? <ScrollableOverlay as="ul" outerClassName="max-h-40" disableHorizontal>{request.leftOut.map(itemLine)}</ScrollableOverlay> : null}
          </div>
        ) : null}
        <DialogFooter>
          <Button size="sm" variant="ghost" autoFocus onClick={() => onSettle(false)}>{t('dialog.common.actions.cancel')}</Button>
          <Button size="sm" onClick={() => onSettle(true)}>{request?.action}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

type BulkRequest = React.ComponentProps<typeof BulkConfirmDialog>['request'];

function useBulkConfirm() {
  const [request, setRequest] = React.useState<BulkRequest>(null);
  const pending = React.useRef<((confirmed: boolean) => void) | null>(null);
  React.useEffect(() => () => pending.current?.(false), []);
  const settle = React.useCallback((confirmed: boolean) => {
    const resolve = pending.current;
    pending.current = null;
    setRequest(null);
    resolve?.(confirmed);
  }, []);
  const ask = React.useCallback((next: NonNullable<BulkRequest>) => {
    pending.current?.(false);
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
      setRequest(next);
    });
  }, []);
  return { ask, dialog: <BulkConfirmDialog request={request} onSettle={settle} /> };
}

const removalTarget = (data: OverviewData, session: Session): OverviewWorktree | null => {
  const entry = data.worktreeOf(session);
  if (!entry || entry.pr !== 'merged' || data.isWorktreeInUse(entry.worktree.path)) return null;
  const git = data.gitOf(entry.worktree.path);
  if (!git || !isNothingLost(git.losses)) return null;
  const othersInWork = data.sessionsIn(entry.worktree.path)
    .some((other) => other.id !== session.id && !other.parentID && isSessionInWork(other));
  return othersInWork ? null : entry;
};

type WorkingRow = OverviewSessionSections['working'][number];

type ProjectGroup = { label: string; color: string | null; rows: WorkingRow[]; stalled: number };

const groupByProject = (data: OverviewData, sections: OverviewSessionSections): ProjectGroup[] => {
  const groups = new Map<string, ProjectGroup>();
  for (const row of [...sections.working, ...sections.stalled]) {
    const project = data.projectOf(row.session);
    let group = groups.get(project.label);
    if (!group) {
      group = { label: project.label, color: project.color, rows: [], stalled: 0 };
      groups.set(project.label, group);
    }
    group.rows.push(row);
    if (row.stalled) group.stalled += 1;
  }
  return [...groups.values()].sort((left, right) => right.rows.length - left.rows.length);
};

export function OverviewPage({ layout, onLeave }: { layout: Layout; onLeave: () => void }): React.ReactNode {
  const { t } = useI18n();
  const waitingPages = useReceivedPagesStore((state) => state.waitingForAnswer);
  const openReceivedPage = useOpenReceivedPage();
  const data = useOverviewData();
  const entityById = useGlobalSessionsStore((state) => state.entityById);
  const workEnabled = useUIStore((state) => state.sessionWorkEnabled);
  const reviews = useOverviewReviewRequests();
  const askingRuns = useTriggeredRunsAskingYou();
  const openTrackerItem = useOpenTrackerItem();
  const setCurrentSession = useSessionUIStore((state) => state.setCurrentSession);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const { ask, dialog: bulkDialog } = useBulkConfirm();
  const [pending, setPending] = React.useState<ReadonlySet<string>>(new Set());
  const [reviewsOpen, setReviewsOpen] = React.useState(false);
  const [openProjects, setOpenProjects] = React.useState<ReadonlySet<string>>(new Set());
  const sectionRefs = React.useRef(new Map<SectionId, HTMLElement>());
  const askedOf = useAskedText();
  const { open, answer, close, closeOnEscape, dropClickAfterReply } = useOverviewAnswering();
  const { sections } = data;
  const mobile = layout === 'mobile';

  const run = React.useCallback(async (keys: readonly string[], task: () => Promise<void>) => {
    setPending((current) => new Set([...current, ...keys]));
    try {
      await task();
    } finally {
      setPending((current) => {
        const next = new Set(current);
        for (const key of keys) next.delete(key);
        return next;
      });
    }
  }, []);

  const titleOf = React.useCallback((session: Session) => session.title || t('sessions.sidebar.session.untitled'), [t]);
  const recapOf = (session: Session) => getCurrentSessionAssist(session)?.recap || null;
  const listedSessions = [
    ...sections.waiting, ...sections.running, ...sections.done, ...sections.working, ...sections.stalled,
  ].map((row) => row.session);
  const manyProjects = new Set(listedSessions.map((session) => data.projectOf(session).label)).size > 1;
  const endOf = (session: Session, time: React.ReactNode = formatSessionCompactDateLabel(session.time.updated), project = manyProjects) => {
    const entry = data.projectOf(session);
    const machine = data.machineOf(session);
    return { fixed: time, end: (
      <>
        {project ? <ProjectLabel label={entry.label} color={entry.color} /> : null}
        {machine ? (
          <span className="inline-flex min-w-0 overflow-hidden max-w-32 items-center gap-1">
            <MachineIcon nodeId={nodeIdOfLocation(session.directory)} className="size-3 shrink-0" aria-hidden="true" />
            <span dir="auto" className="truncate">{machine}</span>
          </span>
        ) : null}
      </>
    ) };
  };

  const openSession = (session: Session) => {
    const directory = normalizePath(resolveGlobalSessionDirectory(session));
    setCurrentSession(session.id, directory ?? undefined);
    onLeave();
    revealPanelQuestion(session.id, directory ?? null);
  };

  const markDone = (sessions: Session[]) => run(sessions.map((session) => session.id), async () => {
    if (!await settleRunningOperatorChildren(sessions.map((session) => session.id))) return;
    const failed = await markOverviewSessionsDone(sessions);
    for (const session of failed) toast.error(t('overview.toast.doneFailed', { title: titleOf(session) }));
  });

  const removeOne = async (target: OverviewWorktreeTarget, agreed: OverviewWorktreeLosses, skipTeardown = false) => {
    const name = worktreeName(target);
    const isStartRuntime = captureRuntimeInstance();
    const outcome = await removeOverviewWorktree({ target, agreed, skipTeardown });
    if (outcome.kind === 'removed') {
      toast.success(t('overview.toast.removed', { name }));
    } else if (outcome.kind === 'failed') {
      toast.error(t('overview.toast.removeFailed', { name }), {
        description: outcome.error.message,
        ...deleteWithoutTeardownToast(outcome.error, t('sessions.sidebar.sessionDialogs.worktree.deleteWithoutTeardown'), () => {
          void removeWorktree(target, agreed, true);
        }, isStartRuntime),
      });
    } else {
      toast.info(t(LEFT_AS_IS_KEY[outcome.kind], { name }));
    }
  };

  const removeWorktree = (target: OverviewWorktreeTarget, agreed: OverviewWorktreeLosses, skipTeardown = false) => run([target.worktree.path], async () => {
    await removeOne(target, agreed, skipTeardown);
    data.refreshGit();
  });

  const listFormat = new Intl.ListFormat(getCurrentIntlLocale(), { type: 'conjunction' });
  const lossLines = (losses: OverviewWorktreeLosses): string[] => {
    const lines: string[] = [];
    if (losses.uncommittedFiles === 1) lines.push(t('overview.losses.uncommittedOne'));
    else if (losses.uncommittedFiles > 1) lines.push(t('overview.losses.uncommittedMany', { count: losses.uncommittedFiles }));
    if (losses.unpushed === true) lines.push(t('overview.losses.unpushed'));
    else if (losses.unpushed === null) lines.push(t('overview.losses.unknown'));
    return lines;
  };

  const removeWithLosses = async (row: OverviewCleanupRow) => {
    const confirmed = await confirm({
      title: t('overview.removeRisky.title', { name: worktreeName(row.facts) }),
      message: [t('overview.removeRisky.message'), ...lossLines(row.losses).map((line) => `• ${line}`)].join('\n'),
      action: t('overview.action.remove'),
      destructive: true,
    });
    if (confirmed) await removeWorktree(row.facts, row.losses);
  };

  const removalTooltip = (target: OverviewWorktreeTarget) => {
    const count = data.sessionsIn(target.worktree.path).length;
    const name = worktreeName(target);
    if (count === 0) return t('overview.action.removeHintNoSessions', { name });
    return count === 1 ? t('overview.action.removeHintOne', { name }) : t('overview.action.removeHintMany', { name, count });
  };

  const openButton = (session: Session) => (
    <Button size="xs" variant="ghost" onClick={() => openSession(session)}>{t('overview.action.open')}</Button>
  );

  const doneButton = (session: Session) => (
    <Button size="xs" variant="ghost" disabled={pending.has(session.id)} aria-busy={pending.has(session.id) || undefined} onClick={() => void markDone([session])}>
      <ButtonFeedback state={pending.has(session.id) ? 'pending' : null}>{t('overview.action.done')}</ButtonFeedback>
    </Button>
  );

  const removeButton = (target: OverviewWorktreeTarget, onClick: () => void, variant: 'outline' | 'ghost' = 'outline') => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="xs" variant={variant} disabled={pending.has(target.worktree.path)} aria-busy={pending.has(target.worktree.path) || undefined} onClick={onClick}>
          <ButtonFeedback state={pending.has(target.worktree.path) ? 'pending' : null}>{t('overview.action.remove')}</ButtonFeedback>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-72">{removalTooltip(target)}</TooltipContent>
    </Tooltip>
  );

  const guessedWaits = dismissibleWaits(sections, { workEnabled, answeringId: open?.session.id });
  const bulkDoneRows = [...sections.done, ...guessedWaits];
  const bulkDone = async () => {
    const items = bulkDoneRows.map((row) => ({ key: row.session.id, title: titleOf(row.session), reason: t(row.section === 'done' ? SIGNAL_KEY[row.signal] : WAITING_KEY[row.reason]) }));
    const leftOut = data.leftOut.map((row) => ({ key: row.session.id, title: titleOf(row.session), reason: row.veto ? t(VETO_KEY[row.veto]) : '' }));
    const confirmed = await ask({
      title: t('overview.bulkDone.titleMany', { count: items.length }),
      description: t('overview.bulkDone.description'),
      action: t('overview.action.done'),
      items,
      leftOut,
    });
    if (confirmed) await markDone(bulkDoneRows.map((row) => row.session));
  };

  const doneAllButton = bulkDoneRows.length > 1 ? (
    <Button size="xs" variant="outline" onClick={() => void bulkDone()}>{t('overview.action.doneAll')}</Button>
  ) : null;

  const cleanupReason = (row: OverviewCleanupRow) => (isNothingLost(row.losses)
    ? t(row.kind === 'merged' ? 'overview.cleanup.merged' : 'overview.cleanup.stale')
    : listFormat.format(lossLines(row.losses)));

  const safeCleanup = data.cleanup.filter((row) => isNothingLost(row.losses));
  const bulkRemove = async () => {
    const asItem = (row: OverviewCleanupRow) => ({ key: row.facts.worktree.path, title: worktreeName(row.facts), reason: cleanupReason(row) });
    const confirmed = await ask({
      title: t('overview.bulkRemove.titleMany', { count: safeCleanup.length }),
      description: t('overview.bulkRemove.description'),
      action: t('overview.action.remove'),
      items: safeCleanup.map(asItem),
      leftOut: data.cleanup.filter((row) => !isNothingLost(row.losses)).map(asItem),
    });
    if (!confirmed) return;
    await run(safeCleanup.map((row) => row.facts.worktree.path), async () => {
      for (const row of safeCleanup) await removeOne(row.facts, row.losses);
    });
    data.refreshGit();
  };

  const waitingPageRows = waitingPages.map((page): DrawnRow => {
    const title = page.title || t('chat.sharedPage.untitled');
    return {
      key: `page:${page.receivedId}`,
      props: {
        layout,
        mark: <RowMark mark={{ icon: 'pages', color: 'var(--status-warning)', tint: true }} label={t('chat.sharedPage.status.waiting')} />,
        strong: true,
        title,
        sub: t('chat.sharedPage.account.from', { label: page.sender.label }),
        fixed: page.createdAt > 0 ? <ReceivedPageWaitTime receivedAt={page.createdAt} /> : null,
        onOpen: () => { onLeave(); openReceivedPage(page.receivedId, title); },
      },
    };
  });
  const waitingRows: DrawnRow[] = [
    ...withOpenRow(sections.waiting, open).map((row): DrawnRow => {
      const area = open?.session.id === row.session.id ? open : null;
      const now = area?.gone ? data.asks.get(row.session.id) : undefined;
      const also = area && !area.gone ? data.waitingUnder(row.session.id) : undefined;
      const reason = !area ? row.reason : now?.kind === 'permission' ? 'permission' : 'question';
      const asks = reason === 'permission' || reason === 'question';
      const ask: OverviewAsk | undefined = area ? now ?? { kind: 'form', request: area.form } : asks ? data.asks.get(row.session.id) : undefined;
      const sub = ask ? askedOf(ask) : reason === 'finished' || reason === 'waitingOnYou' ? recapOf(row.session) : null;
      const dismissible = guessedWaits.includes(row);
      const answerable = area?.form ?? (ask?.kind === 'form' && answerableFields(ask.request) ? ask.request : null);
      const named = NAMED_WAITING.has(reason) ? t(WAITING_KEY[reason]) : null;
      const note = also ? [
        also.permission ? t(WAITING_KEY.permission) : null,
        also.forms > 1 ? t('overview.row.questions', { count: also.questions }) : named,
      ].filter(Boolean).join(' · ') : named;
      return {
        key: row.session.id,
        props: {
          layout,
          mark: reason === 'finished'
            ? <SessionActivityIndicator state="unread" tooltip />
            : <RowMark mark={WAITING_MARK[reason]} label={t(WAITING_KEY[reason])} />,
          strong: true,
          title: titleOf(row.session),
          note,
          noteColor: asks ? undefined : WAITING_MARK[reason].color,
          sub,
          ...endOf(row.session, undefined, manyProjects && !(mobile && reason === 'waitingOnYou')),
          actions: (
            <>
              {row.pr?.url ? (
                <Button size="xs" variant="ghost" onClick={(event) => openTrackerItem(row.pr?.url ?? '', resolveGlobalSessionDirectory(row.session), event)}>
                  {t('overview.action.openPr')}
                </Button>
              ) : null}
              {dismissible ? doneButton(row.session) : null}
              {answerable ? (
                <OverviewAnswerButton rowId={row.session.id} expanded={area !== null} onClick={() => (area ? close() : answer(row.session, answerable))} />
              ) : mobile && dismissible ? null : openButton(row.session)}
            </>
          ),
          onOpen: () => openSession(row.session),
        },
      };
    }),
    ...askingRuns.map((run): DrawnRow => ({
      key: `run:${run.id}`,
      props: {
        layout,
        mark: <RowMark mark={WAITING_MARK.question} label={t('workflows.needsYou.question')} />,
        strong: true,
        title: run.name,
        note: t('workflows.needsYou.question'),
        sub: openQuestionOf(run)?.question ?? null,
        actions: <Button size="xs" variant="ghost" onClick={() => { openTriggeredRun(run); onLeave(); }}>{t('overview.action.answer')}</Button>,
        onOpen: () => { openTriggeredRun(run); onLeave(); },
      },
    })),
    ...waitingPageRows,
  ];
  const drawn = useHeldRows(data.ready ? waitingRows : [], data.ready && open !== null);
  const contentClass = cn('mx-auto flex w-full flex-col', mobile ? 'gap-5 px-2 pt-4' : 'max-w-[52rem] gap-6 px-8 py-8');
  const sessionsPendingLabel = data.failed ? t('sessions.sidebar.group.empty.loadFailed') : t('sessions.sidebar.group.empty.loadingSessions');
  if (!data.ready && waitingPageRows.length === 0) {
    return (
      <div data-overview-page className="flex h-full items-center justify-center text-muted-foreground typography-ui-label">
        {sessionsPendingLabel}
      </div>
    );
  }
  if (!data.ready) {
    return (
      <ScrollableOverlay outerClassName="h-full" disableHorizontal>
        <div data-overview-page className={contentClass}>
          <Section label={t('overview.section.waiting')} count={String(waitingPageRows.length)} divider={false}>
            {waitingPageRows.map((row) => <OverviewRow key={row.key} {...row.props} />)}
          </Section>
          <p className="px-2 typography-ui-label text-muted-foreground">{sessionsPendingLabel}</p>
        </div>
      </ScrollableOverlay>
    );
  }

  const workingCount = sections.working.length + sections.stalled.length;
  const groups = groupByProject(data, sections);
  const groupOpen = (group: ProjectGroup) => groups.length === 1 || openProjects.has(group.label);
  const toggleGroup = (label: string) => setOpenProjects((current) => {
    const next = new Set(current);
    if (!next.delete(label)) next.add(label);
    return next;
  });
  const drawnElsewhere = new Set([...sections.running, ...sections.done, ...groups.filter(groupOpen).flatMap((group) => group.rows)].map((row) => row.session.id));
  const movedAway = (row: DrawnRow) => Boolean(row.settled) && (drawnElsewhere.has(row.key) || getSessionWork(entityById.get(row.key))?.state === 'done');
  const waitingCount = drawn.filter((row) => !movedAway(row)).length;

  type CountEntry = { id: SectionId; count: number; one: I18nKey; many: I18nKey; color: string };
  const counts = ([
    { id: 'waiting', count: waitingCount, one: 'overview.count.waitingOne', many: 'overview.count.waitingMany', color: 'var(--status-error)' },
    { id: 'running', count: sections.running.length, one: 'overview.count.runningOne', many: 'overview.count.runningMany', color: 'var(--status-info)' },
    { id: 'done', count: sections.done.length, one: 'overview.count.doneOne', many: 'overview.count.doneMany', color: 'var(--pr-merged)' },
    { id: 'working', count: workingCount, one: 'overview.count.workingOne', many: 'overview.count.workingMany', color: 'var(--muted-foreground)' },
    { id: 'cleanup', count: data.cleanup.length, one: 'overview.count.cleanupOne', many: 'overview.count.cleanupMany', color: 'var(--muted-foreground)' },
  ] satisfies CountEntry[]).filter((entry) => entry.count > 0);
  const jumpTo = (id: SectionId) => sectionRefs.current.get(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const sectionRef = (id: SectionId) => (node: HTMLElement | null) => {
    if (node) sectionRefs.current.set(id, node);
    else sectionRefs.current.delete(id);
  };

  const shown: React.ReactNode[] = [];
  const add = (render: (divider: boolean) => React.ReactNode) => shown.push(render(shown.length > 0));

  if (drawn.length > 0 || reviews.items.length > 0) add((divider) => (
    <Section key="waiting" ref={sectionRef('waiting')} divider={divider} label={t('overview.section.waiting')} count={String(waitingCount)} action={sections.done.length === 0 ? doneAllButton : null}>
      {drawn.map((row) => (
        <React.Fragment key={row.key}>
          <OverviewRow {...row.props} settled={row.settled} blank={movedAway(row)} />
          {open && row.key === open.session.id ? <OverviewAnswer key={open.form.id} layout={layout} area={open} onClose={() => close(open.form)} onOpen={() => openSession(open.session)} /> : null}
        </React.Fragment>
      ))}
      {reviews.items.length > 0 ? (
        <>
          <OverviewRow
            layout={layout}
            mark={<Icon name="git-pull-request" className="size-3 text-muted-foreground" />}
            plain
            title={t('overview.reviews.summary', { count: reviews.hasMore ? `${reviews.items.length}+` : String(reviews.items.length) })}
            end={mobile ? null : <Icon name="arrow-right-s" className={cn('size-4 transition-transform', reviewsOpen && 'rotate-90 rtl:-rotate-90')} />}
            actions={mobile ? <Icon name="arrow-right-s" className={cn('size-4 transition-transform', reviewsOpen && 'rotate-90 rtl:-rotate-90')} /> : null}
            onOpen={() => setReviewsOpen((value) => !value)}
          />
          {reviewsOpen ? reviews.items.map((request) => (
            <OverviewRow
              key={request.url}
              layout={layout}
              title={request.title}
              end={<span className="truncate">{`${request.repo} #${request.number}`}</span>}
              onOpen={(event) => openTrackerItem(request.url, request.directory, event)}
            />
          )) : null}
        </>
      ) : null}
    </Section>
  ));

  if (sections.running.length > 0) add((divider) => (
    <Section key="running" ref={sectionRef('running')} divider={divider} label={t('overview.section.running')} count={String(sections.running.length)}>
      {sections.running.map((row) => (
        <OverviewRow
          key={row.session.id}
          layout={layout}
          mark={<SessionActivityIndicator state={row.activity} tooltip />}
          title={titleOf(row.session)}
          note={t(ACTIVITY_KEY[row.activity])}
          {...endOf(row.session, <SessionActivityDuration sessionId={row.session.id} running />)}
          actions={openButton(row.session)}
          onOpen={() => openSession(row.session)}
        />
      ))}
    </Section>
  ));

  if (sections.done.length > 0) add((divider) => (
    <Section
      key="done"
      ref={sectionRef('done')}
      divider={divider}
      label={t('overview.section.done')}
      count={String(sections.done.length)}
      action={doneAllButton}
    >
      {sections.done.map((row) => {
        const target = removalTarget(data, row.session);
        return (
          <OverviewRow
            key={row.session.id}
            layout={layout}
            mark={<RowMark mark={SIGNAL_MARK[row.signal]} label={t(SIGNAL_KEY[row.signal])} />}
            title={titleOf(row.session)}
            note={t(SIGNAL_KEY[row.signal])}
            noteColor={SIGNAL_MARK[row.signal].color}
            sub={recapOf(row.session)}
            {...endOf(row.session)}
            actions={(
              <>
                {doneButton(row.session)}
                {target ? removeButton(target, () => void removeWorktree(target, { uncommittedFiles: 0, unpushed: false })) : null}
              </>
            )}
            onOpen={() => openSession(row.session)}
          />
        );
      })}
    </Section>
  ));

  const workingRow = (row: WorkingRow) => (
    <OverviewRow
      key={row.session.id}
      layout={layout}
      title={titleOf(row.session)}
      plain
      note={row.veto ? t(VETO_KEY[row.veto]) : row.stalled ? t('overview.row.stalled') : null}
      noteColor={row.veto ? 'var(--status-warning)' : undefined}
      {...endOf(row.session, undefined, false)}
      actions={doneButton(row.session)}
      onOpen={() => openSession(row.session)}
    />
  );

  if (workingCount > 0) add((divider) => (
    <Section key="working" ref={sectionRef('working')} divider={divider} label={t('overview.section.working')} count={String(workingCount)}>
      {groups.map((group) => {
        const open = groupOpen(group);
        const stats = [
          group.rows.length === 1 ? t('overview.count.workingOne') : t('overview.count.workingMany', { count: group.rows.length }),
          ...(group.stalled > 0 ? [group.stalled === 1 ? t('overview.count.stalledOne') : t('overview.count.stalledMany', { count: group.stalled })] : []),
        ];
        return (
          <div key={group.label} className="flex flex-col">
            {groups.length > 1 ? (
              <OverviewRow
                layout={layout}
                mark={<Icon name="arrow-right-s" className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-90 rtl:-rotate-90')} />}
                title={group.label}
                end={<span className="flex items-center gap-3">{stats.map((stat) => <span key={stat}>{stat}</span>)}</span>}
                onOpen={() => toggleGroup(group.label)}
              />
            ) : null}
            {open ? <div className={cn('flex flex-col', groups.length > 1 && 'ps-6')}>{group.rows.map((row) => workingRow(row))}</div> : null}
          </div>
        );
      })}
    </Section>
  ));

  if (data.cleanup.length > 0) add((divider) => (
    <Section
      key="cleanup"
      ref={sectionRef('cleanup')}
      divider={divider}
      label={t('overview.section.cleanup')}
      count={String(data.cleanup.length)}
      action={safeCleanup.length > 1 ? (
        <Button size="xs" variant="outline" onClick={() => void bulkRemove()}>{t('overview.action.removeAllCount', { count: safeCleanup.length })}</Button>
      ) : null}
    >
      {data.cleanup.map((row) => {
        const safe = isNothingLost(row.losses);
        return (
          <OverviewRow
            key={row.facts.worktree.path}
            layout={layout}
            mark={<Icon name="git-branch" className="size-3 text-muted-foreground" />}
            plain
            title={worktreeName(row.facts)}
            note={cleanupReason(row)}
            noteColor={safe ? (row.kind === 'merged' ? 'var(--pr-merged)' : undefined) : 'var(--status-warning)'}
            fixed={<span className={cn('block truncate', mobile && 'max-w-20')}>{row.facts.project.path.split('/').pop()}</span>}
            actions={removeButton(row.facts, () => void (safe ? removeWorktree(row.facts, row.losses) : removeWithLosses(row)), 'ghost')}
          />
        );
      })}
    </Section>
  ));

  return (
    <ScrollableOverlay outerClassName="h-full" style={mobile ? { paddingBottom: 'calc(1rem + var(--oc-safe-area-bottom, 0px))' } : undefined} disableHorizontal>
      <div data-overview-page className={contentClass} onKeyDown={closeOnEscape} onClickCapture={dropClickAfterReply}>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-2">
          {counts.length === 0 ? (
            <span className="typography-ui-label text-foreground">{t('overview.count.calm')}</span>
          ) : counts.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => jumpTo(entry.id)}
              className="inline-flex items-center gap-1.5 typography-ui-label text-foreground/80 transition-colors hover:text-foreground"
            >
              <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
              <span className="tabular-nums">{entry.count === 1 ? t(entry.one) : t(entry.many, { count: entry.count })}</span>
            </button>
          ))}
        </div>
        {shown}
      </div>
      {confirmDialog}
      {bulkDialog}
    </ScrollableOverlay>
  );
}

const worktreeName = (target: OverviewWorktreeTarget): string => target.worktree.branch?.trim() || getWorktreeDisplayName(target.worktree);

export function OverviewView(): React.ReactNode {
  const open = useUIStore((state) => state.isOverviewOpen);
  const leave = React.useCallback(() => useUIStore.getState().setOverviewOpen(false), []);
  if (!open) return null;
  return (
    <div className="absolute inset-0 z-10 bg-background">
      <OverviewPage layout="page" onLeave={leave} />
    </div>
  );
}
