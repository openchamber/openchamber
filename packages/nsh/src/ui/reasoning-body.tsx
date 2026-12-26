import { effect, signal, untracked, View, windowSize } from "nsh";
import type { JSX, ScrollRef } from "nsh";
import type { MarkdownVariant } from "@/components/chat/MarkdownRendererImpl";
import type { ReasoningScroll } from "@/hooks/useReasoningBody";

import { BlockBody } from "./block-line";
import { MarkdownRenderer } from "./markdown-renderer";
import { Disclosure } from "./motion/disclosure";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toolScrollableMaxHeight } from "./tool-scrollable-section";

export const REASONING_BODY_MS = 200;

export type ReasoningBodyProps = {
  contentId: string;
  blockId: string;
  text: string;
  expanded: boolean;
  streaming: boolean;
  onToggle: () => void;
  variant?: MarkdownVariant;
  maxHeightClassName?: string;
  actions?: JSX.Element;
  savedScroll?: ReasoningScroll;
  testID?: string;
};

export function ReasoningBody(props: ReasoningBodyProps) {
  const localScroll: ReasoningScroll = { followEnd: true, top: 0 };
  const scroll = () => props.savedScroll ?? localScroll;
  const contentHeight = signal(0);
  let scroller: ScrollRef | undefined;
  let viewport = 0;

  const followEnd = () => {
    const state = scroll();
    if (!props.streaming || !state.followEnd || !scroller) return;
    const end = Math.max(0, untracked(contentHeight) - viewport);
    scroller.scrollTo({ y: end, animated: false });
    state.top = end;
  };

  effect(() => {
    if (!props.streaming) return;
    if (!props.savedScroll) localScroll.followEnd = true;
    const saved = props.savedScroll;
    if (saved && !saved.followEnd) {
      scroller?.scrollTo({ y: saved.top, animated: false });
      return;
    }
    contentHeight();
    untracked(followEnd);
  });

  return (
    <View
      testID={props.testID}
      nativeID={props.contentId}
      accessibilityElementsHidden={!props.expanded}
    >
      <Disclosure id={props.contentId} open={props.expanded} easeMs={REASONING_BODY_MS} fade>
        <BlockBody onToggle={props.onToggle}>
          <ScrollableOverlay
            ref={(node) => {
              scroller = node;
            }}
            fillContainer={false}
            class={`p-0 max-h-[${toolScrollableMaxHeight(props.maxHeightClassName ?? "max-h-80", windowSize().height)}px]`}
            useScrollShadow
            scrollShadowSize={36}
            onScroll={(event) => {
              const state = scroll();
              viewport = event.size.height;
              const distanceToEnd = event.contentSize.height - event.size.height - event.offset.y;
              if (distanceToEnd <= 2) state.followEnd = true;
              else if (event.offset.y < state.top - 1) state.followEnd = false;
              state.top = event.offset.y;
            }}
          >
            <View onLayout={(event) => contentHeight.set(event.bounds.size.height)}>
              <View testID={props.testID ? `${props.testID}-text` : undefined}>
                <MarkdownRenderer content={props.text} messageId={props.blockId} isAnimated={false} isStreaming={props.streaming} variant={props.variant ?? "reasoning"} />
              </View>
              {props.actions ? (
                <View testID={props.testID ? `${props.testID}-actions` : undefined} class="mt-2 mb-1 flex-row items-center justify-start gap-1.5">
                  <View class="flex-row items-center gap-1.5">{props.actions}</View>
                </View>
              ) : null}
            </View>
          </ScrollableOverlay>
        </BlockBody>
      </Disclosure>
    </View>
  );
}

export type StreamingReasoningBodyProps = Pick<ReasoningBodyProps, "contentId" | "blockId" | "text" | "expanded" | "streaming" | "onToggle" | "savedScroll" | "testID"> & {
  throttleText?: (text: string, streaming: boolean) => string;
};

export function StreamingReasoningBody(props: StreamingReasoningBodyProps) {
  const text = () => (props.throttleText ? props.throttleText(props.text, props.streaming) : props.text);
  return (
    <ReasoningBody
      contentId={props.contentId}
      blockId={props.blockId}
      text={text()}
      expanded={props.expanded}
      streaming={props.streaming}
      onToggle={props.onToggle}
      savedScroll={props.savedScroll}
      testID={props.testID}
    />
  );
}
