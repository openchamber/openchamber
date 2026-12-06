import { useI18n } from '@/lib/i18n';
import { MAX_ANSWER_DATA_LENGTH, MAX_ANSWER_SUMMARY_LENGTH } from '@/lib/received-pages/answerLimits';

import type { AnswerProblem, AnswerReview, ReviewField } from './answerReview';

function FieldValue({ field }: { field: ReviewField }) {
  if (field.type === 'json') {
    return <pre dir="ltr" className="max-h-40 overflow-auto rounded-md bg-[var(--syntax-background)] p-2 font-mono text-xs text-foreground">{field.value}</pre>;
  }
  if (field.type === 'scalar') return <code dir="ltr" className="font-mono text-xs text-foreground">{field.value}</code>;
  return <span dir="auto" className="whitespace-pre-wrap break-words text-foreground">{'"'}{field.value}{'"'}</span>;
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
      {review.kind === 'message' ? (
        <p dir="auto" className="whitespace-pre-wrap break-words text-foreground oc-ui-start-align">{review.reply}</p>
      ) : review.kind === 'plan' ? (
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
        ) : null
      ) : (
        <dl className="flex flex-col gap-1.5">
          {review.fields.map((field, index) => (
            <div key={`${field.key}\n${index}`} className="flex min-w-0 flex-col gap-0.5">
              {field.key ? <dt dir="auto" className="text-muted-foreground">{field.key}</dt> : null}
              <dd className="min-w-0"><FieldValue field={field} /></dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-muted-foreground">{t('chat.sharedPage.draft.summary')}</span>
        <span dir="auto" className="whitespace-pre-wrap break-words text-foreground oc-ui-start-align">{review.summary}</span>
      </div>
    </div>
  );
}
