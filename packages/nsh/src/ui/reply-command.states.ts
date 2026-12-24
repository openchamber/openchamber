import type { Message } from "@/lib/opencode/model";
import type { ReplyCommandRun } from "@/lib/opencode/reply-command";

export type ReplyCommandRunState = {
  status: "running" | "exited" | "killed";
  exit?: number;
  output?: string;
};

export type ReplyCommandState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  source: string;
  run: ReplyCommandRunState | null;
  terminal: boolean;
};

export const REPLY_SESSION = "ses_reply_command";
export const REPLY_DIRECTORY = "/repo";
export const REPLY_LANGUAGE = "bash";

const LISTING = "total 24\ndrwxr-xr-x  5 user  staff  160 Dec 10 09:12 .\n-rw-r--r--  1 user  staff  812 Dec 10 09:12 package.json\n-rw-r--r--  1 user  staff  214 Dec 10 09:12 README.md";
const FAILURE = "error: pathspec 'feature/reply-command' did not match any file(s) known to git";
const LONG_LINE = "warning: the dependency resolution produced a lockfile that differs from the one committed in the repository, so the install step rewrote it and every later step reads the rewritten lockfile instead of the committed one";

export const replyCommandStates: readonly ReplyCommandState[] = [
  { id: "reply-command-idle", width: 360, direction: "ltr", source: "ls -la", run: null, terminal: true },
  { id: "reply-command-no-terminal", width: 360, direction: "ltr", source: "pwd", run: null, terminal: false },
  { id: "reply-command-running", width: 360, direction: "ltr", source: "sleep 30", run: { status: "running" }, terminal: true },
  { id: "reply-command-finished", width: 360, direction: "ltr", source: "ls -la .", run: { status: "exited", exit: 0, output: LISTING }, terminal: true },
  { id: "reply-command-failed", width: 360, direction: "ltr", source: "git checkout feature/reply-command", run: { status: "exited", exit: 1, output: FAILURE }, terminal: true },
  { id: "reply-command-stopped", width: 360, direction: "ltr", source: "tail -f server.log", run: { status: "killed" }, terminal: true },
  { id: "reply-command-finished-empty", width: 360, direction: "ltr", source: "true", run: { status: "exited", exit: 0, output: "" }, terminal: true },
  { id: "reply-command-long", width: 360, direction: "ltr", source: "bun install", run: { status: "exited", exit: 0, output: LONG_LINE }, terminal: true },
  { id: "reply-command-narrow", width: 152, direction: "ltr", source: "git status", run: { status: "exited", exit: 128, output: FAILURE }, terminal: true },
  { id: "reply-command-rtl", width: 360, direction: "rtl", source: "ls", run: { status: "exited", exit: 0, output: LISTING }, terminal: true },
];

export const replyMessageID = (id: string) => `msg_${id}`;

const shellMessageID = (id: string) => `msg_${id}_shell`;

export function replyCommandMessages(state: ReplyCommandState): Message[] {
  const { run } = state;
  if (!run) return [];
  const note = {
    replyMessageID: replyMessageID(state.id),
    command: state.source,
    shellMessageID: shellMessageID(state.id),
    continuationID: `${state.id}_continuation`,
  };
  const shell: Extract<Message, { role: "shell" }> = {
    id: note.shellMessageID,
    sessionID: REPLY_SESSION,
    role: "shell",
    time: run.status === "running" ? { created: 2 } : { created: 2, completed: 3 },
    shellID: `shell_${state.id}`,
    command: state.source,
    status: run.status,
  };
  if (run.exit !== undefined) shell.exit = run.exit;
  if (run.output !== undefined) shell.output = { output: run.output, cursor: run.output.length, size: run.output.length, truncated: false };
  return [
    {
      id: `msg_${state.id}_note`,
      sessionID: REPLY_SESSION,
      role: "synthetic",
      time: { created: 1 },
      text: `The user is running this command from your reply:\n${state.source}`,
      metadata: { openchamberReplyCommand: note },
    },
    shell,
  ];
}

export function replyCommandRun(state: ReplyCommandState): ReplyCommandRun | null {
  const [noteMessage, shell] = replyCommandMessages(state);
  if (!noteMessage || !shell || shell.role !== "shell") return null;
  return {
    note: {
      replyMessageID: replyMessageID(state.id),
      command: state.source,
      shellMessageID: shell.id,
      continuationID: `${state.id}_continuation`,
    },
    shell,
    continued: false,
  };
}
