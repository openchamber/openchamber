import React from 'react';

import { useAccountStorage } from '@/hooks/useAccountStorage';
import { useEnrolmentFlows } from '@/hooks/useEnrolmentFlows';
import { useI18n } from '@/lib/i18n';

import { EnrolmentRequest } from './EnrolmentRequest';

export const PhoneDeviceRequests: React.FC = () => {
  const { t } = useI18n();
  const storage = useAccountStorage(true);
  const keys = storage.keys?.find((entry) => entry.keys === 'ready' && entry.pendingEnrolments.length > 0) ?? null;
  const { busy, requestActions } = useEnrolmentFlows(storage, keys);
  if (!keys) return null;
  return (
    <div className="space-y-2">
      <p className="typography-ui-label text-foreground">{t('settings.account.storage.requests.title')}</p>
      {keys.pendingEnrolments.map((request) => (
        <EnrolmentRequest key={request.id} request={request} busy={busy} actions={requestActions} />
      ))}
    </div>
  );
};
