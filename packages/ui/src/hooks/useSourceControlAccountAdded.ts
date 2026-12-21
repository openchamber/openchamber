import React from 'react';

import type { SourceControlIdentity } from '@/lib/api/types';
import { getSourceControlAuthKey, useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';

type AuthEntry = ReturnType<typeof useSourceControlAuthStore.getState>['entries'][string] | undefined;

export const useSourceControlAccountAdded = (identity: SourceControlIdentity, onAdded: () => void): void => {
  const handler = React.useRef(onAdded);
  handler.current = onAdded;
  const { provider, instance } = identity;

  React.useEffect(() => {
    const key = getSourceControlAuthKey({ provider, instance });
    let known: Set<string> | null = null;
    let fired = false;
    const check = (entry: AuthEntry) => {
      if (fired || !entry?.hasChecked || entry.isLoading) return;
      const ids = new Set((entry.status?.accounts ?? []).map(({ id }) => id));
      if (!known) {
        known = ids;
        return;
      }
      const before = known;
      if (![...ids].some((id) => !before.has(id))) return;
      fired = true;
      handler.current();
    };
    check(useSourceControlAuthStore.getState().entries[key]);
    return useSourceControlAuthStore.subscribe((state) => check(state.entries[key]));
  }, [provider, instance]);
};
