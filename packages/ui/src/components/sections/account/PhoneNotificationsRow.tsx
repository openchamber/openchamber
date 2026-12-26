import React from 'react';

import { BusyButton } from '@/components/sections/BusyButton';
import { usePhoneNotifications } from '@/lib/account/phoneNotifications';
import { useI18n } from '@/lib/i18n';

export const PhoneNotificationsRow: React.FC = () => {
  const { t } = useI18n();
  const { state, turnOn } = usePhoneNotifications();
  const [busy, setBusy] = React.useState(false);
  if (state === null || state === 'on') return null;
  const press = async () => {
    setBusy(true);
    await turnOn();
    setBusy(false);
  };
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="min-w-0 typography-meta text-muted-foreground">
        {state === 'blocked' ? t('settings.account.notifications.blocked') : t('settings.account.notifications.off')}
      </p>
      {state === 'blocked' ? null : (
        <BusyButton size="sm" variant="ghost" className="shrink-0" onClick={() => void press()} busy={busy}>
          {t('settings.account.notifications.turnOn')}
        </BusyButton>
      )}
    </div>
  );
};
