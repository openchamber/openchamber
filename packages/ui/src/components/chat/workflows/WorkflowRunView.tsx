import React from 'react';

import { formatTelemetryDuration } from '@/components/chat/work-status/telemetry';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { ContextPanelHeaderToolbar } from '@/components/layout/contextPanelHeaderSlot';
import { useToolbarFit } from '@/components/views/useDiffToolbarFit';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n/messages/en';
import { copyTextToClipboard } from '@/lib/clipboard';
import { cn } from '@/lib/utils';
import { deleteWorkflowRun } from '@/lib/workflows/api';
import { canResumeWorkflowRun, isWorkflowRunOpen, openWorkflowQuestions, type WorkflowRun, type WorkflowRunDetail } from '@/lib/workflows/model';
import { useWorkflowPanelStore } from '@/lib/workflows/panel';
import { resultCopyText } from '@/lib/workflows/resultModel';
import { useWorkflowRunDetail } from '@/lib/workflows/runDetail';
import { runGroupOf, useWorkflowRunsStore } from '@/lib/workflows/store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { WorkflowAgentsView } from './WorkflowAgentsView';
import { WorkflowLiveColumn } from './WorkflowLiveColumn';
import { WorkflowResultView } from './WorkflowResultView';
import { WorkflowScriptView } from './WorkflowScriptView';
import { useOwnerLabel, useRunOrigin, useRunTimeLabel, type SessionTitles } from './workflowRunLabels';
import { useWorkflowRunAction, workflowRunLook } from './workflowRunPresentation';

type Tab = 'progress' | 'result' | 'script';

const TABS: readonly { id: Tab; icon: IconName; labelKey: I18nKey; tooltipKey: I18nKey }[] = [
  { id: 'progress', icon: 'flow-chart', labelKey: 'workflows.panel.view.progress', tooltipKey: 'contextTooltips.workspace.workflow.view.agents' },
  { id: 'result', icon: 'checkbox-circle', labelKey: 'workflows.panel.view.result', tooltipKey: 'contextTooltips.workspace.workflow.view.result' },
  { id: 'script', icon: 'code-sslash', labelKey: 'workflows.panel.view.script', tooltipKey: 'contextTooltips.workspace.workflow.view.script' },
];

const HEADER_FIT = {
  steps: ['data-workflows-header-compact', 'data-workflows-header-tight', 'data-workflows-header-narrow'],
} as const;

const firstTab = (run: WorkflowRun): Tab => (run.state === 'completed' ? 'result' : 'progress');

const RunActions: React.FC<{ run: WorkflowRun; onRunAgain: () => void }> = ({ run, onRunAgain }) => {
  const { t } = useI18n();
  const { pending, act } = useWorkflowRunAction();
  const busy = pending === run.id;
  const action = (labelKey: I18nKey, tooltipKey: I18nKey, icon: IconName, onClick: () => void, variant: 'default' | 'outline' = 'outline') => (
    <ButtonTooltip key={labelKey} label={t(tooltipKey)} side="bottom" className="shrink-0">
      <Button type="button" size="sm" variant={variant} disabled={busy} onClick={onClick} aria-label={t(labelKey)}>
        <Icon name={icon} className="size-3.5" />
        <span className="workflows-header__action-label">{t(labelKey)}</span>
      </Button>
    </ButtonTooltip>
  );
  if (run.state === 'awaiting-approval') {
    return (
      <>
        {action('chat.workflow.action.run', 'contextTooltips.workspace.workflow.approve', 'play', () => act(run.id, 'approve'), 'default')}
        {action('chat.workflow.action.decline', 'contextTooltips.workspace.workflow.decline', 'close', () => act(run.id, 'decline'))}
      </>
    );
  }
  if (run.state === 'running' || run.state === 'waiting') return action('chat.workflow.action.stop', 'contextTooltips.workspace.workflow.stop', 'stop', () => act(run.id, 'stop'));
  if (canResumeWorkflowRun(run)) return action('chat.workflow.action.resume', 'contextTooltips.workspace.workflow.resume', 'restart', () => act(run.id, 'resume'));
  return action('workflows.panel.run.again', 'workflows.panel.run.againTooltip', 'refresh', onRunAgain);
};

const RunMenu: React.FC<{ run: WorkflowRun; onRunAgain: () => void; onOpenOwner: (() => void) | null; copyText: { text: string; json: boolean } | null }> = ({ run, onRunAgain, onOpenOwner, copyText }) => {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirmDialog();
  const open = isWorkflowRunOpen(run);
  const deleteRun = async () => {
    const confirmed = await confirm({
      title: t('workflows.panel.delete.title', { name: run.name }),
      message: t('workflows.panel.delete.message'),
      action: t('workflows.panel.delete.confirm'),
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await deleteWorkflowRun(run.id);
      useWorkflowRunsStore.getState().remove(runGroupOf(run), run.id);
    } catch (error) {
      toast.error(t('workflows.panel.delete.failed'), { description: error instanceof Error ? error.message : undefined });
    }
  };
  const again = !open && canResumeWorkflowRun(run);
  const copyResult = async () => {
    if (!copyText) return;
    const result = await copyTextToClipboard(copyText.text);
    if (result.ok) toast.success(t('workflows.panel.copied'));
    else toast.error(result.error);
  };
  if (!again && !onOpenOwner && !copyText && open) return null;
  return (
    <>
      {dialog}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="ghost" aria-label={t('workflows.panel.run.more')} className="oc-quiet-icon shrink-0">
                <Icon name="more" className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>{t('workflows.panel.run.more')}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end">
          {again ? (
            <DropdownMenuItem onSelect={onRunAgain}>
              <Icon name="refresh" className="size-3.5 shrink-0" />
              {t('workflows.panel.run.again')}
            </DropdownMenuItem>
          ) : null}
          {copyText ? (
            <DropdownMenuItem onSelect={() => void copyResult()}>
              <Icon name="file-copy" className="size-3.5 shrink-0" />
              {t(copyText.json ? 'workflows.panel.result.copy' : 'workflows.panel.result.copyText')}
            </DropdownMenuItem>
          ) : null}
          {onOpenOwner ? (
            <DropdownMenuItem onSelect={onOpenOwner}>
              <Icon name="chat-4" className="size-3.5 shrink-0" />
              {t('workflows.panel.agent.openSession')}
            </DropdownMenuItem>
          ) : null}
          {open ? null : (
            <>
              {again || onOpenOwner || copyText ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem variant="destructive" onSelect={() => void deleteRun()}>
                <Icon name="delete-bin" className="size-3.5 shrink-0" />
                {t('workflows.panel.delete.action')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};

type RunViewProps = {
  run: WorkflowRun;
  directory: string | null;
  savedDirectory: string | null;
  wide: boolean;
  lead: React.ReactNode;
  sessionId: string | null;
  titles: SessionTitles;
  onRunAgain: (run: WorkflowRun, detail: WorkflowRunDetail | null) => void;
};

export const WorkflowRunView: React.FC<RunViewProps> = ({ run, directory, savedDirectory, wide, lead, sessionId, titles, onRunAgain }) => {
  const { t } = useI18n();
  const [tab, setTab] = React.useState<Tab>(() => firstTab(run));
  const [selectedAgent, setSelectedAgent] = React.useState<string | null>(null);
  const revealed = useWorkflowPanelStore((state) => state.revealed);
  const [shownReveal, setShownReveal] = React.useState(revealed);
  if (shownReveal !== revealed) {
    setShownReveal(revealed);
    setTab(openWorkflowQuestions(run).length > 0 ? 'progress' : firstTab(run));
  }
  const { detail, failed } = useWorkflowRunDetail(run, savedDirectory, tab !== 'progress' || !isWorkflowRunOpen(run));
  const headerRef = React.useRef<HTMLDivElement | null>(null);
  useToolbarFit(headerRef, HEADER_FIT);
  const origin = useRunOrigin(titles);
  const timeLabel = useRunTimeLabel();
  const look = workflowRunLook(openWorkflowQuestions(run).length > 0 ? 'waiting' : run.state);
  const owner = run.parentSessionId;
  const live = wide && (run.state === 'running' || run.state === 'waiting');
  const failedAgent = run.state === 'failed' ? run.agents.find((agent) => agent.state === 'failed')?.key ?? null : null;
  const ownerLabel = useOwnerLabel();
  const openOwner = owner && owner !== sessionId && !titles(owner).deleted ? () => {
    useWorkflowPanelStore.getState().select(owner, run.id);
    useSessionUIStore.getState().setCurrentSession(owner, run.directory);
  } : null;
  const span = run.startedAt !== undefined && run.endedAt !== undefined ? formatTelemetryDuration(run.endedAt - run.startedAt) : null;
  const meta = [origin(run), timeLabel(run.createdAt), span].filter(Boolean).join(' · ');
  const runAgain = () => onRunAgain(run, detail);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ContextPanelHeaderToolbar>
        <div ref={headerRef} className="workflows-header flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-hidden ps-1 pe-1">
          {lead}
          <Icon name={look.icon} className="size-3.5 shrink-0" style={look.color ? { color: look.color } : undefined} aria-label={t(look.labelKey)} />
          <span className="workflows-header__run-name min-w-24 shrink truncate typography-meta font-medium text-foreground" dir="auto" title={`${run.name}\n${meta}`}>{run.name}</span>
          {wide ? <span className="min-w-0 shrink-[2] truncate typography-micro text-muted-foreground" dir="auto">{meta}</span> : null}
          <nav className="ms-1 flex shrink-0 items-center gap-1" aria-label={t('workflows.panel.view.label')}>
            {TABS.map((entry) => (
              <Tooltip key={entry.id}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setTab(entry.id)}
                    aria-current={entry.id === tab ? 'page' : undefined}
                    aria-label={t(entry.labelKey)}
                    className={cn(
                      'flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 transition-colors',
                      entry.id === tab ? 'bg-interactive-selection text-interactive-selection-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon name={entry.icon} className="size-3.5 shrink-0" />
                    {wide ? <span className="workflows-header__label whitespace-nowrap typography-meta">{t(entry.labelKey)}</span> : null}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>{t(entry.tooltipKey)}</TooltipContent>
              </Tooltip>
            ))}
          </nav>
          <div aria-hidden className="min-w-0 flex-1" />
          {wide && openOwner ? (
            <ButtonTooltip label={owner ? ownerLabel(titles(owner)) : ''} side="bottom" className="shrink-0">
              <Button type="button" size="sm" variant="ghost" onClick={openOwner} aria-label={t('workflows.panel.agent.openSession')}>
                <Icon name="chat-4" className="size-3.5" />
                <span className="workflows-header__action-label">{t('workflows.panel.run.session')}</span>
              </Button>
            </ButtonTooltip>
          ) : null}
          <RunActions run={run} onRunAgain={runAgain} />
          <RunMenu run={run} onRunAgain={runAgain} onOpenOwner={wide ? null : openOwner} copyText={resultCopyText(detail)} />
        </div>
      </ContextPanelHeaderToolbar>
      {wide ? null : <p className="shrink-0 truncate px-3 pt-2 typography-micro text-muted-foreground" dir="auto" title={meta}>{meta}</p>}
      {tab === 'progress' ? (
        <div className="flex min-h-0 flex-1">
          <div className={cn('min-h-0 min-w-0', live ? 'flex-[1.1] shadow-[inset_-0.5px_0_0_0_var(--oc-edge-strong)] rtl:shadow-[inset_0.5px_0_0_0_var(--oc-edge-strong)]' : 'flex-1')}>
            <WorkflowAgentsView
              key={run.id}
              run={run}
              directory={directory}
              activity={live ? 'inline' : 'below'}
              selectedAgent={live ? selectedAgent : null}
              onSelectAgent={live ? setSelectedAgent : null}
              initialOpenAgent={failedAgent}
            />
          </div>
          {live ? (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <WorkflowLiveColumn run={run} directory={directory} selected={selectedAgent} onSelect={setSelectedAgent} />
            </div>
          ) : null}
        </div>
      ) : (
        <ScrollableOverlay outerClassName="min-h-0 flex-1" disableHorizontal>
          {tab === 'result' ? <WorkflowResultView run={run} detail={detail} failed={failed} narrow={!wide} /> : <WorkflowScriptView detail={detail} failed={failed} liveLogs={isWorkflowRunOpen(run) ? run.logs : null} />}
        </ScrollableOverlay>
      )}
    </div>
  );
};
