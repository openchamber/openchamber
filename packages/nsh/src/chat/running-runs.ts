import type { MessageShell, PartShell } from "openchamber-native";

import { isFinalToolStatus, type Session, type ToolPart } from "@/lib/opencode/model";
import { readSubagentRun, runningSubagentRunMessage } from "@/lib/opencode/subagent-run";
import { isSubagentTool, subagentSessionId } from "@/lib/opencode/tools";
import { selectWorkflowsShown } from "@/lib/workflows/availability";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { sessionRecord } from "../state/session-records";
import { timelineMessage, UNKNOWN_TIME } from "./turns";

function accountedChildren(messages: readonly MessageShell[], toolPartOf: (part: PartShell) => ToolPart, ended: boolean) {
  const known = new Set<string>();
  let unjoinedCallSince = Infinity;
  for (const message of messages) {
    const run = message.role === "notice" ? readSubagentRun(timelineMessage(message)) : undefined;
    if (run) known.add(run.childSessionID);
    if (message.role !== "assistant") continue;
    for (const shell of message.parts) {
      if (shell.kind !== "tool" || !isSubagentTool(shell.tool ?? "")) continue;
      const { state } = toolPartOf(shell);
      const childID = state.status === "pending" ? undefined : subagentSessionId(state.metadata);
      if (childID) known.add(childID);
      else if (!ended && !isFinalToolStatus(state.status)) {
        unjoinedCallSince = Math.min(unjoinedCallSince, state.status === "running" ? state.time.start : message.created);
      }
    }
  }
  return { known, unjoinedCallSince };
}

const answered = new Set<string>();

function workflowAgents(sessionId: string): ReadonlySet<string> | null {
  if (!selectWorkflowsShown(useUIStore.getState())) return new Set();
  const { bySession, load } = useWorkflowRunsStore.getState();
  const held = bySession[sessionId];
  if (!held || held.status === "idle") void load(sessionId);
  if (held?.status === "ready" || held?.status === "error") answered.add(sessionId);
  if (!held || !answered.has(sessionId)) return null;
  return new Set(held.runs.flatMap((run) => run.agents.flatMap((agent) => agent.sessionId ? [agent.sessionId] : [])));
}

const shells = new Map<string, MessageShell>();

function runShell(parentId: string, child: Session): MessageShell {
  const message = runningSubagentRunMessage(parentId, child);
  const notice = JSON.stringify(message);
  const held = shells.get(message.id);
  if (held?.notice === notice) return held;
  const shell: MessageShell = { id: message.id, role: "notice", created: child.time.created, parts: [], notice };
  shells.set(message.id, shell);
  return shell;
}

export function runningSubagentRuns(
  parentId: string, messages: readonly MessageShell[], toolPartOf: (part: PartShell) => ToolPart, ended: boolean,
): MessageShell[] {
  const directory = sessionRecord(parentId)?.directory;
  const busy = [...useGlobalSessionStatusStore.getState().activeSessionIds].flatMap((id) => {
    const child = sessionRecord(id);
    return child?.parentID === parentId && (!directory || child.directory === directory) ? [child] : [];
  });
  if (busy.length === 0) return [];
  const { known, unjoinedCallSince } = accountedChildren(messages, toolPartOf, ended);
  const uncalled = busy.filter((child) => !known.has(child.id) && child.time.created < unjoinedCallSince);
  if (uncalled.length === 0) return [];
  const agents = workflowAgents(parentId);
  if (!agents) return [];
  return uncalled.filter((child) => !agents.has(child.id)).sort((a, b) => a.time.created - b.time.created).map((child) => runShell(parentId, child));
}

export function withRunningRuns(messages: readonly MessageShell[], runs: readonly MessageShell[]): readonly MessageShell[] {
  if (runs.length === 0) return messages;
  const result = [...messages];
  for (const run of runs) {
    const at = result.findIndex((message) => {
      const { created } = timelineMessage(message).time;
      return created !== UNKNOWN_TIME && created > run.created;
    });
    result.splice(at < 0 ? result.length : at, 0, run);
  }
  return result;
}
