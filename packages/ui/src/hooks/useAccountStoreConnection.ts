import React from 'react';

import { toast } from '@/components/ui';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import { connectAccountStore, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

import { useAccountPageNotices } from './useAccountPageNotices';
import { useDeviceRequestNotices } from './useDeviceRequestNotices';

export const useAccountStoreConnection = (): void => {
  React.useEffect(() => connectAccountStore((emails) => {
    const { dictionary } = useI18nStore.getState();
    for (const email of emails) toast.info(formatMessage(dictionary, 'settings.account.toast.signedOutRemotely', { email }));
  }), []);
  const signedIn = useOpenChamberAccountStore((state) => state.status?.available === true && state.status.accounts.length > 0);
  useDeviceRequestNotices(signedIn);
  useAccountPageNotices(signedIn);
};
