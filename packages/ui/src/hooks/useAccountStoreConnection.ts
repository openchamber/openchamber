import React from 'react';

import { toast } from '@/components/ui';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import { connectAccountStore } from '@/stores/useOpenChamberAccountStore';

export const useAccountStoreConnection = (): void => {
  React.useEffect(() => connectAccountStore((emails) => {
    const { dictionary } = useI18nStore.getState();
    for (const email of emails) toast.info(formatMessage(dictionary, 'settings.account.toast.signedOutRemotely', { email }));
  }), []);
};
