import { subscribeOpenchamberEvents, type ControlStreamSyncEvent } from "@/lib/openchamberEvents";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { afterDelay } from "@/lib/timing/afterDelay";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { shouldConsumeBulkArchiveEcho } from "@/sync/bulk-archive-echo";
import { reseedHostStatuses, seedGlobalSessionStatusFromHost } from "@/sync/host-session-status-seed";
import { applySessionEventsToGlobalSessions } from "@/sync/session-event-router";
import { shareAnswerToastFor, showShareAnswerToast } from "@/sync/share-answer-toast";
import { applyControlStreamOnlyEvent } from "@/sync/sync-control-events";

import { webContextWindowOwner } from "../host/web-context-window";
import { workflowRunsCatchUp } from "./workflow-runs-catch-up";

const STATUS_RESEED_DELAY_MS = 50;

function apply(event: ControlStreamSyncEvent, runtimeKey: string): void {
  switch (event.type) {
    case "openchamber.page-waiting":
    case "openchamber.page-settled":
      return;
    case "session.patched":
      if (!shouldConsumeBulkArchiveEcho(event, runtimeKey)) applySessionEventsToGlobalSessions([event]);
      return;
    default:
      applyControlStreamOnlyEvent(event);
  }
}

export function subscribeControlStream(runtimeKey: string): () => void {
  const panelPage = webContextWindowOwner() !== null;
  const machines = new Set<string>();
  const workflowRuns = workflowRunsCatchUp(useWorkflowRunsStore);
  let all = false;
  let cancel: (() => void) | undefined;
  const reseed = () => {
    cancel = undefined;
    if (runtimeKey !== getRuntimeKey()) return;
    void reseedHostStatuses({ all, machines: new Set(machines) }).catch(() => undefined);
    machines.clear();
    all = false;
  };
  const stop = subscribeOpenchamberEvents((event) => {
    if (runtimeKey !== getRuntimeKey()) return;
    if (event.type === "notification") {
      const answer = panelPage ? null : shareAnswerToastFor(event.payload);
      if (answer) showShareAnswerToast(answer);
    } else if (event.type === "event-stream-ready") {
      workflowRuns.streamReady();
      void seedGlobalSessionStatusFromHost().catch(() => undefined);
    } else if (event.type === "session-statuses-ready") {
      if (event.nodeId) machines.add(event.nodeId);
      else all = true;
      cancel ??= afterDelay(STATUS_RESEED_DELAY_MS, reseed);
    } else if (event.type === "control-sync") {
      apply(event.event, runtimeKey);
    }
  });
  return () => {
    cancel?.();
    workflowRuns.stop();
    stop();
  };
}
