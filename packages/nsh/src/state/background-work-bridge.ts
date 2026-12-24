import { effect, untracked, type Accessor } from "nsh";
import { Workspace } from "openchamber-native";
import type { SessionEventNotice } from "openchamber-native";

import { applyBackgroundImageEvents } from "@/sync/background-images";
import { applyBackgroundShellEvents } from "@/sync/background-shells";

import { streamReconnects } from "./connection-bridge";
import { readRunningShells } from "./running-work";
import { getRuntimeKey } from "./runtime-switch";
import { noticeEvents } from "./session-event-notices";

export function applyBackgroundNotices(notices: readonly SessionEventNotice[]): void {
  for (const notice of notices) {
    for (const { directory, event } of noticeEvents(notice)) {
      applyBackgroundShellEvents(directory, [event]);
      applyBackgroundImageEvents(directory, [event]);
    }
  }
}

export function bridgeBackgroundWork(): void {
  Workspace.subscribeBackgroundEvents(applyBackgroundNotices);
}

export function followRunningShells(directory: Accessor<string | null>): void {
  effect(() => {
    const shown = directory();
    streamReconnects();
    getRuntimeKey();
    if (shown) untracked(() => void readRunningShells(shown));
  });
}
