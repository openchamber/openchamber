import React from 'react';

import { MarkdownContent } from '@/components/chat/MarkdownRenderer';
import { ProseTextarea } from '@/components/ui/prose-field';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import type { JsonValue } from '@/lib/opencode/model';
import { MAX_REPLY_LENGTH, messageAnswer, messageAnswerSchema, planAnswer, planAnswerSchema, planSummaryText, type PlanComments } from './authoredAnswers';
import type { SharePlanStep } from './page';

export type ShareSend = ((data: JsonValue, summary: string) => Promise<void>) | null;

function PageTitle({ title }: { title: string }) {
  return title.trim() ? <h1 dir="auto" className="text-lg font-semibold text-foreground">{title}</h1> : null;
}

function useSending(send: ShareSend) {
  const { t } = useI18n();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const run = async (answer: { data: JsonValue; summary: string }) => {
    if (!send) return;
    setBusy(true);
    setError(null);
    try {
      await send(answer.data, answer.summary);
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : t('chat.uiBlock.sendFailed'));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function SendRow({ disabled, busy, error, onSend, label, icon = 'send-plane', labels = [label] }: {
  disabled: boolean;
  busy: boolean;
  error: string | null;
  onSend: () => void;
  label: string;
  icon?: IconName;
  labels?: string[];
}) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Button type="button" disabled={disabled || busy} aria-busy={busy} onClick={onSend}>
        {busy ? <Spinner aria-hidden /> : <Icon name={icon} className="size-4" />}
        <span className="grid text-center">
          {labels.filter((other) => other !== label).map((other) => (
            <span key={other} aria-hidden="true" data-label={other} className="invisible [grid-area:1/1] before:content-[attr(data-label)]" />
          ))}
          <span className="[grid-area:1/1]">{label}</span>
        </span>
      </Button>
      <p role="status" className="min-h-5 text-sm text-[var(--status-error)]">{error}</p>
    </div>
  );
}

function SentLine() {
  const { t } = useI18n();
  return (
    <p className="flex min-h-8 items-center gap-1.5 text-sm text-foreground">
      <Icon name="checkbox-circle" className="size-4 text-[var(--status-success)]" />
      {t('chat.uiBlock.sent')}
    </p>
  );
}

export function MessageSharePage({ title, text, sent, send }: { title: string; text: string; sent: JsonValue | null; send: ShareSend }) {
  const { t } = useI18n();
  const [reply, setReply] = React.useState('');
  const sending = useSending(send);
  const sentReply = messageAnswerSchema.safeParse(sent).data?.reply ?? null;
  const answer = messageAnswer(reply);
  return (
    <article className="flex flex-col gap-4">
      <PageTitle title={title} />
      <MarkdownContent content={text} mode="static" settled directory="" />
      {sentReply !== null ? (
        <section className="flex flex-col gap-2 oc-tile rounded-xl px-4 py-3">
          <h2 className="typography-ui-label text-muted-foreground">{t('shareDocument.message.replyLabel')}</h2>
          <p dir="auto" className="whitespace-pre-wrap text-foreground oc-ui-start-align">{sentReply}</p>
          <SentLine />
        </section>
      ) : send ? (
        <section className="flex flex-col gap-2">
          <label className="flex flex-col gap-1.5">
            <span className="typography-ui-label text-foreground">{t('shareDocument.message.replyLabel')}</span>
            <ProseTextarea
              value={reply}
              rows={4}
              maxLength={MAX_REPLY_LENGTH}
              disabled={sending.busy}
              onChange={(event) => setReply(event.target.value)}
            />
          </label>
          <SendRow disabled={!answer} busy={sending.busy} error={sending.error} label={t('chat.uiBlock.send')} onSend={() => { if (answer) void sending.run(answer); }} />
        </section>
      ) : null}
    </article>
  );
}

export function PlanSharePage({ title, steps, sent, send }: { title: string; steps: SharePlanStep[]; sent: JsonValue | null; send: ShareSend }) {
  const { t } = useI18n();
  const [comments, setComments] = React.useState<PlanComments>({});
  const sending = useSending(send);
  const sentComments = planAnswerSchema.safeParse(sent).data?.comments ?? null;
  const shown: PlanComments = sentComments ? Object.fromEntries(sentComments.map(({ stepId, text }) => [stepId, text])) : comments;
  const editable = sentComments === null && send !== null;
  const answer = planAnswer(steps, comments, planSummaryText(t));
  const approves = answer.data.comments.length === 0;
  return (
    <article className="flex flex-col gap-4">
      <PageTitle title={title} />
      {editable ? <p className="text-sm text-muted-foreground">{t('shareDocument.plan.hint')}</p> : null}
      <ol className="flex flex-col gap-2">
        {steps.map((step, index) => (
          <PlanStep
            key={step.id}
            step={step}
            number={index + 1}
            comment={shown[step.id] ?? ''}
            editable={editable && !sending.busy}
            onComment={(text) => setComments((current) => ({ ...current, [step.id]: text }))}
          />
        ))}
      </ol>
      {sentComments?.length === 0 ? <p className="text-sm text-foreground">{t('shareDocument.plan.looksGood')}</p> : null}
      {sentComments !== null ? <SentLine />
        : editable ? (
          <SendRow
            disabled={false}
            busy={sending.busy}
            error={sending.error}
            label={approves ? t('shareDocument.plan.looksGood') : t('shareDocument.plan.sendFeedback')}
            labels={[t('shareDocument.plan.looksGood'), t('shareDocument.plan.sendFeedback')]}
            icon={approves ? 'check' : 'send-plane'}
            onSend={() => { void sending.run(answer); }}
          />
        ) : null}
    </article>
  );
}

function PlanStep({ step, number, comment, editable, onComment }: {
  step: SharePlanStep;
  number: number;
  comment: string;
  editable: boolean;
  onComment: (text: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  return (
    <li className="flex flex-col gap-1.5 oc-tile rounded-xl px-4 py-3">
      <div className="flex min-w-0 gap-2">
        <span className="shrink-0 font-medium tabular-nums text-muted-foreground">{number}.</span>
        <span dir="auto" className="min-w-0 font-medium text-foreground oc-ui-start-align">{step.title}</span>
      </div>
      {step.detail ? <MarkdownContent content={step.detail} mode="static" settled directory="" className="text-muted-foreground" /> : null}
      {editable && (open || comment) ? (
        <ProseTextarea
          value={comment}
          rows={2}
          maxLength={2_000}
          aria-label={t('shareDocument.plan.commentLabel', { number })}
          onChange={(event) => onComment(event.target.value)}
        />
      ) : editable ? (
        <Button type="button" variant="ghost" size="xs" className="w-fit px-0 has-[>svg]:px-0" onClick={() => setOpen(true)}>
          <Icon name="add" className="size-3.5" />
          {t('shareDocument.plan.addComment')}
        </Button>
      ) : comment ? (
        <p dir="auto" className="whitespace-pre-wrap border-s-2 border-[var(--interactive-border)] ps-3 text-foreground oc-ui-start-align">{comment}</p>
      ) : null}
    </li>
  );
}
