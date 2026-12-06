import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import type { ReceivedPageSender as Sender } from '@/lib/received-pages/api';

import { OpenChamberBadge } from '../accountBadges';

export function ReceivedPageSender({ sender }: { sender: Sender }) {
  const { t } = useI18n();
  return (
    <div className="flex shrink-0 flex-col gap-1.5 px-3 pt-1.5 text-[0.8125rem]">
      <div className="flex min-w-0 items-center gap-1.5">
        <span dir="auto" className="min-w-0 truncate text-foreground">{t('chat.sharedPage.account.from', { label: sender.label })}</span>
        <OpenChamberBadge />
      </div>
      {sender.contact === 'keys-changed' ? (
        <p className="flex min-w-0 items-center gap-1 text-[var(--status-warning)]">
          <Icon name="alert" className="size-3.5 shrink-0" />
          <span className="min-w-0">{t('chat.sharedPage.account.keysChanged')}</span>
        </p>
      ) : null}
    </div>
  );
}
