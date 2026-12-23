import { toBackgroundSubagentPart, type BackgroundSubagentPhase } from "@/components/chat/message/parts/backgroundSubagentPart";
import type { ToolPart } from "@/lib/opencode/model";
import { readBackgroundSubagentChildID, type SubagentRun } from "@/lib/opencode/subagent-run";
import { subagentSessionId } from "@/lib/opencode/tools";

export type SubagentReport = SubagentRun & { incomplete?: boolean };

export type SubagentsAround = {
  runs?: ReadonlyMap<string, SubagentReport>;
  active?: ReadonlySet<string>;
  cancelled?: (childSessionId: string) => boolean;
};

export type SubagentOutcome = {
  childId: string;
  status: string;
  ended: number | null;
  label?: "stopped" | "background";
  text?: string;
  stoppedByUser?: boolean;
  textUnknown?: boolean;
};

export function subagentOutcome(part: ToolPart, around: SubagentsAround): SubagentOutcome | undefined {
  const childId = readBackgroundSubagentChildID(part);
  if (childId) {
    const run = around.runs?.get(childId);
    const phase: BackgroundSubagentPhase = run ? { kind: "finished", run } : { kind: around.active?.has(childId) ? "running" : "unknown" };
    const { state } = toBackgroundSubagentPart(part, phase);
    return {
      childId,
      status: state.status,
      ended: run && !run.incomplete && (state.status === "completed" || state.status === "error") ? state.time.end : null,
      label: run?.state === "cancelled" ? "stopped" : phase.kind === "running" ? "background" : undefined,
      text: state.status === "completed" ? state.output : state.status === "error" ? state.error : undefined,
      textUnknown: run?.incomplete && !run.output.trim() ? true : undefined,
    };
  }
  if (part.state.status !== "error") return undefined;
  const stopped = subagentSessionId(part.state.metadata);
  if (!stopped || !around.cancelled?.(stopped)) return undefined;
  return { childId: stopped, status: "completed", ended: part.state.time.end, label: "stopped", stoppedByUser: true };
}
