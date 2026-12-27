import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { MAX_ANSWER_DATA_LENGTH, MAX_ANSWER_SUMMARY_LENGTH } from '@/lib/received-pages/answerLimits';

import type { AnswerProblem, AnswerReview, ReviewField, ReviewRow } from './answerReview';

function FieldValue({ field }: { field: ReviewField }) {
  if (field.type === 'json') {
    return <pre dir="ltr" className="max-h-40 overflow-auto rounded-md bg-[var(--syntax-background)] p-2 font-mono text-xs text-foreground">{field.value}</pre>;
  }
  if (field.type === 'scalar') return <code dir="ltr" className="font-mono text-xs text-foreground">{field.value}</code>;
  return <span dir="auto" className="whitespace-pre-wrap break-words text-foreground">{'"'}{field.value}{'"'}</span>;
}

function Prose({ text }: { text: string }) {
  return <p dir="auto" className="whitespace-pre-wrap break-words text-foreground oc-ui-start-align">{text}</p>;
}

function FormRows({ rows, note }: { rows: ReviewRow[]; note: string | null }) {
  const { t } = useI18n();
  const noteLabel = t('chat.uiBlock.note.label');
  return (
    <dl className="flex flex-col gap-1.5">
      {rows.map((row, index) => (
        <div key={`${row.label ?? ''}\n${index}`} className="flex min-w-0 flex-col gap-0.5">
          {row.label !== '' ? <dt dir="auto" className="text-muted-foreground oc-ui-start-align">{row.label ?? t('chat.sharedPage.draft.action')}</dt> : null}
          {row.value ? <dd dir="auto" className="whitespace-pre-wrap break-words text-foreground oc-ui-start-align">{row.value}</dd> : null}
          {row.note ? <dd dir="auto" className="whitespace-pre-wrap break-words text-foreground oc-ui-start-align">{noteLabel}: {row.note}</dd> : null}
        </div>
      ))}
      {note ? (
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-muted-foreground">{noteLabel}</dt>
          <dd dir="auto" className="whitespace-pre-wrap break-words text-foreground oc-ui-start-align">{note}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function TechnicalDetails({ review }: { review: AnswerReview }) {
  const { t } = useI18n();
  return (
    <details className="group min-w-0">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        {t('chat.sharedPage.draft.technical')}
        <Icon name="arrow-down-s" className="size-3.5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <dl className="mt-1.5 flex flex-col gap-1.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('chat.sharedPage.draft.summary')}</dt>
          <dd dir="auto" className="whitespace-pre-wrap break-words text-foreground oc-ui-start-align">{review.summary}</dd>
        </div>
        {review.fields.map((field, index) => (
          <div key={`${field.key}\n${index}`} className="flex min-w-0 flex-col gap-0.5">
            {field.key ? <dt dir="ltr" className="font-mono text-xs text-muted-foreground">{field.key}</dt> : null}
            <dd className="min-w-0"><FieldValue field={field} /></dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function AnswerReviewView({ review }: { review: AnswerReview }) {
  const { t } = useI18n();
  const problemText = (problem: AnswerProblem) => (
    problem === 'empty-summary' ? t('chat.sharedPage.draft.problem.emptySummary')
      : problem === 'summary-too-long' ? t('chat.sharedPage.draft.problem.summaryTooLong', { limit: MAX_ANSWER_SUMMARY_LENGTH })
        : t('chat.sharedPage.draft.problem.dataTooLarge', { limit: MAX_ANSWER_DATA_LENGTH })
  );
  return (
    <div className="flex flex-col gap-2">
      {review.problem ? <p role="alert" className="text-[var(--status-error)]">{problemText(review.problem)}</p> : null}
      {review.kind === 'message' ? <Prose text={review.reply} />
        : review.kind === 'plan' ? (
          review.comments.length > 0 ? (
            <ol className="flex flex-col gap-1.5">
              {review.comments.map((comment) => (
                <li key={comment.number} className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex min-w-0 gap-1.5 text-muted-foreground">
                    <span className="shrink-0 tabular-nums">{comment.number}.</span>
                    <span dir="auto" className="min-w-0 oc-ui-start-align">{comment.title}</span>
                  </span>
                  <span dir="auto" className="whitespace-pre-wrap break-words ps-4 text-foreground oc-ui-start-align">{comment.text}</span>
                </li>
              ))}
            </ol>
          ) : <Prose text={t('shareDocument.plan.looksGood')} />
        ) : review.kind === 'form' && (review.rows.length > 0 || review.note) ? <FormRows rows={review.rows} note={review.note} />
          : <Prose text={review.summary} />}
      <TechnicalDetails review={review} />
    </div>
  );
}
