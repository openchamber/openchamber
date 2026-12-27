import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useExtensionWaitsStore, type ExtensionWait } from '@/sync/extension-waits';
import { stopExtensionWaits } from '@/sync/extension-waits-sync';

const NO_WAITS: readonly ExtensionWait[] = [];

export const useSessionWaits = (sessionId: string | null): readonly ExtensionWait[] => useExtensionWaitsStore(
  React.useCallback((state) => (sessionId ? state.bySession.get(sessionId) ?? NO_WAITS : NO_WAITS), [sessionId]),
);

export const useStopWaits = (sessionId: string | null) => {
  const { t } = useI18n();
  return (waitId?: string) => {
    if (!sessionId) return;
    void stopExtensionWaits(sessionId, waitId).catch((error) => {
      console.warn('[extension-waits] failed to stop waiting', error);
      toast.error(t('chat.extensionWait.toast.stopFailed'));
    });
  };
};
