import { effect, untracked } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import { beginLastSessionRestore } from "@/sync/last-session-restore";
import type { LastSessionRestoreResult } from "@/sync/last-session-restore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { select } from "../state/bind";
import { hasWebSessionRoute } from "./web-session-route";

/** React's App restores the last open session after a reload (beginLastSessionRestore); a failed attempt made before the config was initialized runs again once it is. `begin` starts over, as after the first runtime connect. */
export function lastSessionRestore(): { begin: () => void } {
  const hasInitialRoute = hasWebSessionRoute();
  let restoreAttempt: (() => Promise<LastSessionRestoreResult>) | null = null;
  let restoreRunning = false;
  let restoreDone = false;
  const runRestore = () => {
    const attempt = restoreAttempt;
    if (!attempt || restoreRunning || restoreDone) return;
    const startedInitialized = useConfigStore.getState().isInitialized;
    restoreRunning = true;
    void attempt().then((result) => {
      restoreRunning = false;
      if (result !== "failed" || startedInitialized) {
        restoreDone = true;
        return;
      }
      if (useConfigStore.getState().isInitialized) runRestore();
    });
  };
  const begin = () => {
    if (hasInitialRoute) return;
    restoreDone = false;
    restoreAttempt = beginLastSessionRestore({ selectNow: !useSessionUIStore.getState().currentSessionId, refresh: false });
    runRestore();
  };
  untracked(begin);
  const configInitialized = select(useConfigStore, (state) => state.isInitialized);
  effect(() => {
    configInitialized();
    untracked(runRestore);
  });
  return { begin };
}
