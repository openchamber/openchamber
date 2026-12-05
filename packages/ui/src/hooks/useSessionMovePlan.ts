import React from 'react';

import { planSessionMove, type SessionMovePlan } from '@/lib/locations/machine-work-api';

export function useSessionMovePlan(machineId: string | null, sessionId: string) {
  const [plan, setPlan] = React.useState<SessionMovePlan | null>(null);
  const [checkout, setCheckout] = React.useState<string | null>(null);
  const [push, setPush] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (!machineId) return;
    const controller = new AbortController();
    setPlan(null);
    setError(null);
    void planSessionMove(machineId, sessionId, controller.signal).then((next) => {
      setPlan(next);
      setCheckout(next.checkouts[0]?.directory ?? null);
      setPush(false);
    }, (failure: unknown) => {
      if (!controller.signal.aborted) setError(failure);
    });
    return () => controller.abort();
  }, [machineId, sessionId]);

  return { plan, checkout, setCheckout, push, setPush, error, setError };
}
