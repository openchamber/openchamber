import React from 'react';

import { useSharedPageTabTitle } from '@/hooks/useSharedPageTabTitle';

import { useOpenSharedPage } from '../pageRoute';

export function useOpenReceivedPage() {
  const open = useOpenSharedPage();
  return React.useCallback((receivedId: string, title: string) => {
    open({ kind: 'received', receivedId }, title);
  }, [open]);
}

export function useReceivedPageTabTitle(receivedId: string, title: string | null) {
  const route = React.useMemo(() => ({ kind: 'received' as const, receivedId }), [receivedId]);
  useSharedPageTabTitle(route, title);
}
