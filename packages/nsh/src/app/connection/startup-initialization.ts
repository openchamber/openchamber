import { signal } from "nsh";

import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { getFallbackProjectDirectory } from "@/stores/config/projectDefaults";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { attemptWithProject, retryRound } from "./retry-rounds";

const exhausted = signal(false);
export const initRetryExhausted = () => exhausted();

const PROJECT_WAIT_MS = 30_000;

function lateProject(): Promise<boolean> {
  if (getFallbackProjectDirectory()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (found: boolean) => { clearTimeout(timer); stop(); resolve(found); };
    const timer = setTimeout(() => finish(false), PROJECT_WAIT_MS);
    const stop = useProjectsStore.subscribe(() => { if (getFallbackProjectDirectory()) finish(true); });
  });
}

function attempt(current: () => boolean): Promise<void> {
  const config = () => useConfigStore.getState();
  return attemptWithProject({
    initialize: () => config().initializeApp(),
    withoutCatalog: () => config().isInitialized && !config().providersLoaded && !config().agentsLoaded,
    lateProject: async () => await lateProject() && !config().agentsLoaded,
    current,
    failed: () => config().lastInitFailure?.step === "loadAgents" && !config().agentsLoaded,
    reopen: () => useConfigStore.setState({ isInitialized: false }),
  });
}

let generation = 0;

function currentRound(): () => boolean {
  const round = generation;
  const sameRuntime = captureRuntimeInstance();
  return () => round === generation && sameRuntime();
}

export async function initializeWithRetries(): Promise<void> {
  generation += 1;
  const current = currentRound();
  exhausted.set(false);
  const failed = await retryRound({
    attempt: () => attempt(current),
    succeeded: () => useConfigStore.getState().isInitialized,
    current,
  });
  if (failed) exhausted.set(true);
}

export async function retryInitialization(): Promise<void> {
  const current = currentRound();
  await attempt(current);
  if (current() && !useConfigStore.getState().isInitialized) void initializeWithRetries();
}
