import React from 'react';

import { canonicalizeTimezone } from '@/lib/timezones';
import { Icon } from '@/components/icon/Icon';
import { ContextPanelHeaderToolbar } from '@/components/layout/contextPanelHeaderSlot';
import { ModelSelector } from '@/components/sections/agents/ModelSelector';
import { AgentSelector } from '@/components/sections/commands/AgentSelector';
import { isPrimaryMode } from '@/components/chat/mobileControlsUtils';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { ProseInput, ProseTextarea } from '@/components/ui/prose-field';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/utils';
import { newWorkflowVisibleText, startNewWorkflowSession, type NewWorkflowDraft, type NewWorkflowStart } from '@/lib/workflows/newWorkflow';
import { beginDraftSubmission, ownsDraftSubmission, useWorkflowDraft, useWorkflowPanelStore } from '@/lib/workflows/panel';
import { useConfigStore } from '@/stores/useConfigStore';

const STARTS: readonly { id: NewWorkflowStart; labelKey: I18nKey }[] = [
  { id: 'manual', labelKey: 'workflows.panel.new.start.manual' },
  { id: 'schedule', labelKey: 'workflows.panel.new.start.schedule' },
  { id: 'event', labelKey: 'workflows.panel.new.start.event' },
];

const localTimezone = (): string => {
  try {
    return canonicalizeTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  } catch {
    return 'UTC';
  }
};

export const NewWorkflowForm: React.FC<{
  directory: string;
  edit: string | null;
  form: string;
  lead: React.ReactNode;
  onDone: (sessionId: string | null) => void;
}> = ({ directory, edit, form, lead, onDone }) => {
  const { t } = useI18n();
  const draft = useWorkflowDraft(form);
  const { task, start, when } = draft;
  const setDraft = (change: Partial<NewWorkflowDraft>) => useWorkflowPanelStore.getState().patchDraft(form, change);
  const [timezone] = React.useState(localTimezone);
  const currentProviderId = useConfigStore((state) => state.currentProviderId);
  const currentModelId = useConfigStore((state) => state.currentModelId);
  const currentVariant = useConfigStore((state) => state.currentVariant);
  const currentAgent = useConfigStore((state) => state.currentAgentName);
  const model = draft.model ?? { providerId: currentProviderId, modelId: currentModelId };
  const agent = draft.agent ?? currentAgent ?? '';
  const busy = draft.submission !== undefined;
  const ready = task.trim().length > 0 && Boolean(model.providerId && model.modelId) && !busy;

  const create = async () => {
    if (!ready) return;
    const submission = beginDraftSubmission(form);
    const request = { task, start: edit ? 'manual' as const : start, when, timezone, edit };
    try {
      const sessionId = await startNewWorkflowSession(
        request,
        {
          directory,
          providerID: model.providerId,
          modelID: model.modelId,
          agent: agent || undefined,
          variant: model.providerId === currentProviderId && model.modelId === currentModelId ? currentVariant || undefined : undefined,
        },
        newWorkflowVisibleText(request, {
          title: edit ? t('workflows.panel.new.visibleEdit', { name: edit }) : t('workflows.panel.new.visibleTitle'),
          when: t('workflows.panel.new.visibleWhen'),
        }),
        edit ? t('workflows.panel.new.sessionEditTitle', { name: edit }) : t('workflows.panel.new.sessionTitle'),
      );
      if (ownsDraftSubmission(form, submission)) onDone(sessionId);
    } catch (error) {
      if (!ownsDraftSubmission(form, submission)) return;
      toast.error(t('workflows.panel.new.failed'), { description: error instanceof Error ? error.message : undefined });
      setDraft({ submission: undefined });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ContextPanelHeaderToolbar>
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden ps-1 pe-1">
          {lead}
          <span className="min-w-0 truncate typography-meta font-medium text-foreground" dir="auto">
            {edit ? t('workflows.panel.new.editTitle', { name: edit }) : t('workflows.panel.new.title')}
          </span>
        </div>
      </ContextPanelHeaderToolbar>
      <ScrollableOverlay outerClassName="min-h-0 flex-1" className="px-4 py-4" disableHorizontal>
        <form
          className="mx-auto flex max-w-lg flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="typography-ui-label text-foreground">{t(edit ? 'workflows.panel.new.change' : 'workflows.panel.new.task')}</span>
            <ProseTextarea
              value={task}
              onChange={(event) => setDraft({ task: event.target.value })}
              placeholder={t(edit ? 'workflows.panel.new.changePlaceholder' : 'workflows.panel.new.taskPlaceholder')}
              rows={5}
              autoFocus
            />
          </label>
          {edit ? null : (
            <div className="flex flex-col gap-1.5">
              <span className="typography-ui-label text-foreground">{t('workflows.panel.new.start')}</span>
              <div className="oc-recessed flex w-fit max-w-full flex-wrap items-center gap-0.5 rounded-lg bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] p-0.5" role="radiogroup" aria-label={t('workflows.panel.new.start')}>
                {STARTS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={start === option.id}
                    onClick={() => setDraft({ start: option.id })}
                    className={cn('h-7 rounded-md px-2.5 typography-meta transition-colors', start === option.id ? 'oc-raised bg-[var(--surface-background)] text-foreground dark:bg-surface-elevated' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {t(option.labelKey)}
                  </button>
                ))}
              </div>
              {start === 'manual' ? null : (
                <>
                  <ProseInput
                    value={when}
                    onChange={(event) => setDraft({ when: event.target.value })}
                    placeholder={t(start === 'schedule' ? 'workflows.panel.new.whenSchedule' : 'workflows.panel.new.whenEvent')}
                    aria-label={t('workflows.panel.new.visibleWhen')}
                  />
                  <span className="typography-micro text-muted-foreground" dir="auto">
                    {start === 'schedule' ? `${t('workflows.panel.new.timezone', { zone: timezone })} · ` : ''}
                    {t('workflows.panel.new.triggersNote')}
                  </span>
                </>
              )}
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="typography-ui-label text-foreground">{t('workflows.panel.new.writer')}</span>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <AgentSelector agentName={agent} onChange={(name) => setDraft({ agent: name })} filter={(entry) => isPrimaryMode(entry.mode)} directory={directory} />
              <ModelSelector providerId={model.providerId} modelId={model.modelId} onChange={(providerId, modelId) => setDraft({ model: { providerId, modelId } })} directory={directory} />
            </div>
          </div>
          <p className="oc-tile rounded-lg px-3 py-2 typography-micro text-muted-foreground" dir="auto">
            {t(edit ? 'workflows.panel.new.editNote' : 'workflows.panel.new.note')}
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onDone(null)}>{t('dialog.common.actions.cancel')}</Button>
            <Button type="submit" size="sm" disabled={!ready} aria-busy={busy}>
              <ButtonFeedback state={busy ? 'pending' : null}>
                <Icon name="sparkling" className="size-3.5" />
                {t('workflows.panel.new.create')}
              </ButtonFeedback>
            </Button>
          </div>
        </form>
      </ScrollableOverlay>
    </div>
  );
};
