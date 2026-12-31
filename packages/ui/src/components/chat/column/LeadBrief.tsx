import React from 'react';
import { z } from 'zod';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useLeadReads, useLeadVisible } from '@/hooks/useLeadOverview';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';

const responseSchema = z.object({ sessionId: z.string(), brief: z.string().nullable() });

export function LeadBrief({ sessionId, directory }: { sessionId: string; directory: string }) {
  const { t } = useI18n();
  return <LeadDocument sessionId={sessionId} directory={directory} action="lead.readBrief" schema={responseSchema}
    label={t('lead.brief')} error={t('filesView.error.readFileFailed')}>
    {({ brief }) => brief?.trim() ? <SimpleMarkdownRenderer content={brief} enableFileReferences={false} />
      : <p className="text-muted-foreground">{t('chat.toolPart.openchamber.lead.briefEmpty')}</p>}
  </LeadDocument>;
}

export function LeadDocument<T extends { sessionId: string }>({ sessionId, directory, action, schema, label, error, children }: {
  sessionId: string; directory: string; action: 'lead.readBrief' | 'lead.readReview'; schema: z.ZodType<T>;
  label: string; error: string; children: (data: T) => React.ReactNode;
}) {
  const { t } = useI18n();
  const [content, setContent] = React.useState<T>();
  const [failed, setFailed] = React.useState(false);
  const request = React.useRef<AbortController | null>(null);
  const abort = React.useCallback(() => request.current?.abort(), []);
  const read = React.useCallback(async () => {
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    try {
      const response = await runtimeFetch('/api/openchamber/control', {
        method: 'POST', signal, directory, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, input: { sessionId } }),
      });
      if (!response.ok) throw new Error(`${action}: ${response.status}`);
      const data = schema.parse(await response.json());
      if (data.sessionId !== sessionId) throw new Error('Unexpected lead');
      if (signal.aborted) return;
      setContent(data);
      setFailed(false);
    } catch {
      if (!signal.aborted) setFailed(true);
    }
  }, [sessionId, directory, action, schema]);
  const reload = useLeadReads(sessionId, directory, useLeadVisible(), read, abort,
    action === 'lead.readBrief' ? 'lead-brief-changed' : 'lead-overview-changed');
  return (
    <article data-lead-document="" aria-label={label} className="typography-ui">
      {failed ? <div role="status" className="flex items-center gap-2 text-muted-foreground">
        {error}
        <Button size="xs" variant="outline" onClick={reload}>{t('contextPanel.preview.actions.retry')}</Button>
      </div> : null}
      {content ? children(content) : failed ? null : <Spinner className="size-4" />}
    </article>
  );
}
