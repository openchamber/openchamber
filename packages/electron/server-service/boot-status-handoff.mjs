import { setTimeout as delay } from 'node:timers/promises';

const BOOT_STATUS_HANDOFF_MS = 500;

export const bootStatusHasRunningSessions = (snapshot) => Boolean(snapshot)
  && Object.values(snapshot.sessions ?? {}).some((entry) => entry?.status === 'busy' || entry?.status === 'retry');

export const WARM_START_PAGE_WAIT_MS = 1_500;

export const waitAtMost = (promise, ms) => (promise ? Promise.race([promise, delay(ms)]) : Promise.resolve());

export const waitForBootStatusHandoff = (taken) => waitAtMost(taken, BOOT_STATUS_HANDOFF_MS);
