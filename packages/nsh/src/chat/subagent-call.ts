import { computed, effect, signal, untracked } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import type { ToolPart } from "@/lib/opencode/model";
import { isSubagentTool, subagentDescription } from "@/lib/opencode/tools";

import { t } from "../lib/i18n";
import { childSessionsOf, subscribeSessionRecords } from "../state/session-records";
import { toast } from "../ui/toast";
import { linkedChildSession, runningChildSession } from "./child-session";
import { toolPart, type Row } from "./rows";

export function createSubagentCall(call: {
  row: () => Extract<Row, { kind: "tool" }>;
  sessionID?: () => string;
  directory: () => string;
  siblingCalls?: () => readonly ToolPart[];
  working?: () => boolean;
}) {
  const { row } = call;
  const part = computed(() => {
    const { partId, tool, status, runningSince, subagent } = row();
    return toolPart({ id: partId, messageId: "", tool, status: subagent ? "completed" : status, started: runningSince ?? null, ended: null }, NativeTranscript.toolState);
  });
  const recordsRead = signal(0);
  const session = computed(() => {
    if (!isSubagentTool(row().tool)) return null;
    const { partId, status } = row();
    const linked = linkedChildSession(part(), () => status === "completed" ? NativeTranscript.copyableToolOutput(partId) ?? undefined : undefined);
    if (linked || part().state.status !== "running") return linked ?? null;
    recordsRead();
    return runningChildSession(part(), call.siblingCalls?.() ?? [], childSessionsOf(call.sessionID?.() ?? "")) ?? null;
  });
  const lacksLink = computed(() => isSubagentTool(row().tool) && row().status === "running" && !linkedChildSession(part()));
  effect(() => lacksLink() ? subscribeSessionRecords(() => recordsRead.set(untracked(recordsRead) + 1)) : undefined);
  const running = () => {
    const { subagent, status } = row();
    return subagent ? subagent.label === "background" : status === "running" && call.working?.() === true;
  };
  const stopping = signal<string | null>(null);
  const target = () => `${row().partId}:${session()}`;
  const stop = () => {
    const childSessionID = session();
    const stopped = target();
    if (!childSessionID || stopping() === stopped) return;
    stopping.set(stopped);
    opencodeClient.stopSubagent({
      sessionID: call.sessionID?.() ?? "", directory: call.directory(), childSessionID,
      description: subagentDescription(part().state.input),
    }).catch(() => {
      if (stopping() === stopped) stopping.set(null);
      toast.error(t("chat.toolPart.subagent.stopFailed"));
    });
  };
  const canStop = () => running() && session() !== null && stopping() !== target();
  return { session, canStop, stop };
}
