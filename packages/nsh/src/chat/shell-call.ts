import { computed, signal } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";

import { toBackgroundShellPart, toInterruptedShellPart, type BackgroundShellPhase } from "@/components/chat/message/parts/backgroundShellPart";
import { stopForegroundShell } from "@/components/chat/message/parts/foregroundShellStop";
import { findShellCancellation, findShellCompletion, shellCompletionFailed } from "@/lib/opencode/background-shell";
import { opencodeClient } from "@/lib/opencode/client";
import type { Message, ToolPart } from "@/lib/opencode/model";
import { useBackgroundShellsStore } from "@/sync/background-shells";

import { t } from "../lib/i18n";
import { formatSettledToolDuration } from "../lib/timeFormat";
import { select } from "../state/bind";
import { toast } from "../ui/toast";
import { toolPart, type Row } from "./rows";
import { followShellOutput } from "./shell-output";
import { UNKNOWN_TIME } from "./turns";

type ToolCallRow = Extract<Row, { kind: "tool" }>;

const stoppingIds = signal<ReadonlySet<string>>(new Set());

const markStopping = (id: string, stopping: boolean) => {
  const ids = new Set(stoppingIds());
  if (stopping) ids.add(id);
  else ids.delete(id);
  stoppingIds.set(ids);
};

export function createShellCall(call: {
  row: () => ToolCallRow;
  sessionID?: () => string;
  directory: () => string;
  notices?: () => readonly Message[];
}) {
  const shell = () => call.row().shell;
  const tracked = select(useBackgroundShellsStore, ({ byId }) => byId.get(shell()?.id ?? ""));
  const reported = computed(() => {
    const current = shell();
    if (current?.state !== "background" || !current.id) return null;
    const notices = call.notices?.() ?? [];
    const completion = findShellCompletion(notices, current.id);
    return { completion: completion?.endedAt === UNKNOWN_TIME ? undefined : completion, cancellation: findShellCancellation(notices, current.id) };
  });
  const running = computed(() => reported()?.completion ? undefined : tracked());
  const phase = (output: string): BackgroundShellPhase => {
    if (running()) return { kind: "running", output };
    const { completion, cancellation } = reported() ?? {};
    if (cancellation) return { kind: "stopped", endedAt: completion?.endedAt ?? cancellation.stoppedAt, notice: t("chat.toolPart.background.stoppedNotice") };
    return completion ? { kind: "finished", completion } : { kind: "unknown" };
  };

  const row = computed((): ToolCallRow => {
    const current = call.row();
    const own = current.shell;
    if (!own || own.state === "running") return current;
    if (own.state === "interrupted") return { ...current, status: "completed", shell: { ...own, label: "stopped" } };
    const now = phase("");
    if (now.kind === "running") {
      return { ...current, status: "running", duration: null, runningSince: own.started ?? undefined, shell: { ...own, label: "background" } };
    }
    const ended = now.kind === "stopped" ? now.endedAt : now.kind === "finished" ? now.completion.endedAt : null;
    return {
      ...current,
      status: now.kind === "finished" && shellCompletionFailed(now.completion) ? "error" : "completed",
      duration: own.started !== null && ended !== null && ended !== UNKNOWN_TIME ? formatSettledToolDuration(own.started, Math.max(own.started, ended)) : null,
      shell: { ...own, label: now.kind === "stopped" ? "stopped" : "background" },
    };
  });

  const liveOutput = followShellOutput({
    id: computed(() => call.row().open && running() ? running()?.id ?? null : null),
    directory: computed(() => running()?.directory),
  });

  const part = (): ToolPart => {
    const current = call.row();
    const own = current.shell;
    const status = own?.state === "running" ? "running" : own?.state === "interrupted" ? "error" : "completed";
    const whole = toolPart({ id: current.partId, messageId: "", tool: current.tool, status, started: own?.started, ended: own?.started }, NativeTranscript.toolState);
    const { state } = whole;
    if (state.status === "running") {
      return liveOutput() ? { ...whole, state: { ...state, metadata: { ...state.metadata, output: liveOutput() } } } : whole;
    }
    const written = NativeTranscript.copyableToolOutput(current.partId) ?? "";
    if (state.status === "error") return toInterruptedShellPart({ ...whole, state: { ...state, error: written } }, t("chat.toolPart.background.stoppedNotice"));
    if (state.status === "completed") return toBackgroundShellPart({ ...whole, state: { ...state, output: written } }, phase(liveOutput()));
    return whole;
  };

  const canStop = () => {
    const current = running();
    return current !== undefined && !stoppingIds().has(current.id);
  };
  const stop = () => {
    const current = running();
    if (!current || !canStop()) return;
    const sessionID = call.sessionID?.() ?? "";
    const sessionDirectory = call.directory();
    const target = { shellID: current.id, shellDirectory: current.directory, command: current.command };
    markStopping(current.id, true);
    const stopped = shell()?.state === "running"
      ? stopForegroundShell({ sessionID, sessionDirectory, shell: target })
      : opencodeClient.stopBackgroundShells({ sessionID, sessionDirectory, shells: [target] });
    stopped.catch(() => {
      markStopping(current.id, false);
      toast.error(t("chat.toolPart.background.stopFailed"));
    });
  };
  return { row, part, canStop, stop };
}
