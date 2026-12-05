import React from 'react';

import { matchProjectOnMachine, readCarryCandidates, type CarryCandidate, type MachineCheckout } from '@/lib/locations/machine-work-api';

export type SendProjectChoices = { identity: string; checkouts: MachineCheckout[]; routeIsSecure: boolean; files: CarryCandidate[]; truncated: boolean };

export function useSendProjectChoices(machineId: string | null, directory: string) {
  const [loaded, setLoaded] = React.useState<SendProjectChoices | null>(null);
  const [target, setTarget] = React.useState<string | 'clone'>('clone');
  const [picked, setPicked] = React.useState<ReadonlySet<string>>(new Set());
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (!machineId) return;
    const controller = new AbortController();
    setLoaded(null);
    setError(null);
    void Promise.all([matchProjectOnMachine(machineId, directory, controller.signal), readCarryCandidates(directory, controller.signal)])
      .then(([match, candidates]) => {
        setLoaded({ ...match, files: candidates.files, truncated: candidates.truncated });
        setTarget(match.checkouts[0]?.directory ?? 'clone');
        setPicked(new Set(candidates.files.filter((file) => file.suggested).map((file) => file.path)));
      }, (failure: unknown) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [directory, machineId]);

  return { loaded, target, setTarget, picked, setPicked, error, setError };
}
