import type { AccountLink } from '@openchamber/account-core';
import React from 'react';

import { useAccountLinkStore } from '@/lib/account/accountLinkStore';
import type { AccountKeys } from '@/lib/account/storage';

export const usePendingAccountLink = (keys: AccountKeys | null) => {
  const pending = useAccountLinkStore((state) => state.link);
  const dismiss = React.useCallback(() => { useAccountLinkStore.getState().take(); }, []);
  const state = keys?.keys ?? null;
  const fits = pending !== null && state !== null
    && (pending.type === 'join-account' ? state === 'needs-enrolment' : state === 'ready' || state === 'rotating');
  const link: AccountLink | null = fits ? pending : null;
  return { link, dismiss };
};
