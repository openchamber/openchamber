import React from 'react';

import { Button, ButtonFeedback } from '@/components/ui/button';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { declinePhoneNotificationsAsk, setNotificationsAsk, turnOnPhoneNotifications, useNotificationsAsk } from '@/lib/account/phoneNotifications';
import { useI18n } from '@/lib/i18n';

export const MobileNotificationsAsk: React.FC = () => {
  const { t } = useI18n();
  const ask = useNotificationsAsk();
  const setAsk = setNotificationsAsk;
  const [busy, setBusy] = React.useState(false);
  const open = ask !== null;
  const blocked = ask?.blocked === true;

  const notNow = () => {
    declinePhoneNotificationsAsk();
    setAsk(null);
  };

  const turnOn = async () => {
    setBusy(true);
    const state = await turnOnPhoneNotifications();
    setBusy(false);
    if (state === 'on' || state === 'error') {
      setAsk(null);
      return;
    }
    declinePhoneNotificationsAsk();
    setAsk({ blocked: true });
  };

  return (
    <MobileOverlayPanel
      open={open}
      title={t('mobile.account.notificationsAsk.title')}
      onClose={notNow}
      footer={(
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={notNow}>{t('mobile.account.notificationsAsk.notNow')}</Button>
          {blocked ? null : (
            <Button onClick={() => void turnOn()} disabled={busy} aria-busy={busy}>
              <ButtonFeedback state={busy ? 'pending' : null}>{t('mobile.account.notificationsAsk.turnOn')}</ButtonFeedback>
            </Button>
          )}
        </div>
      )}
    >
      <div className="space-y-2 px-2 pb-1">
        <p className="typography-ui text-foreground">{t('mobile.account.notificationsAsk.description')}</p>
        {blocked ? <p className="typography-meta text-[var(--status-warning)]">{t('mobile.account.notificationsAsk.blocked')}</p> : null}
      </div>
    </MobileOverlayPanel>
  );
};
