import { readBackgroundShellID, readRunningShellID } from "@/lib/opencode/background-shell";
import type { ToolPart } from "@/lib/opencode/model";
import { isExecuteTool, isShellTool, soleNamedCall } from "@/lib/opencode/tools";

export type ShellCall = {
  state: "running" | "background" | "interrupted";
  id?: string;
  started: number | null;
  label?: "stopped" | "background";
};

function runsShell({ tool, state }: ToolPart): boolean {
  if (isShellTool(tool)) return true;
  if (!isExecuteTool(tool) || !("metadata" in state)) return false;
  const named = soleNamedCall(state.metadata);
  return named !== undefined && isShellTool(named.tool);
}

export function shellCall(part: ToolPart, started: number | null): ShellCall | undefined {
  if (!runsShell(part)) return undefined;
  if (part.state.status === "error") return part.state.metadata?.interrupted === true ? { state: "interrupted", started } : undefined;
  const running = readRunningShellID(part);
  if (running) return { state: "running", id: running, started };
  const background = readBackgroundShellID(part);
  return background ? { state: "background", id: background, started } : undefined;
}
