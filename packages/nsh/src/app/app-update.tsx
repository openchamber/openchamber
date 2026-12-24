import { effect, platform, signal, untracked } from "nsh";

import { useIdleDesktopUpdate } from "@/hooks/useIdleDesktopUpdate";
import { useUpdatePolling } from "@/hooks/useUpdatePolling";
import { pageWindow } from "@/lib/pageWindow";
import { useUpdateStore } from "@/stores/useUpdateStore";

import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { webUpdate } from "./web-update";

export function onceTrue(value: () => boolean) {
  const seen = signal(false);
  effect(() => { if (value()) seen.set(true); });
  return seen;
}

export function UpdatePolling() {
  useHook(() => useUpdatePolling());
  useHook(() => useIdleDesktopUpdate());
  return null;
}

export function appUpdate(onApplied: () => void = () => undefined) {
  const store = select(useUpdateStore, (state) => state);
  const web = webUpdate(() => store().info, () => {
    web.reset();
    if (platform.os === "web") pageWindow().location.reload();
    else onApplied();
  });
  const dialog = () => {
    const update = store();
    return {
      downloading: update.downloading,
      downloaded: update.downloaded,
      installing: update.installing,
      idlePhase: update.idlePhase,
      idleReason: update.idleReason,
      idleRemainingMs: update.idleRemainingMs,
      progress: update.progress,
      runtimeType: update.runtimeType,
      onDownload: () => void update.downloadUpdate(),
      onRestart: () => void update.restartToUpdate(),
      onInstallWhenIdle: update.queueIdleInstall,
      onCancelIdleInstall: () => void update.cancelIdleInstall(),
      ...web.state(),
      onWebUpdate: () => void web.start(),
      onClosed: web.reset,
    };
  };
  const check = async () => {
    await untracked(store).checkForUpdates();
    const { available, error } = useUpdateStore.getState();
    if (error) return { kind: "error" as const, message: error };
    return { kind: available ? "available" as const : "current" as const };
  };
  return { store, dialog, check };
}
