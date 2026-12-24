import type { CreateTerminalOptions, TerminalAPI, TerminalShell } from "@/lib/api/types";
import { useTerminalStore, createTerminalTabId } from "@/stores/useTerminalStore";

const TAGGED_SHELLS: ReadonlyMap<string, TerminalShell> = new Map([["bash", "bash"], ["sh", "sh"], ["zsh", "zsh"]]);

export const replyCommandShell = (language: string, configured: TerminalShell): TerminalShell => (
  TAGGED_SHELLS.get(language.toLowerCase()) ?? configured
);

export const normalizeReplyCommand = (command: string): string => {
  const normalized = command.trim().replace(/\r\n|\r/g, "\n");
  let next = "";
  for (let index = 0; index < normalized.length; index += 1) {
    const code = normalized.charCodeAt(index);
    const control = (code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127;
    if (!control) next += normalized[index];
  }
  return next;
};

type ReplyTerminalCreateOptions = Omit<
  Extract<CreateTerminalOptions, { mode: "command" }>,
  "cwd" | "sessionId" | "mode" | "command" | "purpose" | "shell" | "loginShell"
>;

export const startReplyTerminal = async (input: {
  terminal: TerminalAPI;
  directory: string;
  command: string;
  shell: TerminalShell;
  loginShells: readonly TerminalShell[];
  createOptions: ReplyTerminalCreateOptions;
  isCurrent: () => boolean;
}): Promise<string | null> => {
  const { terminal, directory, command, shell, loginShells, createOptions, isCurrent } = input;
  const session = await terminal.createSession({
    ...createOptions,
    cwd: directory,
    sessionId: createTerminalTabId(),
    mode: "command",
    command: normalizeReplyCommand(command),
    purpose: { type: "terminal" },
    shell,
    loginShell: loginShells.includes(shell),
  });
  if (session.mode !== "command") {
    await terminal.close(session.sessionId, directory).catch(() => undefined);
    const store = useTerminalStore.getState();
    const adopted = store.getDirectoryState(directory)?.tabs.find((tab) => tab.terminalSessionId === session.sessionId);
    if (adopted) store.closeTab(directory, adopted.id);
    throw new Error();
  }
  if (!isCurrent()) return null;
  const store = useTerminalStore.getState();
  const tabId = store.getDirectoryState(directory)?.tabs
    .find((tab) => tab.id === session.sessionId || tab.terminalSessionId === session.sessionId)?.id
    ?? store.createTab(directory, session.sessionId);
  store.setTabSessionId(directory, tabId, session.sessionId, { mode: "command" });
  store.setTabLifecycle(directory, tabId, session.status === "running" ? "running" : "exited");
  store.setActiveTab(directory, tabId);
  return tabId;
};
