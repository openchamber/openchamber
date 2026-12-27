import { Workspace } from "openchamber-native";
import type { SessionEventNotice } from "openchamber-native";

import { fileTreeChanges } from "@/lib/fileTreeChanges";
import type { ToolPart, ToolState } from "@/lib/opencode/model";
import type { SyncEvent } from "@/lib/opencode/events";
import { sessionEvents } from "@/lib/sessionEvents";
import { notifyWatchedFileChanged } from "@/lib/watchedFiles";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { subscribeRuntimeEndpointChanged } from "./runtime-switch";
import { noticeEvents } from "./session-event-notices";

const directoryOf = (sessionID: string, eventDirectory: string): string | null => {
  const session = useGlobalSessionsStore.getState().entityById.get(sessionID);
  const held = session ? resolveGlobalSessionDirectory(session) : null;
  return held ?? (eventDirectory && eventDirectory !== "global" ? eventDirectory : null);
};

type Transition = Extract<SyncEvent, { type: "message.tool.transition" }>["properties"]["transition"];

function finalState(transition: Transition, input: ToolState["input"]): ToolState | null {
  if (transition.kind === "success") {
    return { status: "completed", input, output: transition.output, metadata: transition.metadata, time: { start: transition.end, end: transition.end } };
  }
  if (transition.kind === "failed") {
    return { status: "error", input, error: transition.error, metadata: transition.metadata, time: { start: transition.end, end: transition.end } };
  }
  return null;
}

export function createFileEvents() {
  const running = new Map<string, ToolPart>();

  const apply = (eventDirectory: string, event: SyncEvent) => {
    if (event.type === "filesystem.changed") {
      notifyWatchedFileChanged(event.properties.file);
      return;
    }
    if (event.type === "session.images.changed") {
      sessionEvents.imagesChanged(event.properties.sessionID);
      return;
    }
    if (event.type === "message.part.updated") {
      const { part } = event.properties;
      if (part.type === "tool") running.set(`${part.sessionID}:${part.id}`, part);
      return;
    }
    if (event.type === "message.tool.transition") {
      const { sessionID, messageID, partID, transition } = event.properties;
      const key = `${sessionID}:${partID}`;
      const held = running.get(key);
      if (transition.kind === "called") {
        if (held) running.set(key, { ...held, state: { status: "running", input: transition.input, time: { start: transition.start } } });
        return;
      }
      const state = finalState(transition, held?.state.input ?? {});
      if (!state) return;
      running.delete(key);
      const missedCall = held?.state.status === "pending" && transition.kind === "success";
      const part = missedCall ? undefined : held;
      const directory = directoryOf(sessionID, eventDirectory);
      if (!directory) return;
      if (!part) {
        sessionEvents.requestGitRefresh({ directory });
        fileTreeChanges.unknownChange(directory);
        return;
      }
      const ended: ToolPart = { ...part, messageID, state };
      sessionEvents.requestGitRefreshForToolTransition(directory, part, ended);
      fileTreeChanges.toolTransition(directory, part, ended);
      return;
    }
    if (event.type !== "message.patched" || event.properties.patch.time?.completed === undefined) return;
    const { sessionID, patch } = event.properties;
    const directory = directoryOf(sessionID, eventDirectory);
    if (!directory) return;
    if (patch.shell) fileTreeChanges.unknownChange(directory);
    else if (patch.finish !== undefined) fileTreeChanges.stepCompleted(directory, sessionID, patch.snapshot?.files);
  };

  return {
    apply(notices: readonly SessionEventNotice[]) {
      for (const notice of notices) for (const { directory, event } of noticeEvents(notice)) apply(directory, event);
    },
    reset: () => running.clear(),
  };
}

export function bridgeFileEvents(): void {
  const events = createFileEvents();
  Workspace.subscribeFileEvents(events.apply);
  subscribeRuntimeEndpointChanged(() => {
    events.reset();
    sessionEvents.cancelPendingGitRefreshes();
  });
}
