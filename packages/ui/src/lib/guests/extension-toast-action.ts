import { formatMessage, useI18nStore } from '@/lib/i18n';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

import { isGuestExtensionId } from './extension-id.ts';

export const extensionToastAction = (rawGuestId: string | undefined) => {
  const guestId = rawGuestId?.trim() ?? '';
  if (!isGuestExtensionId(guestId)) return undefined;
  const isCurrentRuntime = captureRuntimeInstance();
  return {
    label: formatMessage(useI18nStore.getState().dictionary, 'openInApp.actions.open'),
    onClick: async () => {
      const { openExtensionFromLink } = await import('./open-extension-from-link.ts');
      await openExtensionFromLink(guestId, { isCurrentRuntime });
    },
  };
};
