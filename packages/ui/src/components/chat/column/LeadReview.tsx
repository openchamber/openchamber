import React from 'react';
import { z } from 'zod';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { LeadDocument } from './LeadBrief';
import { openLeadSession } from './openLeadSession';
import { useLeadDate } from './useLeadDate';
import { reviewIssue, type Strategy } from './reviewIssue';

const labels = {
  board: 'lead.reviewBoard', session: 'subagents.panel.report', squad: 'lead.squad.title', quota: 'lead.reviewQuota',
  question: 'chat.activity.question', reply: 'layout.mainTab.chat', decision: 'lead.decisions', missing: 'common.unavailable',
} as const;
const source = z.object({
  kind: z.enum(['board', 'session', 'squad', 'quota', 'question', 'reply', 'decision', 'missing']),
  text: z.string().optional(), title: z.string().optional(), sessionId: z.string().optional(), nodeId: z.string().optional(),
});
const response = z.object({ sessionId: z.string(), review: z.object({
  at: z.number(), model: z.string(), variant: z.string().nullable(),
  recommendations: z.array(z.object({ action: z.string(), reason: z.string(), check: z.string(), sources: z.array(source) })),
}).nullable() });
export type LeadReviewResponse = z.infer<typeof response>;

export function LeadReview({ sessionId, directory, strategy, onNavigate }: {
  sessionId: string; directory: string; strategy: Strategy; onNavigate?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const date = useLeadDate();
  const issue = reviewIssue(strategy);
  return <LeadDocument sessionId={sessionId} directory={directory} action="lead.readReview" schema={response}
    label={t('lead.review')} error={t('lead.reviewReadFailed')}>
    {({ review }) => <div className="space-y-4">
      {!strategy.enabled ? <p className="text-muted-foreground">{t('lead.reviewOff')}</p>
        : issue ? <p role="status" className="text-muted-foreground">{t(issue)}</p>
          : strategy.running ? <Spinner className="size-4" />
            : !review ? <p className="text-muted-foreground">{t('lead.reviewPending')} {t('lead.reviewHint')}</p> : null}
      {review ? <>
        <header className="flex flex-wrap gap-x-3 gap-y-1 typography-meta text-muted-foreground">
          <time dateTime={new Date(review.at).toISOString()}>{t('lead.reviewLast', { date: date(review.at) })}</time>
          <bdi>{review.model}{review.variant ? ` · ${review.variant}` : null}</bdi>
        </header>
        {!review.recommendations.length ? <p>{t('lead.reviewEmpty')}</p> : null}
        {review.recommendations.map(({ action, reason, check, sources }, index) => <section key={index} className="space-y-2">
          <SimpleMarkdownRenderer content={action} className="font-medium" enableFileReferences={false} />
          <h4 className="typography-meta text-muted-foreground">{t('lead.reviewWhy')}</h4>
          <SimpleMarkdownRenderer content={reason} enableFileReferences={false} />
          <h4 className="typography-meta text-muted-foreground">{t('lead.reviewCheck')}</h4>
          <SimpleMarkdownRenderer content={check} enableFileReferences={false} />
          <h4 className="typography-meta text-muted-foreground">{t('lead.reviewSources')}</h4>
          <ul className="space-y-1 typography-meta">{sources.map(({ kind, title, sessionId: id, nodeId, text }, i) =>
            <li key={i}>
              {id ? <Button size="xs" variant="link" className="h-auto max-w-full whitespace-normal px-0 text-start"
                onClick={() => void openLeadSession({ sessionId: id, nodeId }, onNavigate)}>{title || t(labels[kind])}</Button>
                : t(labels[kind])}
              {text ? <bdi className="block text-muted-foreground">{text}</bdi> : null}
            </li>)}</ul>
        </section>)}
      </> : null}
    </div>}
  </LeadDocument>;
}
