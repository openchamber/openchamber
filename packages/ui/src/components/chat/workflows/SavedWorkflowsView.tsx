import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { getCurrentIntlLocale } from '@/lib/i18n/intl';
import { isWebhookTrigger, setSavedWorkflowTriggers, type SavedWorkflow, type SavedWorkflowTrigger } from '@/lib/workflows/api';
import type { WorkflowRun } from '@/lib/workflows/model';
import { useSavedWorkflowsRefresh, useSavedWorkflowsStore } from '@/lib/workflows/saved';
import { SavedWorkflowWebhook, WebhookTriggerLine, WebhookWarning } from './SavedWorkflowWebhook';

const formatNext = (at: number) => new Intl.DateTimeFormat(getCurrentIntlLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(at);
const formatLast = (at: number) => new Intl.DateTimeFormat(getCurrentIntlLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at);

const TriggerLine: React.FC<{ trigger: SavedWorkflowTrigger }> = ({ trigger }) => {
  const { t } = useI18n();
  if (isWebhookTrigger(trigger)) return <WebhookTriggerLine trigger={trigger} />;
  const cron = 'cron' in trigger;
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-w-0 items-center gap-1.5 typography-micro text-muted-foreground">
        <Icon name={cron ? 'calendar-schedule' : 'flashlight'} className="size-3 shrink-0" />
        <span className="min-w-0 truncate" dir="auto">
          {cron
            ? (trigger.timezone ? t('workflows.panel.triggers.cronZone', { cron: trigger.cron, zone: trigger.timezone }) : t('workflows.panel.triggers.cron', { cron: trigger.cron }))
            : t('workflows.panel.triggers.event', { source: trigger.event })}
        </span>
        {trigger.nextFireAt ? (
          <>
            <span aria-hidden className="opacity-60">·</span>
            <span className="shrink-0 text-foreground">{t('workflows.panel.triggers.next', { time: formatNext(trigger.nextFireAt) })}</span>
          </>
        ) : null}
      </div>
      {trigger.error ? (
        <div className="truncate ps-4 typography-micro" style={{ color: 'var(--status-error)' }} title={trigger.error} dir="auto">{trigger.error}</div>
      ) : null}
    </div>
  );
};

const LastFire: React.FC<{ fire: NonNullable<SavedWorkflow['lastFire']> }> = ({ fire }) => {
  const { t } = useI18n();
  const time = formatLast(fire.at);
  const reason = fire.reason ?? '';
  const text = fire.outcome === 'started'
    ? t('workflows.panel.triggers.lastStarted', { time })
    : fire.outcome === 'queued'
      ? t('workflows.panel.triggers.lastQueued', { time, reason })
      : fire.outcome === 'skipped'
        ? t('workflows.panel.triggers.lastSkipped', { time, reason })
        : t('workflows.panel.triggers.lastFailed', { time, reason });
  return (
    <div className="flex min-w-0 items-center gap-1.5 typography-micro text-muted-foreground" title={text}>
      <Icon
        name="history"
        className="size-3 shrink-0"
        style={fire.outcome === 'started' || fire.outcome === 'queued' ? undefined : { color: fire.outcome === 'failed' ? 'var(--status-error)' : 'var(--status-warning)' }}
      />
      <span className="min-w-0 truncate" dir="auto">{text}</span>
    </div>
  );
};

const SavedWorkflowRow: React.FC<{ directory: string; workflow: SavedWorkflow; onRunSaved: (name: string) => void }> = ({ directory, workflow, onRunSaved }) => {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirmDialog();
  const load = useSavedWorkflowsStore((state) => state.load);
  const [pending, setPending] = React.useState(false);
  const triggers = workflow.triggers ?? [];
  const webhookTrigger = triggers.find(isWebhookTrigger);
  const on = workflow.approval === 'on';

  const toggle = async (enabled: boolean) => {
    if (enabled) {
      const confirmed = await confirm({
        title: t('workflows.panel.triggers.confirmTitle', { name: workflow.name }),
        message: t('workflows.panel.triggers.confirmMessage'),
        action: t('workflows.panel.triggers.confirmAction'),
      });
      if (!confirmed) return;
    }
    setPending(true);
    try {
      await setSavedWorkflowTriggers({ directory, name: workflow.name, enabled, fingerprint: workflow.fingerprint });
      await load(directory);
    } catch (error) {
      toast.error(t('workflows.panel.triggers.failed'), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setPending(false);
    }
  };

  return (
    <li className="oc-tile flex min-w-0 flex-col gap-1 rounded-lg px-3 py-2">
      {dialog}
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate typography-meta text-foreground" dir="auto">{workflow.name}</span>
        {triggers.length > 0 && !workflow.error ? (
          <ButtonTooltip label={t('workflows.panel.triggers.switch')} className="shrink-0">
            <Switch
              size="sm"
              checked={on}
              loading={pending}
              disabled={pending}
              onCheckedChange={(checked) => void toggle(checked)}
              aria-label={t('workflows.panel.triggers.switchAria', { name: workflow.name })}
            />
          </ButtonTooltip>
        ) : null}
        <ButtonTooltip label={t('workflows.panel.saved.runAria', { name: workflow.name })} className="shrink-0">
          <Button type="button" size="xs" variant="outline" disabled={Boolean(workflow.error)} onClick={() => onRunSaved(workflow.name)} aria-label={t('workflows.panel.saved.runAria', { name: workflow.name })}>
            <Icon name="play" className="size-3.5" />
            {t('workflows.panel.saved.confirmAction')}
          </Button>
        </ButtonTooltip>
      </div>
      {workflow.description || workflow.error ? (
        <div className="truncate typography-micro text-muted-foreground" dir="auto" title={workflow.error ?? workflow.description}>{workflow.error ?? workflow.description}</div>
      ) : null}
      {webhookTrigger && !workflow.error ? <WebhookWarning trigger={webhookTrigger} /> : null}
      {triggers.map((trigger, index) => <TriggerLine key={index} trigger={trigger} />)}
      {workflow.approval === 'outdated' ? (
        <div className="typography-micro" style={{ color: 'var(--status-warning)' }} dir="auto">{t('workflows.panel.triggers.outdated')}</div>
      ) : null}
      {workflow.lastFire ? <LastFire fire={workflow.lastFire} /> : null}
      {webhookTrigger && !workflow.error ? <SavedWorkflowWebhook directory={directory} name={workflow.name} trigger={webhookTrigger} webhook={workflow.webhook} /> : null}
    </li>
  );
};

export const SavedWorkflowsList: React.FC<{
  directory: string | null;
  saved: SavedWorkflow[];
  runs: WorkflowRun[];
  onRunSaved: (name: string) => void;
}> = ({ directory, saved, runs, onRunSaved }) => {
  const { t } = useI18n();
  useSavedWorkflowsRefresh(directory, runs.filter((run) => run.trigger).map((run) => `${run.id}:${run.state}`).join(','));
  if (!directory || saved.length === 0) {
    return <p className="px-1 typography-meta text-muted-foreground">{t('workflows.panel.saved.empty')}</p>;
  }
  return (
    <ul className="flex flex-col gap-1.5">
      {saved.map((workflow) => <SavedWorkflowRow key={workflow.name} directory={directory} workflow={workflow} onRunSaved={onRunSaved} />)}
    </ul>
  );
};
