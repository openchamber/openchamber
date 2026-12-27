import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n/messages/en';
import { updateDesktopSettings } from '@/lib/persistence';
import type { NewWorkflowPreset, NewWorkflowStart } from '@/lib/workflows/newWorkflow';
import { useUIStore } from '@/stores/useUIStore';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';

export type { NewWorkflowPreset };

const EXAMPLES: readonly { icon: IconName; title: I18nKey; hint: I18nKey; task: I18nKey; start: NewWorkflowStart; when: I18nKey | null }[] = [
  { icon: 'git-pull-request', title: 'workflows.panel.example.review.title', hint: 'workflows.panel.example.review.hint', task: 'workflows.panel.example.review.task', start: 'manual', when: null },
  { icon: 'calendar-schedule', title: 'workflows.panel.example.triage.title', hint: 'workflows.panel.example.triage.hint', task: 'workflows.panel.example.triage.task', start: 'schedule', when: 'workflows.panel.example.triage.when' },
  { icon: 'github', title: 'workflows.panel.example.pr.title', hint: 'workflows.panel.example.pr.hint', task: 'workflows.panel.example.pr.task', start: 'event', when: 'workflows.panel.example.pr.when' },
];

const Intro: React.FC<{ title: string; body: string }> = ({ title, body }) => (
  <div className="flex flex-col items-center gap-2 text-center">
    <Icon name="flow-chart" className="size-7 text-muted-foreground" />
    <h2 className="typography-ui-label font-medium text-foreground">{title}</h2>
    <p className="max-w-sm typography-meta text-muted-foreground">{body}</p>
  </div>
);

export const WorkflowsEmptyState: React.FC<{ onNew: (preset: NewWorkflowPreset | null) => void }> = ({ onNew }) => {
  const { t } = useI18n();
  return (
    <ScrollableOverlay outerClassName="h-full min-h-0" className="px-4 py-8" disableHorizontal>
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <Intro title={t('workflows.panel.empty.title')} body={t('workflows.panel.empty.body')} />
        <div className="flex justify-center">
          <Button type="button" onClick={() => onNew(null)}>
            <Icon name="add" className="size-4" />
            {t('workflows.panel.empty.new')}
          </Button>
        </div>
        <section className="mt-4 flex flex-col gap-1">
          <h3 className="px-1 typography-meta text-muted-foreground">{t('workflows.panel.empty.examples')}</h3>
          {EXAMPLES.map((example) => (
            <button
              key={example.title}
              type="button"
              onClick={() => onNew({ task: t(example.task), start: example.start, when: example.when ? t(example.when) : '' })}
              className="oc-tile oc-tile-hover flex min-w-0 flex-col gap-0.5 rounded-lg px-3 py-2 text-start"
            >
              <span className="flex min-w-0 items-center gap-2 typography-meta text-foreground">
                <Icon name={example.icon} className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{t(example.title)}</span>
              </span>
              <span className="typography-micro text-muted-foreground">{t(example.hint)}</span>
            </button>
          ))}
        </section>
      </div>
    </ScrollableOverlay>
  );
};

export const WorkflowsEnableState: React.FC = () => {
  const { t } = useI18n();
  const setEnabled = useUIStore((state) => state.setAgentWorkflowToolEnabled);
  const allowedByPolicy = useEnterprisePolicyStore((state) => state.workflows.enabled);
  const [busy, setBusy] = React.useState(false);
  const enable = async () => {
    setBusy(true);
    try {
      const saved = await updateDesktopSettings({ agentWorkflowToolEnabled: true });
      if (saved.ok) setEnabled(true);
      else toast.error(t('workflows.panel.enable.failed'));
    } catch (error) {
      toast.error(t('workflows.panel.enable.failed'), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollableOverlay outerClassName="h-full min-h-0" className="px-4 py-8" disableHorizontal>
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <Intro title={t('workflows.panel.enable.title')} body={t(allowedByPolicy ? 'workflows.panel.enable.body' : 'workflows.panel.enable.managed')} />
        {allowedByPolicy ? <div className="flex justify-center">
          <Button type="button" disabled={busy} aria-busy={busy} onClick={() => void enable()}>
            <ButtonFeedback state={busy ? 'pending' : null}>
              <Icon name="flow-chart" className="size-4" />
              {t('workflows.panel.enable.action')}
            </ButtonFeedback>
          </Button>
        </div> : null}
      </div>
    </ScrollableOverlay>
  );
};
