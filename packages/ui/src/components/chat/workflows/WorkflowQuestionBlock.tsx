import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Radio } from '@/components/ui/radio';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { answerWorkflowQuestion } from '@/lib/workflows/api';
import { openWorkflowQuestions, workflowQuestionPageId, type WorkflowQuestion, type WorkflowRun } from '@/lib/workflows/model';
import { FormMarkdown } from '../FormMarkdown';
import { applyHardLineBreaks } from '../markdown/hardLineBreaks';
import { ProseInput } from '@/components/ui/prose-field';

const QuestionForm: React.FC<{ run: WorkflowRun; question: WorkflowQuestion }> = ({ run, question }) => {
  const { t } = useI18n();
  const [choice, setChoice] = React.useState<string | null>(null);
  const [note, setNote] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const choices = question.choices ?? [];
  const ready = !sending && (choices.length > 0 ? choice !== null || note.trim().length > 0 : note.trim().length > 0);

  const send = () => {
    if (!ready) return;
    setSending(true);
    answerWorkflowQuestion(run, { key: question.key, choice, note: note.trim() })
      .catch((error: Error) => {
        toast.error(t('chat.workflow.question.failed'), { description: error.message });
        setSending(false);
      });
  };

  return (
    <div data-waiting-page={workflowQuestionPageId(run, question.key)} className="oc-tile-inset mt-2 flex flex-col gap-1.5 rounded-lg px-2.5 py-2">
      <div dir="auto" className="flex items-start gap-1.5 typography-meta font-medium text-foreground">
        <Icon name="question" className="mt-0.5 size-3.5 shrink-0" style={{ color: 'var(--status-warning)' }} />
        <div className="min-w-0 flex-1">
          <FormMarkdown content={applyHardLineBreaks(question.question)} size="meta" className="text-foreground" />
        </div>
      </div>
      {choices.length > 0 ? (
        <div role="group" aria-label={question.question} className="flex flex-col gap-0.5">
          {choices.map((option) => {
            const selected = option === choice;
            const toggle = () => setChoice(selected ? null : option);
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                disabled={sending}
                onClick={toggle}
                className={cn(
                  'flex w-full items-center gap-2 rounded px-1.5 py-1 text-start transition-colors hover:bg-interactive-hover/30',
                  selected && 'bg-interactive-selection/20',
                )}
              >
                <span inert className="contents"><Radio checked={selected} onChange={toggle} disabled={sending} deselectable /></span>
                <span dir="auto" className={cn('min-w-0 break-words typography-meta', selected ? 'text-foreground' : 'text-foreground/80')}>{option}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      <ProseInput
        value={note}
        disabled={sending}
        dir="auto"
        aria-label={choices.length > 0 ? t('chat.workflow.question.note') : t('chat.workflow.question.answer')}
        placeholder={choices.length > 0 ? t('chat.workflow.question.note') : t('chat.workflow.question.answer')}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
          }
        }}
      />
      <div>
        <Button type="button" size="sm" disabled={!ready} aria-busy={sending} onClick={send}>
          <ButtonFeedback state={sending ? 'pending' : null}>
            <Icon name="send-plane" className="size-3.5" />
            {t('chat.workflow.question.send')}
          </ButtonFeedback>
        </Button>
      </div>
    </div>
  );
};

export const WorkflowQuestionBlock: React.FC<{ run: WorkflowRun }> = ({ run }) => {
  const open = openWorkflowQuestions(run);
  if (open.length === 0) return null;
  return (
    <>
      {open.map((question) => <QuestionForm key={question.key} run={run} question={question} />)}
    </>
  );
};
