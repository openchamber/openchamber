import React from 'react';

import { formatTelemetryDuration } from '@/components/chat/work-status/telemetry';
import { Icon } from '@/components/icon/Icon';
import { ContextPanelHeaderToolbar } from '@/components/layout/contextPanelHeaderSlot';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { SavedWorkflow } from '@/lib/workflows/api';
import type { WorkflowRun } from '@/lib/workflows/model';
import { HISTORY_GROUP_PREVIEW } from '@/lib/workflows/navigation';
import { useSavedWorkflowsRefresh } from '@/lib/workflows/saved';
import { SavedWorkflowTriggers } from './SavedWorkflowsView';
import { useRunOrigin, useRunTimeLabel, type SessionTitles } from './workflowRunLabels';
import { workflowRunLook } from './workflowRunPresentation';

const RunsOfWorkflow: React.FC<{ runs: WorkflowRun[]; titles: SessionTitles; onSelectRun: (runId: string) => void }> = ({ runs, titles, onSelectRun }) => {
  const { t } = useI18n();
  const timeLabel = useRunTimeLabel();
  const origin = useRunOrigin(titles);
  const [failedOnly, setFailedOnly] = React.useState(false);
  const [showAll, setShowAll] = React.useState(false);
  const listed = failedOnly ? runs.filter((run) => run.state === 'failed') : runs;
  const shown = showAll ? listed : listed.slice(0, HISTORY_GROUP_PREVIEW);
  return (
    <section className="oc-tile flex min-w-0 flex-col gap-1 rounded-lg px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <h3 className="typography-ui-label font-medium text-foreground">{t('workflows.panel.savedPage.runs')}</h3>
        <span className="tabular-nums typography-micro text-muted-foreground" dir="auto">{runs.length}</span>
        <span className="flex-1" />
        <div className="oc-recessed flex items-center gap-0.5 rounded-lg bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] p-0.5" role="group" aria-label={t('workflows.panel.savedPage.runs')}>
          {[false, true].map((option) => (
            <button
              key={String(option)}
              type="button"
              aria-pressed={failedOnly === option}
              onClick={() => setFailedOnly(option)}
              className={cn('h-6 rounded-md px-2 typography-micro transition-colors', failedOnly === option ? 'oc-raised bg-[var(--surface-background)] text-foreground dark:bg-surface-elevated' : 'text-muted-foreground hover:text-foreground')}
            >
              {t(option ? 'workflows.panel.savedPage.filterFailed' : 'workflows.panel.savedPage.filterAll')}
            </button>
          ))}
        </div>
      </div>
      {listed.length === 0 ? <p className="py-1 typography-meta text-muted-foreground">{t('workflows.panel.savedPage.noRuns')}</p> : null}
      {shown.map((run) => {
        const look = workflowRunLook(run.state);
        const span = run.startedAt !== undefined && run.endedAt !== undefined ? formatTelemetryDuration(run.endedAt - run.startedAt) : '';
        return (
          <button key={run.id} type="button" onClick={() => onSelectRun(run.id)} className="flex h-7 min-w-0 items-center gap-2 rounded-md text-start typography-meta text-foreground/80 hover:text-foreground">
            <Icon name={look.icon} className="size-3.5 shrink-0" style={look.color ? { color: look.color } : undefined} aria-label={t(look.labelKey)} />
            <span className="w-28 shrink-0 truncate tabular-nums" dir="auto">{timeLabel(run.createdAt)}</span>
            <span className="min-w-0 flex-1 truncate typography-micro text-muted-foreground" dir="auto">{run.state === 'failed' && run.error ? `${origin(run)} · ${run.error}` : origin(run)}</span>
            <span className="shrink-0 tabular-nums typography-micro text-muted-foreground" dir="auto">{span}</span>
          </button>
        );
      })}
      {!showAll && listed.length > shown.length ? (
        <button type="button" onClick={() => setShowAll(true)} className="self-start py-1 typography-micro text-muted-foreground hover:text-foreground">
          {t('workflows.panel.nav.showMore', { count: listed.length - shown.length })}
        </button>
      ) : null}
    </section>
  );
};

export const SavedWorkflowPage: React.FC<{
  workflow: SavedWorkflow;
  directory: string;
  runs: WorkflowRun[];
  titles: SessionTitles;
  wide: boolean;
  lead: React.ReactNode;
  onRun: () => void;
  onEdit: () => void;
  onSelectRun: (runId: string) => void;
}> = ({ workflow, directory, runs, titles, wide, lead, onRun, onEdit, onSelectRun }) => {
  const { t } = useI18n();
  useSavedWorkflowsRefresh(directory, runs.filter((run) => run.trigger).map((run) => `${run.id}:${run.state}`).join(','));
  const args = workflow.args ? Object.keys(workflow.args) : [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ContextPanelHeaderToolbar>
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden ps-1 pe-1">
          {lead}
          <Icon name="file-list-2" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate typography-meta font-medium text-foreground" dir="auto">{workflow.name}</span>
          {wide ? <span className="shrink-0 typography-micro text-muted-foreground">{t('workflows.panel.savedPage.kind')}</span> : null}
          <span className="min-w-0 flex-1" />
          <ButtonTooltip label={t('workflows.panel.savedPage.editTooltip')} side="bottom" className="shrink-0">
            <Button type="button" size="sm" variant="ghost" onClick={onEdit} aria-label={t('workflows.panel.savedPage.edit')}>
              <Icon name="edit" className="size-3.5" />
              {wide ? t('workflows.panel.savedPage.edit') : null}
            </Button>
          </ButtonTooltip>
          <Button type="button" size="sm" variant="outline" disabled={Boolean(workflow.error)} onClick={onRun}>
            <Icon name="play" className="size-3.5" />
            {t('workflows.panel.saved.confirmAction')}
          </Button>
        </div>
      </ContextPanelHeaderToolbar>
      <ScrollableOverlay outerClassName="min-h-0 flex-1" className="px-3 py-3" disableHorizontal>
        <div className="flex min-w-0 flex-col gap-3">
          {workflow.error ? (
            <p className="rounded-lg px-3 py-2 typography-meta" style={{ color: 'var(--status-warning)', backgroundColor: 'color-mix(in srgb, var(--status-warning) 10%, transparent)' }} dir="auto">{workflow.error}</p>
          ) : workflow.description ? <p className="typography-meta text-foreground" dir="auto">{workflow.description}</p> : null}
          <div className={cn('grid gap-3', wide && '[grid-template-columns:repeat(auto-fit,minmax(18rem,1fr))] items-start')}>
            <section className="oc-tile min-w-0 rounded-lg px-3 py-2.5">
              <SavedWorkflowTriggers directory={directory} workflow={workflow} />
            </section>
            <div className="flex min-w-0 flex-col gap-3">
              <RunsOfWorkflow runs={runs} titles={titles} onSelectRun={onSelectRun} />
              <section className="oc-tile flex min-w-0 flex-col gap-1 rounded-lg px-3 py-2.5">
                <h3 className="typography-ui-label font-medium text-foreground">{t('workflows.panel.savedPage.script')}</h3>
                <span className="truncate font-mono typography-micro text-muted-foreground" dir="ltr">{`.openchamber/workflows/${workflow.name}.js`}</span>
                {workflow.phases && workflow.phases.length > 0 ? (
                  <span className="typography-micro text-muted-foreground" dir="auto">{t('workflows.panel.savedPage.phases', { phases: workflow.phases.join(' · ') })}</span>
                ) : null}
                {args.length > 0 ? (
                  <span className="typography-micro text-muted-foreground" dir="auto">{t('workflows.panel.savedPage.args', { names: args.join(', ') })}</span>
                ) : null}
              </section>
            </div>
          </div>
        </div>
      </ScrollableOverlay>
    </div>
  );
};
