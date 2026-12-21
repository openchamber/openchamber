import React from 'react';

import type { GuestStatusSummaryHandler } from '@/lib/guests/status-summary';

const useGuestStatusScope = (directory: string | undefined, sessionId: string | null): number => {
  const [scope, setScope] = React.useState({ directory, sessionId, generation: 1 });
  if (scope.directory === directory && scope.sessionId === sessionId) return scope.generation;
  const generation = scope.generation + 1;
  setScope({ directory, sessionId, generation });
  return generation;
};

export const useGuestStatusSummary = (onStatusSummary: GuestStatusSummaryHandler | undefined, directory: string | undefined, sessionId: string | null) => {
  const statusScope = useGuestStatusScope(directory, sessionId);
  const statusScopeRef = React.useRef(statusScope);
  statusScopeRef.current = statusScope;
  const onStatusSummaryRef = React.useRef(onStatusSummary);
  onStatusSummaryRef.current = onStatusSummary;
  return { hasStatusSummary: Boolean(onStatusSummary), statusScope, statusScopeRef, onStatusSummaryRef };
};
