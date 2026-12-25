import React from 'react';

import { confirmMachineAccountMatch, readMachineAccountJob, startMachineAccountJob, type MachineProvisionJob } from '@/lib/locations/machine-work-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { everyDelay } from '@/lib/timing/everyDelay';

const POLL_MS = 1500;

export function useMachineAccountJob(machineId: string, autoStart: boolean) {
  const [latestJob, setJob] = React.useState<MachineProvisionJob | null>(null);
  const job = latestJob?.state === 'cancelled' ? null : latestJob;
  const [requestError, setRequestError] = React.useState<unknown>(null);
  const [starting, setStarting] = React.useState(false);
  const running = job?.state === 'running';

  const start = React.useCallback(async () => {
    const isCurrentRuntime = captureRuntimeInstance();
    setStarting(true);
    setRequestError(null);
    try {
      const answer = await startMachineAccountJob(machineId);
      if (isCurrentRuntime()) setJob(answer.job);
    } catch (failure) {
      if (isCurrentRuntime()) setRequestError(failure);
    } finally {
      setStarting(false);
    }
  }, [machineId]);

  React.useEffect(() => {
    const controller = new AbortController();
    void readMachineAccountJob(machineId, controller.signal).then((answer) => {
      if (answer.job && answer.job.state !== 'cancelled') setJob(answer.job);
      else if (autoStart) void start();
    }, () => {
      if (autoStart) void start();
    });
    return () => controller.abort();
  }, [autoStart, machineId, start]);

  React.useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    const stop = everyDelay(POLL_MS, () => {
      void readMachineAccountJob(machineId, controller.signal).then((answer) => setJob(answer.job), () => undefined);
    });
    return () => {
      controller.abort();
      stop();
    };
  }, [machineId, running]);

  const confirmMatch = React.useCallback(async () => {
    const isCurrentRuntime = captureRuntimeInstance();
    try {
      const answer = await confirmMachineAccountMatch(machineId);
      if (isCurrentRuntime()) setJob(answer.job);
    } catch (failure) {
      if (isCurrentRuntime()) setRequestError(failure);
    }
  }, [machineId]);

  return { job, requestError, starting, running, start, confirmMatch };
}
