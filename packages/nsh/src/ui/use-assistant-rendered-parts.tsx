import { effect, signal, untracked, View } from "nsh";
import type { Accessor, JSX, ViewRef } from "nsh";
import { isToolRowShown } from "@/components/chat/lib/turns/activityRows";
import type { MessageSlice } from "@/components/chat/lib/turns/timelineRows";
import type { TurnGroupingContext } from "@/components/chat/lib/turns/types";
import { isExpandableTool } from "@/components/chat/message/parts/toolRenderUtils";
import type { StreamPhase, ToolPopupContent } from "@/components/chat/message/types";
import { isInvisibleText } from "@/lib/invisibleText";
import type { Message, Part, ToolPart as ToolPartType } from "@/lib/opencode/model";
import type { SessionNotice } from "@/lib/opencode/session-notices";
import { isShownInPlace } from "@/lib/opencode/tools";
import { useUIStore } from "@/stores/useUIStore";

import { FadeInOnReveal } from "./fade-in-on-reveal";
import { MessageSelectionMark } from "./message-selection-mark";
import AssistantTextPart from "./parts-assistant-text-part";
import { StaticToolRow } from "./progressive-group";
import type { StaticToolDetails } from "./progressive-group";
import ReasoningPart from "./reasoning-part";
import { SessionNoticeBlock, SessionReportBlock } from "./session-notice-block";
import type { SessionNoticeBlockProps, SessionReportBlockProps } from "./session-notice-block";
import { ShownToolCard } from "./shown-tool-card";
import ToolPart from "./tool-part";

type NoticeData = { notice: SessionNotice } & Partial<Pick<SessionNoticeBlockProps, "line" | "openChatLink" | "openExternal">>;
type ReportData = { report: Message } & Partial<Pick<SessionReportBlockProps, "wake" | "openSession">>;
type TextAnchor = { partId: string; selectionKey: string | null };

export type AssistantRenderedPartsProps = {
  messageId: string;
  sessionId: string | undefined;
  visibleParts: readonly Part[];
  messageTextContentRef?: (ref: ViewRef | null, anchor: TextAnchor) => void;
  messageActionButtons: JSX.Element;
  answerSelectionKey: string | null;
  answerSelected?: boolean | null;
  onToggleAnswer?: (sessionId: string, key: string) => void;
  effectiveStreamPhase: StreamPhase;
  turnGroupingContext: TurnGroupingContext | undefined;
  showReasoningTraces: boolean;
  expandedTools: ReadonlySet<string>;
  onToggleTool: (toolId: string) => void;
  onShowPopup: (content: ToolPopupContent) => void;
  isMobile: boolean;
  alwaysShowMessageActions: boolean;
  shouldShowStandaloneMessageActions: boolean;
  lastRenderableTextPartIndex: number;
  slice?: MessageSlice | null;
  sessionNoticeOf?: (part: ToolPartType) => NoticeData | undefined;
  sessionReportOf?: (part: ToolPartType) => ReportData | undefined;
  staticToolDetails?: StaticToolDetails;
  currentDirectory?: string;
  testID?: string;
};

type IndexedPart = { part: Part; index: number };

function visibleSlice(parts: readonly Part[], slice: MessageSlice | null | undefined): IndexedPart[] {
  const result: IndexedPart[] = [];
  let started = !slice?.from;
  for (const [index, part] of parts.entries()) {
    if (!started) {
      started = part.id === slice?.from?.partId;
      if (!started) continue;
    }
    if (slice?.to && (slice.to.offset === 0 ? part.id === slice.to.partId : parts[index - 1]?.id === slice.to.partId)) break;
    result.push({ part, index });
  }
  return result;
}

function ExportText(props: {
  anchor: TextAnchor;
  register?: AssistantRenderedPartsProps["messageTextContentRef"];
  testID?: string;
  class?: string;
  children?: JSX.Element;
}) {
  const node = signal<ViewRef | null>(null);
  effect(() => {
    const ref = node();
    const register = props.register;
    const anchor = props.anchor;
    if (!ref || !register) return;
    untracked(() => register(ref, anchor));
    return () => register(null, anchor);
  });
  return <View testID={props.testID} class={props.class} ref={(ref) => node.set(ref)}>{props.children}</View>;
}

export function useAssistantRenderedParts(props: AssistantRenderedPartsProps): JSX.Element {
  const rows = () => visibleSlice(props.visibleParts, props.slice);
  const firstText = () => props.visibleParts.find((part) => part.type === "text")?.id;
  const idOf = (id: string, suffix: string) => props.testID ? `${props.testID}-${id}-${suffix}` : undefined;
  const hasEnded = (part: Extract<Part, { type: "reasoning" }>) =>
    part.time?.end !== undefined || (props.effectiveStreamPhase !== "streaming" && props.effectiveStreamPhase !== "cooldown");
  const thinking = () => useUIStore((state) => state.collapsibleThinkingBlocks);

  const isShown = (part: Part) => {
    if (part.type === "text") return true;
    if (part.type === "tool") return Boolean(props.sessionNoticeOf?.(part) || props.sessionReportOf?.(part)) || isToolRowShown(part);
    return part.type === "reasoning" && props.showReasoningTraces && !((hasEnded(part) || !thinking()) && isInvisibleText(part.text));
  };
  const drawsText = (part: Part) => part.type === "text" || part.type === "reasoning" && !thinking() && isShown(part);
  const drawsPage = (part: Part) => part.type === "tool" && isShown(part) && isShownInPlace(part.tool, part.state);
  const overlap = (part: Part, index: number) => {
    const before = rows().filter((row) => row.index < index && isShown(row.part)).at(-1)?.part;
    if (!before) return undefined;
    if (drawsPage(part) && drawsPage(before)) return "-mt-2";
    return drawsText(part) && (drawsText(before) || drawsPage(before)) || drawsPage(part) && drawsText(before) ? "-mt-1" : undefined;
  };

  return (
    <Each of={rows()} key={({ part }: IndexedPart) => part.id}>
      {(entry: Accessor<IndexedPart>) => () => {
        const { part, index } = entry();
        if (part.type === "text") {
          const from = props.slice?.from;
          const to = props.slice?.to;
          const start = from?.partId === part.id ? from.offset : 0;
          const end = to?.partId === part.id && to.offset > 0 ? to.offset : undefined;
          return (
            <>
              <ExportText anchor={{ partId: part.id, selectionKey: props.answerSelectionKey }} register={props.messageTextContentRef}
                testID={idOf(part.id, "text")} class={overlap(part, index)}>
                <MessageSelectionMark testID={idOf(part.id, "select")} sessionId={props.sessionId} unitKey={props.answerSelectionKey} kind="answer"
                  selected={props.answerSelected} onToggle={props.onToggleAnswer}
                  showCheckbox={Boolean(props.turnGroupingContext?.opensAnswerText) && part.id === firstText() && start === 0} />
                <AssistantTextPart part={part} sessionId={props.sessionId} messageId={props.messageId} streamPhase={props.effectiveStreamPhase}
                  onShowPopup={props.onShowPopup} range={start > 0 || end !== undefined ? { start, end } : undefined} />
              </ExportText>
              {props.shouldShowStandaloneMessageActions && index === props.lastRenderableTextPartIndex && end === undefined ? (
                <View testID={idOf(part.id, "actions")} class="mb-1 mt-1 flex-row items-center justify-start gap-1.5">
                  <View class="flex-row items-center gap-1.5">{props.messageActionButtons}</View>
                </View>
              ) : null}
            </>
          );
        }
        if (part.type === "reasoning") {
          const phase = props.effectiveStreamPhase;
          if (!isShown(part)) return null;
          return thinking() ? (
            <ReasoningPart testID={idOf(part.id, "reasoning")} part={part} messageId={props.messageId} streamPhase={phase} />
          ) : (
            <View class={overlap(part, index)}>
              <AssistantTextPart testID={idOf(part.id, "reasoning")} part={part} sessionId={props.sessionId}
                messageId={props.messageId} streamPhase={phase} onShowPopup={props.onShowPopup} />
            </View>
          );
        }
        if (part.type !== "tool") return null;
        const notice = props.sessionNoticeOf?.(part);
        if (notice) return (
          <FadeInOnReveal>
            <SessionNoticeBlock {...notice} blockId={part.id} testID={idOf(part.id, "notice")} />
          </FadeInOnReveal>
        );
        const report = props.sessionReportOf?.(part);
        if (report) return (
          <FadeInOnReveal>
            <SessionReportBlock {...report} blockId={part.id} testID={idOf(part.id, "report")} />
          </FadeInOnReveal>
        );
        if (!isToolRowShown(part)) return null;
        if (isShownInPlace(part.tool, part.state)) return (
          <View class={overlap(part, index)}>
            <ShownToolCard part={part} onShowPopup={props.onShowPopup} testID={idOf(part.id, "shown")} />
          </View>
        );
        const toolName = part.tool.toLowerCase();
        if (isExpandableTool(toolName)) return (
          <FadeInOnReveal>
            <ToolPart testID={idOf(part.id, "tool")} part={part} isExpanded={props.expandedTools.has(part.id)}
              onToggle={props.onToggleTool} isMobile={props.isMobile} alwaysShowActions={props.alwaysShowMessageActions}
              onShowPopup={props.onShowPopup} animateTailText={false} />
          </FadeInOnReveal>
        );
        return (
          <FadeInOnReveal>
            <StaticToolRow testID={idOf(part.id, "static")} toolName={toolName} currentDirectory={props.currentDirectory}
              toolDetails={props.staticToolDetails} activities={[{ id: part.id, turnId: "", messageId: props.messageId, partIndex: 0, part, kind: "tool" }]}
              animateTailText={false} />
          </FadeInOnReveal>
        );
      }}
    </Each>
  );
}
