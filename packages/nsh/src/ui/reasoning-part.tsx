import { cleanup, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { MarkdownVariant } from "@/components/chat/MarkdownRendererImpl";
import type { StreamPhase } from "@/components/chat/message/types";
import { isInvisibleText } from "@/lib/invisibleText";
import type { Part } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { BusyDots } from "./busy-dots";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ReasoningBody } from "./reasoning-body";
import { rowTooltip } from "./row-tooltip";

const TEXT_CLASS = "text-[12.5px] leading-5 sm:leading-6 tracking-normal";
const REASONING_TITLE_CLASS = `font-normal ${TEXT_CLASS}`;
const REASONING_DESCRIPTION_CLASS = TEXT_CLASS;

export type ReasoningPresentation = {
  icon: IconName;
  iconClassName?: string;
  title: JSX.Element;
  truncateTitle?: boolean;
  expandLabel: string;
  collapseLabel: string;
  markdownVariant: MarkdownVariant;
  maxHeightClassName: string;
};

export type ReasoningTimelineBlockProps = {
  text: string;
  blockId: string;
  time?: { start?: number; end?: number };
  isStreaming?: boolean;
  actions?: JSX.Element;
  defaultExpanded?: boolean;
  expandWhileStreaming?: boolean;
  revealRequest?: number;
  reasoningMessageId?: string;
  presentation?: ReasoningPresentation;
  summaryOf?: (text: string) => string;
  bodyExitMs?: number;
  onRowExpand?: (blockId: string) => void;
  testID?: string;
};

type ExpansionState = { expanded: boolean; source: "auto" | "user" };

export function ReasoningTimelineBlock(props: ReasoningTimelineBlockProps) {
  const hasEnded = () => props.time?.end !== undefined && props.time.end !== null;
  const canAutoExpand = () => (props.expandWhileStreaming ?? true) && props.isStreaming === true && !hasEnded();
  const expansion = signal<ExpansionState>(
    props.defaultExpanded === true ? { expanded: true, source: "user" } : { expanded: canAutoExpand(), source: "auto" },
  );
  const isExpanded = () => {
    const current = expansion();
    return current.source === "auto" ? canAutoExpand() && current.expanded : current.expanded;
  };
  const renderBody = signal(props.defaultExpanded === true || canAutoExpand());
  let handledReveal = 0;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    if (exitTimer) clearTimeout(exitTimer);
  });
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  effect(() => {
    const request = props.revealRequest ?? 0;
    if (request === 0 || request === handledReveal) return;
    handledReveal = request;
    expansion.set({ expanded: true, source: "user" });
    renderBody.set(true);
  });

  effect(() => {
    const auto = canAutoExpand();
    const previous = expansion();
    if (previous.source === "user" || previous.expanded === auto) return;
    expansion.set({ expanded: auto, source: "auto" });
  });

  effect(() => {
    if (exitTimer) {
      clearTimeout(exitTimer);
      exitTimer = undefined;
    }
    if (isExpanded() || props.isStreaming) {
      renderBody.set(true);
      return;
    }
    if (!renderBody()) return;
    exitTimer = setTimeout(() => renderBody.set(false), props.bodyExitMs ?? 0);
  });

  const toggle = () => {
    if (!isExpanded()) props.onRowExpand?.(props.blockId);
    renderBody.set(true);
    expansion.set({ expanded: !isExpanded(), source: "user" });
  };

  const summary = () => (props.isStreaming ? "" : props.summaryOf?.(props.text) ?? "");
  const toggleLabel = () =>
    isExpanded()
      ? props.presentation?.collapseLabel ?? t("chat.reasoningTrace.collapseAria")
      : props.presentation?.expandLabel ?? t("chat.reasoningTrace.expandAria");
  const title = () => props.presentation?.title ?? t("chat.reasoningTrace.thinking");

  const visible = memo(() => props.isStreaming === true || !isInvisibleText(props.text));
  return () => {
    if (!visible()) return null;
    return (
      <View testID={props.testID} class="flex-col">
        <View
          testID={part("toggle")}
          role="button"
          accessibilityLabel={toggleLabel()}
          accessibilityState={{ expanded: isExpanded() }}
          class="group flex-row items-center gap-1.5 rounded-xl py-1.5 pe-2 ps-px sm:py-1"
          onPress={toggle}
        >
          <View class={cx("flex-row items-center gap-1.5", props.presentation ? "min-w-0 max-w-full" : "shrink-0")}>
            <View class="relative h-3.5 w-3.5 shrink-0">
              <View class={cx("absolute inset-0 text-tools-icon transition-opacity", isExpanded() ? "opacity-0" : "group-hover:opacity-0")}>
                <Icon name={props.presentation?.icon ?? "brain-ai-3"} class={cx("h-3.5 w-3.5", props.presentation?.iconClassName)} />
              </View>
              <View
                class={cx(
                  "absolute inset-0 items-center justify-center text-tools-icon transition-opacity",
                  isExpanded() ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                )}
              >
                <Icon name={isExpanded() ? "arrow-down-s" : "arrow-right-s"} class="h-3.5 w-3.5" />
              </View>
            </View>
            {props.isStreaming ? (
              <View class={cx("flex-row items-center gap-1 text-tools-description", REASONING_TITLE_CLASS)}>
                <Text>{title()}</Text>
                <BusyDots />
              </View>
            ) : (
              <Text
                testID={part("title")}
                class={cx(REASONING_TITLE_CLASS, "text-tools-description", props.presentation?.truncateTitle && !isExpanded() && "min-w-0 truncate whitespace-nowrap")}
                tooltip={props.presentation?.truncateTitle ? rowTooltip(title()) : undefined}
              >
                {title()}
              </Text>
            )}
          </View>
          <View class={cx("min-w-0 flex-1 flex-row items-center gap-1 text-tools-description", REASONING_DESCRIPTION_CLASS)}>
            {!props.isStreaming && !isExpanded() && summary() ? (
              <Text testID={part("summary")} class={cx("min-w-0 shrink truncate whitespace-nowrap rtl:shrink-0", REASONING_DESCRIPTION_CLASS)} tooltip={rowTooltip(summary())}>
                {summary()}
              </Text>
            ) : (
              <View class="min-w-0 flex-1" />
            )}
          </View>
        </View>
        {renderBody() ? (
          <ReasoningBody
            contentId={`reasoning-content-${props.blockId}`}
            blockId={props.blockId}
            text={props.text}
            expanded={isExpanded()}
            streaming={props.isStreaming === true}
            onToggle={toggle}
            variant={props.presentation?.markdownVariant}
            maxHeightClassName={props.presentation?.maxHeightClassName}
            actions={props.actions}
          />
        ) : null}
      </View>
    );
  };
}

export type ReasoningPartProps = {
  part: Part;
  messageId: string;
  streamPhase?: StreamPhase;
  text?: string;
  revealRequest?: number;
  summaryOf?: (text: string) => string;
  bodyExitMs?: number;
  onRowExpand?: (blockId: string) => void;
  testID?: string;
};

export default function ReasoningPart(props: ReasoningPartProps) {
  const expandWhileStreaming = select(useUIStore, (state) => state.expandReasoningWhileStreaming);
  const time = () => ("time" in props.part ? props.part.time : undefined);
  const ended = () => {
    const current = time();
    return current !== undefined && "end" in current && current.end !== undefined && current.end !== null;
  };
  const isStreaming = () => (props.streamPhase === "streaming" || props.streamPhase === "cooldown") && !ended();
  const text = () => props.text ?? ("text" in props.part && props.part.text ? String(props.part.text) : "");

  const visible = memo(() => isStreaming() || !isInvisibleText(text()));
  const blockTime = () => {
    const current = time();
    return current && "start" in current ? { start: current.start, end: "end" in current ? current.end : undefined } : undefined;
  };
  return () => {
    if (!visible()) return null;
    return (
      <ReasoningTimelineBlock
        testID={props.testID}
        text={text()}
        blockId={props.part.id || `${props.messageId}-reasoning`}
        time={blockTime()}
        isStreaming={isStreaming()}
        expandWhileStreaming={expandWhileStreaming()}
        revealRequest={props.revealRequest}
        reasoningMessageId={props.messageId}
        summaryOf={props.summaryOf}
        bodyExitMs={props.bodyExitMs}
        onRowExpand={props.onRowExpand}
      />
    );
  };
}
