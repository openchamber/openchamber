import type { AccountLink } from '@openchamber/account-core';
import React from 'react';

import { BusyButton } from '@/components/sections/BusyButton';
import { Button } from '@/components/ui/button';
import { BusyDots } from '@/components/ui/busy-dots';
import { useEnrolmentLinkCheck } from '@/hooks/useEnrolmentLinkCheck';
import { groupedMatch } from '@/lib/account/groupedMatch';
import type { AccountKeys } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';

export const LinkPrompt: React.FC<{
  link: AccountLink;
  keys: AccountKeys;
  busy: boolean;
  checkCode: (enrolmentId: string, code: string) => Promise<string | null>;
  onConfirm: (link: AccountLink) => void;
  onDismiss: () => void;
}> = ({ link, keys, busy, checkCode, onConfirm, onDismiss }) => {
  const { t } = useI18n();
  const otherAccount = link.accountId !== keys.accountId;
  const request = link.type === 'add-device' ? keys.pendingEnrolments.find((entry) => entry.id === link.enrolmentId) ?? null : null;
  const missing = link.type === 'add-device' && !request;
  const device = request?.deviceName ?? t('settings.account.storage.requests.unnamed');
  const enrolmentId = link.type === 'add-device' && request && !otherAccount ? link.enrolmentId : null;
  const check = useEnrolmentLinkCheck(enrolmentId, link.code, checkCode);

  const question = otherAccount
    ? t('settings.account.storage.scan.otherAccount')
    : missing
      ? t('settings.account.storage.scan.noRequest')
      : link.type === 'join-account'
        ? t('settings.account.storage.link.join')
        : t('settings.account.storage.requests.ask', { device });
  const blocked = otherAccount || missing || (link.type === 'add-device' && check?.state !== 'shown');
  return (
    <div className="space-y-2 rounded-lg bg-[color-mix(in_srgb,var(--status-info)_8%,transparent)] p-3">
      <p className="typography-ui-label text-foreground">{question}</p>
      {check?.state === 'loading' ? <p className="typography-meta text-muted-foreground"><BusyDots /></p> : null}
      {check?.state === 'shown' ? (
        <p className="typography-meta text-foreground">
          {t('settings.account.storage.link.check', { device, code: groupedMatch(check.code) })}
        </p>
      ) : null}
      {check?.state === 'wrong' ? <p className="typography-meta text-[var(--status-error)]">{t('settings.account.storage.link.wrongCode')}</p> : null}
      {check?.state === 'failed' ? <p className="typography-meta text-[var(--status-error)]">{t('settings.account.storage.toast.unreachable')}</p> : null}
      <div className="flex flex-wrap gap-2">
        {blocked ? null : (
          <BusyButton size="sm" busy={busy} onClick={() => onConfirm(link)}>
            {link.type === 'join-account' ? t('settings.account.storage.join.withCode') : t('settings.account.storage.requests.approve')}
          </BusyButton>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>{t('settings.common.actions.cancel')}</Button>
      </div>
    </div>
  );
};
