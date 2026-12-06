import React from 'react';

import { planSessionMove, type SessionMovePlan } from '@/lib/locations/machine-work-api';

export function useSessionMovePlan(machineId: string, sessionId: string, source: string | null) {
  const [plan, setPlan] = React.useState<SessionMovePlan | null>(null);
  const [checkout, setCheckout] = React.useState<string | null>(null);
  const [push, setPush] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    setPlan(null);
    setError(null);
    void planSessionMove(machineId, sessionId, source, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setPlan(next);
      setCheckout(next.checkouts[0]?.directory ?? null);
      setPush(false);
    }, (failure: unknown) => {
      if (!controller.signal.aborted) setError(failure);
    });
    return () => controller.abort();
  }, [machineId, sessionId, source]);

  return { plan, checkout, setCheckout, push, setPush, error, setError };
}
