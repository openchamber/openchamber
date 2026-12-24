const MAX_RETRIES = 10;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 4000;

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

type Round = {
  attempt: () => Promise<void>;
  succeeded: () => boolean;
  current: () => boolean;
  wait?: (ms: number) => Promise<void>;
};

export async function retryRound({ attempt, succeeded, current, wait = pause }: Round): Promise<boolean> {
  await attempt();
  for (let retry = 0; retry < MAX_RETRIES; retry += 1) {
    if (!current() || succeeded()) return false;
    await wait(Math.min(BASE_DELAY_MS * 2 ** Math.max(0, retry - 1), MAX_DELAY_MS));
    if (!current() || succeeded()) return false;
    await attempt();
  }
  return current() && !succeeded();
}

type ProjectAttempt = {
  initialize: () => Promise<void>;
  withoutCatalog: () => boolean;
  lateProject: () => Promise<boolean>;
  current: () => boolean;
  failed: () => boolean;
  reopen: () => void;
};

export async function attemptWithProject({ initialize, withoutCatalog, lateProject, current, failed, reopen }: ProjectAttempt): Promise<void> {
  await initialize();
  if (!current() || !withoutCatalog()) return;
  if (!await lateProject() || !current()) return;
  await initialize();
  if (current() && failed()) reopen();
}
