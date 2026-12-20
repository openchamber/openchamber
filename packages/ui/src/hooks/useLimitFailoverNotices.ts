
import React from 'react';

import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { useConfigStore } from '@/stores/useConfigStore';

export const useLimitFailoverNotices = (): void => {
  const { t } = useI18n();

  React.useEffect(() => subscribeOpenchamberEvents((event) => {
    if (event.type !== 'limit-failover') return;
    const { failover } = event;
    const providers = useConfigStore.getState().providers;
    const provider = (id: string) => providers.find((candidate) => candidate.id === id);
    if (failover.kind === 'account') {
      const providerName = provider(failover.providerId)?.name || failover.providerId;
      const account = { provider: providerName, to: failover.toAccount };
      if (failover.fromAccount) {
        const from = { ...account, from: failover.fromAccount };
        toast.info(failover.borrowed ? t('chat.limitFailover.toast.accountBorrowed', from) : t('chat.limitFailover.toast.account', from));
      } else {
        toast.info(failover.borrowed ? t('chat.limitFailover.toast.accountBorrowedUnknown', account) : t('chat.limitFailover.toast.accountUnknown', account));
      }
      return;
    }
    toast.info(t('chat.limitFailover.toast.model', {
      model: getProviderModelDisplayName(provider(failover.providerId), failover.modelId),
      fallback: getProviderModelDisplayName(provider(failover.toProviderId), failover.toModelId),
    }));
  }), [t]);
};
