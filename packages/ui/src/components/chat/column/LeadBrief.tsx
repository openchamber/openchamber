import React from 'react';
import { z } from 'zod';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useLeadOverviewSync } from '@/hooks/useLeadOverview';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';

const responseSchema = z.object({ sessionId: z.string(), brief: z.string().nullable() });

export function LeadBrief({ sessionId, directory }: { sessionId: string; directory: string }) {
  const { t } = useI18n();
  const [content, setContent] = React.useState<string | null>();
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
        body: JSON.stringify({ action: 'lead.readBrief', input: { sessionId } }),
      });
      if (!response.ok) throw new Error(`Brief: ${response.status}`);
      const data = responseSchema.parse(await response.json());
      if (data.sessionId !== sessionId) throw new Error('Unexpected lead');
      if (signal.aborted) return;
      setContent(data.brief);
      setFailed(false);
    } catch {
      if (!signal.aborted) setFailed(true);
    }
  }, [sessionId, directory]);
  const reload = useLeadOverviewSync({ sessionId, directory, sent: 0, active: true, deadline: null }, read, abort);
  return (
    <article data-lead-document="" aria-label={t('lead.brief')} className="typography-ui">
      {failed ? <div role="status" className="flex items-center gap-2 text-muted-foreground">
        {t('filesView.error.readFileFailed')}
        <Button size="xs" variant="outline" onClick={reload}>{t('contextPanel.preview.actions.retry')}</Button>
      </div> : null}
      {content?.trim() ? <SimpleMarkdownRenderer content={content} enableFileReferences={false} />
        : failed ? null : content === undefined ? <Spinner className="size-4" />
          : <p className="text-muted-foreground">{t('chat.toolPart.openchamber.lead.briefEmpty')}</p>}
    </article>
  );
}
