import type { useI18n } from '@/lib/i18n';
import { formatCount } from '@/lib/i18n/intl';
import type { MessageSearchIndexStatus } from '@/lib/messageSearch';

export const messageIndexingText = (
  index: MessageSearchIndexStatus | null,
  t: ReturnType<typeof useI18n>['t'],
): string | null => {
  if (index?.backfill.state !== 'running') return null;
  return t('commandPalette.messages.indexing', {
    done: formatCount(index.backfill.done),
    total: formatCount(index.backfill.total),
  });
};
