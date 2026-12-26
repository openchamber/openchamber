import React from 'react';

import { SettingsGroupTitle } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { BusyButton } from '@/components/sections/BusyButton';
import { BusyDots } from '@/components/ui/busy-dots';
import { useQrDataUrl } from '@/hooks/useQrDataUrl';
import type { AccountKeys } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';

export const InvitePanel: React.FC<{
  invitation: AccountKeys['invitation'];
  busy: boolean;
  onOpen: () => void;
  onClose: () => void;
}> = ({ invitation, busy, onOpen, onClose }) => {
  const { t, locale } = useI18n();
  const qr = useQrDataUrl(invitation?.link ?? null);
  if (!invitation) {
    return <BusyButton size="sm" variant="outline" busy={busy} onClick={onOpen}>{t('settings.account.storage.invite.title')}</BusyButton>;
  }
  const time = new Date(invitation.expiresAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="oc-tile-inset space-y-2 rounded-md p-3">
      <SettingsGroupTitle>{t('settings.account.storage.invite.title')}</SettingsGroupTitle>
      <p className="typography-meta text-muted-foreground">{t('settings.account.storage.invite.description')}</p>
      {qr ? <img src={qr} alt={t('settings.account.storage.invite.qrAlt')} className="size-44 rounded-md bg-white p-1" /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="typography-micro text-muted-foreground">
          {t('settings.account.storage.invite.waiting')}<BusyDots /> {t('settings.account.storage.code.expires', { time })}
        </span>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>{t('settings.common.actions.cancel')}</Button>
      </div>
    </div>
  );
};
