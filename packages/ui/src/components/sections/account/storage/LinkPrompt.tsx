import type { AccountLink } from '@openchamber/account-core';
import React from 'react';

import { Button } from '@/components/ui/button';
import type { AccountKeys } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';

export const LinkPrompt: React.FC<{
  link: AccountLink;
  keys: AccountKeys;
  busy: boolean;
  onConfirm: (link: AccountLink) => void;
  onDismiss: () => void;
}> = ({ link, keys, busy, onConfirm, onDismiss }) => {
  const { t } = useI18n();
  const otherAccount = link.accountId !== keys.accountId;
  const request = link.type === 'add-device' ? keys.pendingEnrolments.find((entry) => entry.id === link.enrolmentId) ?? null : null;
  const missing = link.type === 'add-device' && !request;
  const question = otherAccount
    ? t('settings.account.storage.scan.otherAccount')
    : missing
      ? t('settings.account.storage.scan.noRequest')
      : link.type === 'join-account'
        ? t('settings.account.storage.link.join')
        : t('settings.account.storage.requests.ask', { device: request?.deviceName ?? t('settings.account.storage.requests.unnamed') });
  return (
    <div className="space-y-2 rounded-md bg-[var(--status-info-background)] p-3">
      <p className="typography-ui-label text-foreground">{question}</p>
      <div className="flex flex-wrap gap-2">
        {otherAccount || missing ? null : (
          <Button size="sm" disabled={busy} onClick={() => onConfirm(link)}>
            {link.type === 'join-account' ? t('settings.account.storage.join.withCode') : t('settings.account.storage.requests.approve')}
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>{t('settings.common.actions.cancel')}</Button>
      </div>
    </div>
  );
};
