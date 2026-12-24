import { cleanup, computed, effect, signal, untracked, View } from "nsh";
import type { Accessor } from "nsh";
import { Transcript } from "openchamber-native";
import { z } from "zod";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useOptionalThemeSystem } from "@/contexts/useThemeSystem";
import type { ReplyCommand } from "@/components/chat/markdown/useReplyCommand";
import { opencodeClient } from "@/lib/opencode/client";
import {
  awaitsContinuation,
  isRunnableLanguage,
  type ReplyCommandNote,
  type ReplyCommandRun,
} from "@/lib/opencode/reply-command";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { continueFromReplyCommand } from "@/sync/reply-commands";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { inboxPrompts } from "./pending-prompts";
import { useHook } from "../state/hooks/use-hook";
import { ReplyCommandCode } from "../ui/reply-command";
import { toast } from "../ui/toast";
import { replyCommandExtras, startReplyCommand } from "./reply-command-runs";
import { replyCommandShell, startReplyTerminal } from "./reply-terminal";

const MAX_OUTPUT_CHARS = 256 * 1024;
const POLL_INTERVAL_MS = 1000;
const MAX_POLL_INTERVAL_MS = 4000;

const keepTail = (text: string): string => {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  const cut = text.slice(text.length - MAX_OUTPUT_CHARS);
  const lineStart = cut.indexOf("\n");
  return lineStart === -1 ? cut : cut.slice(lineStart + 1);
};

const noteViewSchema = z.object({
  replyMessageId: z.string(),
  command: z.string(),
  shellMessageId: z.string(),
  continuationId: z.string(),
});

const completionViewSchema = z.object({
  state: z.string(),
  exit: z.number().nullable().optional(),
  timeout: z.boolean().nullable().optional(),
  signal: z.string().nullable().optional(),
});

const viewSchema = z.object({
  note: noteViewSchema,
  shellId: z.string(),
  status: z.string(),
  exit: z.number().nullable().optional(),
  output: z.string().nullable().optional(),
  completion: completionViewSchema.nullable().optional(),
  continued: z.boolean().optional(),
});

type ReplyCommandView = z.infer<typeof viewSchema>;

const noteOf = (view: ReplyCommandView): ReplyCommandNote => ({
  replyMessageID: view.note.replyMessageId,
  command: view.note.command,
  shellMessageID: view.note.shellMessageId,
  continuationID: view.note.continuationId,
});

function runOf(view: ReplyCommandView, sessionId: string): ReplyCommandRun {
  const note = noteOf(view);
  const output = keepTail(view.output ?? "");
  const shell: ReplyCommandRun["shell"] = {
    id: view.note.shellMessageId,
    sessionID: sessionId,
    role: "shell",
    shellID: view.shellId || view.note.shellMessageId,
    command: note.command,
    status: view.status === "running" || view.status === "exited" || view.status === "timeout" || view.status === "killed"
      ? view.status
      : view.completion ? "exited" : "running",
    exit: view.exit ?? undefined,
    time: { created: 0, completed: view.status === "running" ? undefined : 0 },
    output: { output, cursor: output.length, size: output.length, truncated: false },
  };
  const completionState: "completed" | "cancelled" | "error" = view.completion
    && (view.completion.state === "cancelled" || view.completion.state === "error")
    ? view.completion.state
    : "completed";
  const completion: ReplyCommandRun["completion"] = view.completion ? {
    shellID: view.shellId || view.note.shellMessageId,
    state: completionState,
    exit: view.completion.exit ?? undefined,
    timeout: view.completion.timeout ?? undefined,
    signal: view.completion.signal ?? undefined,
    output,
    endedAt: 0,
  } : undefined;
  return { note, shell, completion, continued: view.continued === true };
}

async function stopReplyCommand(run: ReplyCommandRun, sessionId: string, directory: string): Promise<void> {
  await opencodeClient.stopBackgroundShells({
    sessionID: sessionId,
    sessionDirectory: directory,
    shells: [{
      shellID: run.shell.shellID,
      shellDirectory: directory,
      command: run.note.command,
    }],
  });
}

export type ChatReplyCommandProps = {
  reply: { sessionId: string; messageId: string };
  directory: string;
  language: string;
  source: string;
  blockKey: string;
  slot: "actions" | "output";
  revision: Accessor<number>;
  peek?: boolean;
};

export function ChatReplyCommand(props: ChatReplyCommandProps) {
  const runnable = () => props.peek !== true && isRunnableLanguage(props.language) && props.source.trim().length > 0;
  const run = computed<ReplyCommandRun | null>(() => {
    if (!runnable()) return null;
    props.revision();
    const inbox = inboxPrompts();
    const waiting = inbox.sessionId === props.reply.sessionId
      ? inbox.items.flatMap(({ id, notice }) => (notice == null ? [] : [{ id, notice }]))
      : [];
    const extras = [...replyCommandExtras(props.reply.sessionId), ...waiting];
    const view = viewSchema.safeParse(Transcript.replyCommandRun(props.reply.sessionId, props.reply.messageId, props.source, JSON.stringify(extras)));
    return view.success ? runOf(view.data, props.reply.sessionId) : null;
  });
  const startingFrom = signal<string | null | undefined>(undefined);
  const starting = computed(() => startingFrom() !== undefined && startingFrom() === (run()?.shell.id ?? null));
  const theme = useHook(() => useOptionalThemeSystem()?.currentTheme);
  const terminalAvailable = () => props.peek !== true && getRegisteredRuntimeAPIs()?.runtime.isVSCode !== true;

  const command = computed<ReplyCommand>(() => {
    const current = run();
    return {
      run: current,
      starting: starting(),
      running: current?.shell.status === "running",
      start: () => {
        if (starting()) return;
        startingFrom.set(current?.shell.id ?? null);
        startReplyCommand({
          sessionId: props.reply.sessionId,
          directory: props.directory,
          replyMessageID: props.reply.messageId,
          command: props.source,
        }).catch((error) => {
          startingFrom.set(undefined);
          toast.error(t("markdownRenderer.code.run.startFailed"), {
            description: error instanceof Error ? error.message : undefined,
          });
        });
      },
      stop: () => {
        if (!current) return;
        stopReplyCommand(current, props.reply.sessionId, props.directory)
          .catch(() => toast.error(t("chat.toolPart.background.stopFailed")));
      },
    };
  });

  effect(() => {
    if (props.slot !== "actions") return;
    const current = run();
    if (!current || !awaitsContinuation(current)) return;
    const runtimeKey = getRuntimeKey();
    untracked(() => continueFromReplyCommand(current.note, {
      runtimeKey,
      sessionId: props.reply.sessionId,
      directory: props.directory,
    }));
  });

  const liveOutput = signal("");
  const runningShellID = computed(() => {
    const current = run();
    return current?.shell.status === "running" ? current.shell.shellID : null;
  });
  let stopPolling: (() => void) | undefined;
  if (props.slot === "output") {
    cleanup(() => stopPolling?.());
    effect(() => {
      stopPolling?.();
      stopPolling = undefined;
      const shellID = runningShellID();
      const directory = props.directory;
      if (!shellID || !directory) return;
      let cancelled = false;
      let cursor: number | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let delay = POLL_INTERVAL_MS;
      liveOutput.set("");
      const read = async () => {
        try {
          const page = await opencodeClient.readShellOutput(shellID, directory, cursor);
          if (cancelled) return;
          const first = cursor === undefined;
          cursor = page.cursor;
          let text = page.output;
          if (first && page.skipped) {
            const lineStart = text.indexOf("\n");
            text = lineStart === -1 ? "" : text.slice(lineStart + 1);
          }
          if (first) liveOutput.set(keepTail(text));
          else if (text) liveOutput.update((previous) => keepTail(previous + text));
          delay = first || text ? POLL_INTERVAL_MS : Math.min(delay * 2, MAX_POLL_INTERVAL_MS);
        } catch {
          delay = Math.min(delay * 2, MAX_POLL_INTERVAL_MS);
        }
        if (!cancelled) timer = setTimeout(() => { void read(); }, delay);
      };
      stopPolling = () => {
        cancelled = true;
        if (timer !== undefined) clearTimeout(timer);
      };
      void read();
    });
  }

  if (!runnable()) return null;

  const startTerminal = async (request: { directory: string; language: string; command: string; isCurrent: () => boolean }): Promise<string | null> => {
    const terminal = getRegisteredRuntimeAPIs()?.terminal;
    if (!terminal) throw new Error();
    const ui = useUIStore.getState();
    const currentTheme = theme();
    const shell = replyCommandShell(request.language, ui.terminalShell);
    return startReplyTerminal({
      terminal,
      directory: request.directory,
      command: request.command,
      shell,
      loginShells: ui.terminalLoginShells,
      createOptions: {
        cols: 80,
        rows: 24,
        themeMode: currentTheme?.metadata.variant === "light" ? "light" : "dark",
        terminalBackground: currentTheme?.colors.surface.background ?? "#000000",
        terminalForeground: currentTheme?.colors.syntax.base.foreground ?? "#ffffff",
      },
      isCurrent: request.isCurrent,
    });
  };

  const renderOutput = (raw: string): string => Transcript.renderTerminalOutput(raw);
  const slot = props.slot;

  return (
    <ReplyCommandCode
      reply={props.reply}
      directory={props.directory}
      language={props.language}
      source={props.source}
      command={command()}
      terminalAvailable={slot === "actions" && terminalAvailable()}
      startTerminal={slot === "actions" ? startTerminal : undefined}
      liveOutput={liveOutput()}
      renderOutput={renderOutput}
      testID={`reply-command-${props.blockKey.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
      children={(rendered) => slot === "actions"
        ? <View class="flex-row shrink-0 items-center gap-0.5 me-0.5">{rendered.button}</View>
        : rendered.output}
    />
  );
}
