import React from 'react';

import type { AccountStorageBackend, PlanConflict } from '@/lib/account/storage';

export type PlanConflictView = { state: 'loading' } | { state: 'gone' } | { state: 'ready'; conflict: PlanConflict };

export const usePlanConflict = (backend: AccountStorageBackend | null, key: string | null): PlanConflictView => {
  const [view, setView] = React.useState<PlanConflictView>({ state: 'loading' });
  React.useEffect(() => {
    if (!backend || !key) return undefined;
    let cancelled = false;
    setView({ state: 'loading' });
    void backend.planConflict(key)
      .then((conflict) => { if (!cancelled) setView({ state: 'ready', conflict }); })
      .catch(() => { if (!cancelled) setView({ state: 'gone' }); });
    return () => { cancelled = true; };
  }, [backend, key]);
  return view;
};
