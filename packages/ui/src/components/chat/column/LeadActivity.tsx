import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { useLeadWatchHistory } from '@/hooks/useLeadView';
import type { ChatMessageEntry } from '../lib/turns/types';
import { useLeadDate } from './useLeadDate';

export function LeadWatchHistory({ sessionId, records }: { sessionId: string; records: ChatMessageEntry[] }) {
  const { t } = useI18n();
  const date = useLeadDate('second');
  const { events, loading, failed, hasMore, loadMore } = useLeadWatchHistory(sessionId, records);
  if (!failed && !events?.length && !hasMore) return null;
  return (
    <details className="max-h-[30%] shrink-0 overflow-y-auto px-4 py-1 typography-ui">
      <summary className="cursor-pointer text-muted-foreground">{t('chat.backgroundWork.aria')}</summary>
      {events?.map((event) => (
        <div key={event.id} className="py-2">
          <div dir="auto" className="oc-ui-start-align text-muted-foreground typography-meta">
            {[event.title, event.machine, date(event.at)].filter(Boolean).join(' · ')}
          </div>
          <div dir="auto" className="oc-ui-start-align whitespace-pre-wrap break-words">{event.text || event.state}</div>
        </div>
      ))}
      {failed || hasMore ? (
        <Button variant="ghost" size="sm" disabled={loading} onClick={() => void loadMore()}>
          {failed ? t('common.image.retry') : t('commandPalette.messages.loadMore')}
        </Button>
      ) : null}
    </details>
  );
}
