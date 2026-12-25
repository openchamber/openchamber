import React from 'react';

import { toast } from '@/components/ui';
import { Banner } from '@/components/ui/banner';
import { Button, ButtonFeedback } from '@/components/ui/button';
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
    <Banner
      tone="warning"
      className="mt-1.5"
      action={(
        <Button type="button" size="sm" variant="outline" disabled={busy} aria-busy={busy} onClick={() => { void switchToLink(); }}>
          <ButtonFeedback state={busy ? 'pending' : null}>{t('chat.sharePage.contact.useLink')}</ButtonFeedback>
        </Button>
      )}
    >
      {recipient.status === 'confirm'
        ? t('chat.sharePage.contact.keysChanged', { email: recipient.label })
        : t('chat.sharePage.contact.noAccount', { email: recipient.email ?? recipient.label })}
    </Banner>
  );
}
