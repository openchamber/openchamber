import { effect, signal, type Accessor } from "nsh";

import { isDesktopShell } from "@/lib/desktop";
import { getDesktopSystemIdleState } from "@/lib/desktopSystemIdle";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";

const CHECK_MS = 20_000;

export function reportLockedScreen(): void {
  const wanted = select(useUIStore, (state) => state.suppressMobilePushWhileDesktopActive);
  effect(() => {
    if (!wanted() || !isDesktopShell()) return;
    let current = true;
    let wasLocked = false;
    const check = async () => {
      const state = await getDesktopSystemIdleState();
      if (!current || !state) return;
      const locked = state.state === "locked";
      if (locked === wasLocked) return;
      wasLocked = locked;
      const detail = locked ? { state: "locked", active: false, reason: "lock-screen" } : { state: "active", active: true, reason: "unlock-screen" };
      window.dispatchEvent(new CustomEvent("openchamber:system-idle-state", { detail }));
    };
    const timer = setInterval(() => void check(), CHECK_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  });
}

export function appIsQuitting(): Accessor<boolean> {
  const quitting = signal(false);
  effect(() => {
    const changed = (event: Event) => {
      const now = event instanceof CustomEvent && event.detail === true;
      if (now) window.dispatchEvent(new Event("pagehide"));
      quitting.set(now);
    };
    window.addEventListener("openchamber:quitting", changed);
    return () => window.removeEventListener("openchamber:quitting", changed);
  });
  return quitting;
}
