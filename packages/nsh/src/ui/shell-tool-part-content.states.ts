import type { RunningShell } from "@/lib/opencode/background-shell";
import type { ToolPart } from "@/lib/opencode/model";

const threeHoursTenMinutesAgo = Date.now() - 190 * 60_000;

export const shellFixtureDirectory = "/workspace";
export const shellFixtureOutput = "Checked 2 of 15 documents";
export const shellFixtureFinal = "Checked 15 of 15 documents";
const notice = "Command interrupted by the user.";

type Phase = "running" | "plain-running" | "stopping" | "move-fails" | "stop-fails" | "completed" | "error" | "interrupted" | "interrupted-no-output";

function state(name: string, phase: Phase, expanded: boolean, direction: "ltr" | "rtl" = "ltr", width = 440) {
  return { id: `shell-tool-part-content-${name}`, phase, expanded, direction, width };
}

export const shellToolPartContentStates = [
  state("collapsed", "running", false),
  state("live", "running", true),
  state("plain-running", "plain-running", true),
  state("stopping", "stopping", false),
  state("move-fails", "move-fails", false),
  state("stop-fails", "stop-fails", false),
  state("completed", "completed", true),
  state("error", "error", true),
  state("interrupted", "interrupted", true),
  state("interrupted-no-output", "interrupted-no-output", true),
  state("narrow", "running", false, "ltr", 280),
  state("rtl", "running", false, "rtl"),
];

export type ShellToolFixtureState = (typeof shellToolPartContentStates)[number];

export function shellFixturePart({ id, phase, direction }: ShellToolFixtureState): ToolPart {
  const input = { command: direction === "rtl" ? "printf 'مراجعة ملاحظات الإصدار'" : "check release-notes --include documentation --include examples" };
  const time = { start: 1, end: 2 };
  const base = { id, sessionID: `session-${id}`, messageID: `message-${id}`, type: "tool", tool: "shell", callID: `call-${id}` } as const;
  if (phase === "completed") return { ...base, state: { status: "completed", input, time, output: shellFixtureFinal } };
  if (phase === "error") return { ...base, state: { status: "error", input, time, error: "Documentation check failed" } };
  if (phase === "interrupted" || phase === "interrupted-no-output") {
    const output = phase === "interrupted" ? `${shellFixtureOutput}\n\n${notice}` : notice;
    return { ...base, state: { status: "error", input, time, error: notice, output, metadata: { interrupted: true, notice } } };
  }
  return { ...base, state: { status: "running", input, time: { start: threeHoursTenMinutesAgo }, metadata: { shellID: `sh_${id}` } } };
}

export function shellFixtureTracked(state: ShellToolFixtureState): (RunningShell & { directory: string; background: boolean }) | undefined {
  const part = shellFixturePart(state);
  if (part.state.status !== "running" || state.phase === "plain-running") return undefined;
  return {
    id: `sh_${state.id}`, sessionID: part.sessionID, directory: "/repo", background: state.phase === "running",
    command: String(part.state.input.command), file: `/output/${state.id}`, startedAt: 1,
  };
}
