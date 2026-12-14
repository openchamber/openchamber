import type { SyntheticMessage, ToolPart } from "@/lib/opencode/model";

export const UNIT = "background-shell-tool-part-content";
export const SESSION = "ses_shell_fixture";
export const SHELL = "sh_fixture";
export const DIRECTORY = "/workspace/shell-fixture";
export const SHELL_DIRECTORY = `${DIRECTORY}/child`;
export const COMMAND = "printf 'build ready'";
export const NOTICE = `Command moved to the background (shell ID: ${SHELL}).`;
export const LIVE = "Building the fixture\nTests are starting";
export const FINISHED = "Build ready";
export const FAILED = "Build failed: fixture exit code 2";
export const START = 1_000;

export const running = { id: SHELL, sessionID: SESSION, directory: SHELL_DIRECTORY, file: "/fixture/output.txt", command: COMMAND, startedAt: START, background: true };
export function shellPart(start = START): ToolPart {
  return {
    id: "prt_shell_fixture", sessionID: SESSION, callID: "call_shell_fixture", messageID: "msg_shell_fixture", type: "tool", tool: "shell",
    state: { status: "completed", input: { command: COMMAND, background: true }, output: `${NOTICE}\n\nYou will be notified automatically when the command finishes.`, metadata: { status: "running", shellID: SHELL }, time: { start, end: start + 100 } },
  };
}

function result(output: string, exit: number, shellID = SHELL): SyntheticMessage {
  return { id: "msg_result", role: "synthetic", sessionID: SESSION, time: { created: START + 3_700 }, text: output, metadata: { source: "shell", shellID, state: "completed", exit } };
}
const cancel: SyntheticMessage = {
  id: "msg_cancel", role: "synthetic", sessionID: SESSION, time: { created: START + 3_200 }, text: "User requested a stop.",
  metadata: { openchamberShellCancellation: { shellIDs: [SHELL] } },
};
export const stoppedMessages = [cancel, result(FAILED, 2)];

export type ShellState = {
  id: string;
  running?: boolean;
  expanded?: boolean;
  messages?: readonly SyntheticMessage[];
  liveOutput?: string;
  foregroundStop?: boolean;
  stopFails?: boolean;
  stopPending?: boolean;
  width?: number;
  locale?: "ar" | "uk";
};

export const shellStates: readonly ShellState[] = [
  { id: UNIT },
  { id: `${UNIT}-unknown-expanded`, expanded: true, messages: [result(FINISHED, 0, "sh_other")] },
  { id: `${UNIT}-running`, running: true },
  { id: `${UNIT}-running-expanded`, running: true, expanded: true, liveOutput: LIVE },
  { id: `${UNIT}-running-empty`, running: true, expanded: true },
  { id: `${UNIT}-foreground-stop`, running: true, foregroundStop: true },
  { id: `${UNIT}-stop-fails`, running: true, stopFails: true },
  { id: `${UNIT}-stop-pending`, running: true, stopPending: true },
  { id: `${UNIT}-finished`, running: true, expanded: true, messages: [result(FINISHED, 0)] },
  { id: `${UNIT}-failed`, expanded: true, messages: [result(FAILED, 2)] },
  { id: `${UNIT}-stopped`, expanded: true, messages: stoppedMessages },
  { id: `${UNIT}-stopped-awaiting-completion`, expanded: true, messages: [cancel] },
  { id: `${UNIT}-narrow`, running: true, width: 240 },
  { id: `${UNIT}-rtl`, running: true, locale: "ar" },
  { id: `${UNIT}-uk`, expanded: true, messages: stoppedMessages, locale: "uk" },
];

export function shellState(id: string | null | undefined): ShellState {
  return shellStates.find((state) => state.id === id) ?? shellStates[0];
}
