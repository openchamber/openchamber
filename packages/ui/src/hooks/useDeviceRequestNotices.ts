import React from 'react';

import { openDeepLinkUrl } from '@/apps/deepLinkNavigation';
import { toast } from '@/components/ui';
import { accountStorageBackend, type AccountKeys } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';
import { isCapacitorApp } from '@/lib/platform';
import { useUIStore } from '@/stores/useUIStore';

const openAccountPage = () => {
  if (isCapacitorApp()) {
    openDeepLinkUrl('openchamber://settings/account');
    return;
  }
  const ui = useUIStore.getState();
  ui.setSettingsPage('account');
  ui.setSettingsDialogOpen(true);
};

export const useDeviceRequestNotices = (enabled: boolean): void => {
  const { t } = useI18n();
  const tRef = React.useRef(t);
  tRef.current = t;

  React.useEffect(() => {
    if (!enabled) return undefined;
    const seen = new Set<string>();
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    const notice = (accounts: AccountKeys[]) => {
      for (const account of accounts) {
        for (const request of account.pendingEnrolments) {
          if (seen.has(request.id)) continue;
          seen.add(request.id);
          const device = request.deviceName ?? tRef.current('settings.account.storage.requests.unnamed');
          toast.info(tRef.current('settings.account.storage.notice.title'), {
            id: `device-request-${request.id}`,
            description: tRef.current('settings.account.storage.requests.ask', { device }),
            duration: 30_000,
            action: { label: tRef.current('settings.account.storage.notice.review'), onClick: openAccountPage },
          });
        }
      }
    };
    void accountStorageBackend().then(async (backend) => {
      if (cancelled) return;
      unsubscribe = backend.subscribe({ keys: notice });
      const answer = await backend.keys().catch(() => null);
      if (!cancelled && answer) notice(answer.accounts);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [enabled]);
};
