import { cleanup } from "nsh";

import { flushDeferredStorage } from "@/stores/utils/safeStorage";

import { localStorageState, recoverStorage } from "../../state/storage";

export function flushOnLeaving(flush: () => void): void {
  const flushShown = () => {
    flush();
    flushDeferredStorage();
  };
  const visibilityChanged = () => {
    if (document.hidden) flushShown();
    else if (!localStorageState().durable) void recoverStorage();
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", visibilityChanged);
    document.addEventListener("freeze", flushShown);
    cleanup(() => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      document.removeEventListener("freeze", flushShown);
    });
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flushShown);
    window.addEventListener("openchamber:flush-persisted-state", flushShown);
    cleanup(() => {
      window.removeEventListener("pagehide", flushShown);
      window.removeEventListener("openchamber:flush-persisted-state", flushShown);
    });
  }
  cleanup(flushShown);
}
