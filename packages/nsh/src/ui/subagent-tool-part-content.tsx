import { cleanup, signal } from "nsh";
import type { JSX } from "nsh";

import { toBackgroundSubagentPart, toStoppedSubagentPart, type BackgroundSubagentPhase } from "@/components/chat/message/parts/backgroundSubagentPart";
import type { ToolRowHeader } from "@/components/chat/message/parts/toolRow/types";
import { subagentDescription } from "@/lib/opencode/tools";

import { t } from "../lib/i18n";
import { toast } from "./toast";
import { ToolPartContent, type ToolPartContentProps } from "./tool-part-content";

export type StopSubagentRequest = {
  sessionID: string;
  directory?: string;
  childSessionID: string;
  description: string | undefined;
};

export type SubagentToolPartContentProps = Omit<ToolPartContentProps, "header" | "subagentSessionId"> & {
  Content?: (props: ToolPartContentProps) => JSX.Element;
  childSessionID?: string;
  backgroundPhase?: BackgroundSubagentPhase;
  stoppedByUser?: boolean;
  stopSubagent?: (request: StopSubagentRequest) => Promise<void>;
};

export function SubagentToolPartContent(props: SubagentToolPartContentProps) {
  const stopping = signal<string>();
  let active = true;
  cleanup(() => { active = false; });
  const call = () => `${props.part.sessionID}\u0000${props.part.id}\u0000${props.childSessionID ?? ""}`;
  const stop = async () => {
    const childSessionID = props.childSessionID;
    const key = call();
    if (!childSessionID || !props.stopSubagent || stopping() === key) return;
    stopping.set(key);
    try {
      await props.stopSubagent({
        sessionID: props.part.sessionID,
        directory: props.currentDirectory,
        childSessionID,
        description: subagentDescription(props.part.state.input),
      });
    } catch {
      if (!active || call() !== key) return;
      stopping.set(undefined);
      toast.error(t("chat.toolPart.subagent.stopFailed"));
    }
  };
  const part = () => {
    if (props.backgroundPhase) return toBackgroundSubagentPart(props.part, props.backgroundPhase);
    return props.stoppedByUser ? toStoppedSubagentPart(props.part, t("chat.toolPart.background.stoppedNotice")) : props.part;
  };
  const header = (): ToolRowHeader => {
    const phase = props.backgroundPhase;
    const running = phase ? phase.kind === "running" : props.part.state.status === "running";
    const stopped = phase ? phase.kind === "finished" && phase.run.state === "cancelled" : props.stoppedByUser;
    return {
      label: stopped ? "stopped" : phase?.kind === "running" ? "background" : undefined,
      durationUnknown: phase?.kind === "unknown",
      stop: running && props.childSessionID && props.stopSubagent && stopping() !== call()
        ? { onStop: stop, ariaLabel: t("chat.toolPart.subagent.stop") }
        : undefined,
    };
  };
  const Content = props.Content ?? ToolPartContent;
  return <Content {...props} part={part()} header={header()} subagentSessionId={props.childSessionID} />;
}
