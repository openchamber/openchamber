import { cleanup, computed, effect, signal, untracked } from "nsh";

import { observeRuntimeAuthResponse } from "@/lib/runtime-auth-expiry";
import { renewWatchedFiles } from "@/lib/watchedFiles";
import { runBackgroundNetworkTask } from "@/lib/background-network";
import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useMessageQueueStore } from "@/stores/messageQueueStore";
import { refreshBackgroundImages } from "@/sync/background-images";
import { notifyStreamGap } from "@/sync/stream-gap";

import { status as nativeStatus } from "../sources/desktop-data";
import { memo } from "./bind";
import { trackReadableServer } from "./readable-server";
import { getRuntimeKey } from "./runtime-switch";

const reconnects = signal(0);
export const streamReconnects = () => reconnects();

const followed = signal<ReturnType<typeof trackReadableServer> | null>(null);
export const readableServer = computed(() => {
  const tracked = followed();
  return tracked ? tracked.server() : nativeStatus().state === "open" ? nativeStatus().server : null;
});

function readAfterGap() {
  void useMessageQueueStore.getState().resync().catch(() => undefined);
  renewWatchedFiles();
  void runBackgroundNetworkTask(() => refreshBackgroundImages(() => opencodeClient.listRunningImageJobs())).catch(() => undefined);
  notifyStreamGap(getRuntimeKey());
  reconnects.update((count) => count + 1);
}

export function followNativeConnection(): void {
  const state = memo(() => nativeStatus().state);
  const readable = trackReadableServer(untracked(nativeStatus).server);
  followed.set(readable);
  cleanup(() => followed.set(null));
  effect(() => {
    const current = state();
    untracked(() => {
      const { server, error } = nativeStatus();
      if (readable.follow(current, server)) readAfterGap();
      if (current === "open") useConfigStore.setState({ isConnected: true, hasEverConnected: true, connectionPhase: "connected" });
      if (current === "down") {
        useConfigStore.setState((held) => ({
          isConnected: false,
          connectionPhase: held.hasEverConnected ? "reconnecting" : "connecting",
          lastDisconnectReason: error,
        }));
      }
    });
  });
  const refused = memo(() => nativeStatus().state === "down" && /\b401\b/.test(nativeStatus().error));
  effect(() => {
    if (refused()) untracked(() => observeRuntimeAuthResponse("/api/event", 401));
  });
}
