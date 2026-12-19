import { signal } from "nsh";

import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { useConfigStore } from "@/stores/useConfigStore";

import { retryRound } from "./retry-rounds";

const exhausted = signal(false);
export const initRetryExhausted = () => exhausted();

let generation = 0;

export async function initializeWithRetries(): Promise<void> {
  const round = ++generation;
  const sameRuntime = captureRuntimeInstance();
  exhausted.set(false);
  const failed = await retryRound({
    attempt: () => useConfigStore.getState().initializeApp(),
    succeeded: () => useConfigStore.getState().isInitialized,
    current: () => round === generation && sameRuntime(),
  });
  if (failed) exhausted.set(true);
}

export async function retryInitialization(): Promise<void> {
  await useConfigStore.getState().initializeApp();
  if (!useConfigStore.getState().isInitialized) void initializeWithRetries();
}
