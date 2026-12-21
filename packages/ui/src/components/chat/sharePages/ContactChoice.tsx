import React from 'react';

import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { convertSharePageRecipientToLink, isSharingTurnedOff, type SharePageGroup, type ShareRecipient } from '@/lib/share-pages/api';

export function ContactChoice({ sessionId, callId, recipient, onGroup, onTurnedOff }: {
  sessionId: string;
  callId: string;
  recipient: Pick<ShareRecipient, 'recipientId' | 'email' | 'label' | 'status'>;
  onGroup: (group: SharePageGroup) => void;
  onTurnedOff: (error?: Error) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = React.useState(false);
  const switchToLink = async () => {
    setBusy(true);
    try {
      onGroup(await convertSharePageRecipientToLink(sessionId, callId, recipient.recipientId));
    } catch (error) {
      if (error instanceof Error && isSharingTurnedOff(error)) onTurnedOff(error);
      else toast.error(t('chat.sharePage.contact.failed'), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-1.5 flex flex-col items-start gap-2 rounded-lg bg-[var(--status-warning-background)] px-2.5 py-2 text-[0.8125rem]">
      <p className="text-foreground">
        {recipient.status === 'confirm'
          ? t('chat.sharePage.contact.keysChanged', { email: recipient.label })
          : t('chat.sharePage.contact.noAccount', { email: recipient.email ?? recipient.label })}
      </p>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { void switchToLink(); }}>
        {busy ? <Spinner className="size-3.5" aria-hidden /> : null}
        {t('chat.sharePage.contact.useLink')}
      </Button>
    </div>
  );
}
