import React from 'react';

import type { AccountSummary } from '@/lib/account/status';
import { accountActions, connectAccountStore } from '@/stores/useOpenChamberAccountStore';

export function useAccountRefreshOnOpen(): void {
  React.useEffect(() => {
    void accountActions.refresh();
  }, []);
}

export function useAccountAvatar(account: AccountSummary): string | null {
  const [src, setSrc] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!account.hasAvatar) {
      setSrc(null);
      return;
    }
    let cancelled = false;
    let release: string | null = null;
    void accountActions.avatar(account.id).then((avatar) => {
      if (!avatar) return;
      if (avatar.revoke) release = avatar.url;
      if (cancelled) {
        if (release) URL.revokeObjectURL(release);
        return;
      }
      setSrc(avatar.url);
    });
    return () => {
      cancelled = true;
      if (release) URL.revokeObjectURL(release);
    };
  }, [account.id, account.hasAvatar, account.checkedAt]);

  return src;
}

export function useAccountStatusOnMount(): void {
  React.useEffect(() => connectAccountStore(), []);
}
