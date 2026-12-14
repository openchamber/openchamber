import { cleanup, computed, effect, signal, untracked } from "nsh";
import type { JSX } from "nsh";

import { toBackgroundShellPart } from "@/components/chat/message/parts/backgroundShellPart";
import type { BackgroundShellPhase } from "@/components/chat/message/parts/backgroundShellPart";
import { findShellCancellation, findShellCompletion } from "@/lib/opencode/background-shell";
import type { RunningShell, ShellToStop } from "@/lib/opencode/background-shell";
import type { Message } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { toast } from "./toast";
import { ToolPartContent } from "./tool-part-content";
import type { ToolPartContentProps } from "./tool-part-content";

type StopRequest = { sessionID: string; sessionDirectory?: string; shells: [ShellToStop] };

export type BackgroundShellToolPartContentProps = Omit<ToolPartContentProps, "header"> & {
  shellID: string;
  Content?: (props: ToolPartContentProps) => JSX.Element;
  directory?: string;
  running?: RunningShell & { directory: string };
  messages?: readonly Message[];
  liveOutput?: string;
  stoppedFromForeground?: boolean;
  observeShellOutput?: (shellID: string, directory: string) => void | (() => void);
  stopBackgroundShells?: (request: StopRequest) => Promise<void>;
};

export function BackgroundShellToolPartContent(props: BackgroundShellToolPartContentProps) {
  const scope = computed(() => JSON.stringify([props.shellID, props.part.sessionID, props.directory]));
  const stopping = signal<string | null>(null);
  let mounted = true;
  cleanup(() => { mounted = false; });
  const completion = computed(() => findShellCompletion(props.messages ?? [], props.shellID));
  const cancellation = computed(() => findShellCancellation(props.messages ?? [], props.shellID));
  const running = () => props.running?.id === props.shellID && !completion() ? props.running : undefined;
  const outputDirectory = computed(() => props.isExpanded ? running()?.directory : undefined);
  effect(() => {
    const directory = outputDirectory();
    const shellID = props.shellID;
    const observe = props.observeShellOutput;
    if (directory) return untracked(() => observe?.(shellID, directory));
  });
  const phase = computed((): BackgroundShellPhase => {
    if (running()) return { kind: "running", output: props.liveOutput ?? "" };
    const finished = completion();
    const stopped = cancellation();
    if (stopped) return { kind: "stopped", endedAt: finished?.endedAt ?? stopped.stoppedAt, notice: t("chat.toolPart.background.stoppedNotice") };
    return finished ? { kind: "finished", completion: finished } : { kind: "unknown" };
  });
  const part = computed(() => toBackgroundShellPart(props.part, phase()));
  const stop = async () => {
    const shell = running();
    const request = props.stopBackgroundShells;
    const currentScope = scope();
    if (!shell || !request || props.stoppedFromForeground || stopping() === currentScope) return;
    stopping.set(currentScope);
    try {
      await request({
        sessionID: props.part.sessionID,
        sessionDirectory: props.directory,
        shells: [{ shellID: props.shellID, shellDirectory: shell.directory, command: shell.command }],
      });
    } catch {
      if (!mounted || scope() !== currentScope) return;
      stopping.set(null);
      toast.error(t("chat.toolPart.background.stopFailed"));
    }
  };
  const Content = props.Content ?? ToolPartContent;
  return (
    <Content
      {...props}
      part={part()}
      header={{
        label: phase().kind === "stopped" ? "stopped" : "background",
        durationUnknown: phase().kind === "unknown",
        stop: running() && props.stopBackgroundShells && stopping() !== scope() && !props.stoppedFromForeground
          ? { onStop: stop, ariaLabel: t("chat.toolPart.background.stop") }
          : undefined,
      }}
    />
  );
}
