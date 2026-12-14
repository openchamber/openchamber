import { computed } from "nsh";
import type { JSX } from "nsh";

import { toInterruptedShellPart } from "@/components/chat/message/parts/backgroundShellPart";
import type { RunningShell, ShellToStop } from "@/lib/opencode/background-shell";
import type { ToolPart } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { toast } from "./toast";
import { ToolPartContent } from "./tool-part-content";
import type { ToolPartContentProps } from "./tool-part-content";

type ForegroundStop = {
  sessionID: string;
  sessionDirectory?: string | null;
  shell: ShellToStop;
};

export type ShellToolPartContentProps = Omit<ToolPartContentProps, "header" | "subagentSessionId"> & {
  Content?: (props: ToolPartContentProps) => JSX.Element;
  sessionDirectory?: string | null;
  running?: RunningShell & { directory: string };
  stopping?: boolean;
  liveOutput?: string;
  stopForegroundShell?: (input: ForegroundStop) => Promise<void>;
};

export function ShellToolPartContent(props: ShellToolPartContentProps) {
  const interrupted = () => props.part.state.status === "error" && props.part.state.metadata?.interrupted === true;
  const part = computed((): ToolPart => {
    const { state } = props.part;
    if (interrupted()) return toInterruptedShellPart(props.part, t("chat.toolPart.background.stoppedNotice"));
    if (!props.liveOutput || state.status !== "running") return props.part;
    return { ...props.part, state: { ...state, metadata: { ...state.metadata, output: props.liveOutput } } };
  });
  const stop = () => {
    const { running, stopForegroundShell, sessionDirectory } = props;
    if (!running || !stopForegroundShell || props.stopping) return;
    void stopForegroundShell({
      sessionID: props.part.sessionID,
      sessionDirectory,
      shell: { shellID: running.id, shellDirectory: running.directory, command: running.command },
    }).catch(() => toast.error(t("chat.toolPart.background.stopFailed")));
  };
  const header = (): ToolPartContentProps["header"] => interrupted()
    ? { label: "stopped" }
    : props.running && !props.stopping && props.stopForegroundShell
      ? { stop: { onStop: stop, ariaLabel: t("chat.toolPart.background.stop") } }
      : undefined;
  const Content = props.Content ?? ToolPartContent;
  return <Content {...props} part={part()} header={header()} />;
}
