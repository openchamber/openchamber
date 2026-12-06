import React from 'react';

import { matchProjectOnMachine, readCarryCandidates, type CarryCandidate, type MachineCheckout } from '@/lib/locations/machine-work-api';

type SendProjectChoices = { identity: string; checkouts: MachineCheckout[]; routeIsSecure: boolean; kept: boolean; files: CarryCandidate[]; truncated: boolean };

const defaultPicks = (target: string, files: CarryCandidate[]) =>
  new Set(target === 'clone' ? files.filter((file) => file.suggested).map((file) => file.path) : []);

export function useSendProjectChoices(machineId: string | null, directory: string) {
  const [loaded, setLoaded] = React.useState<{ machineId: string; directory: string; choices: SendProjectChoices } | null>(null);
  const [target, setTarget] = React.useState('clone');
  const [picked, setPicked] = React.useState<ReadonlySet<string>>(new Set());
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (!machineId) return;
    const controller = new AbortController();
    setLoaded(null);
    setError(null);
    void Promise.all([matchProjectOnMachine(machineId, directory, controller.signal), readCarryCandidates(directory, controller.signal)])
      .then(([match, candidates]) => {
        if (controller.signal.aborted) return;
        setLoaded({ machineId, directory, choices: { ...match, files: candidates.files, truncated: candidates.truncated } });
        const defaultTarget = match.checkouts[0]?.directory ?? 'clone';
        setTarget(defaultTarget);
        setPicked(defaultPicks(defaultTarget, candidates.files));
      }, (failure: unknown) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [directory, machineId]);

  const choices = loaded?.machineId === machineId && loaded.directory === directory ? loaded.choices : null;
  const selectTarget = (directory: string) => {
    if (target === directory || !choices) return;
    setTarget(directory);
    setPicked(defaultPicks(directory, choices.files));
  };
  return { loaded: choices, target, selectTarget, picked, setPicked, error, setError };
}
