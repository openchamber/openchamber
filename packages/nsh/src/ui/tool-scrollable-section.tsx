import { effect, untracked, View, windowSize } from "nsh";
import type { JSX, ScrollEvent, ScrollRef, WheelEvent } from "nsh";

import type { ScrollShadowVisibility } from "./scroll-shadow";
import { ScrollableOverlay } from "./scrollable-overlay";

export type ToolScrollableSectionProps = {
  children?: JSX.Element;
  maxHeightClass?: string;
  class?: string;
  outerClass?: string;
  disableHorizontal?: boolean;
  followKey?: string;
  shadowSize?: number;
  testID?: string;
  ref?: (ref: ScrollRef) => void;
  onScrollShadowChange?: (state: ScrollShadowVisibility) => void;
  onScroll?: (event: ScrollEvent) => void;
};

const RESUME_DISTANCE = 2;

export function toolScrollableMaxHeight(maxHeightClass: string, viewportHeight: number): number {
  const viewport = /^max-h-\[(\d+(?:\.\d+)?)vh\]$/.exec(maxHeightClass);
  if (viewport) return (viewportHeight * Number(viewport[1])) / 100;
  const points = /^max-h-\[(\d+(?:\.\d+)?)px\]$/.exec(maxHeightClass);
  if (points) return Number(points[1]);
  const spacing = /^max-h-(\d+(?:\.\d+)?)$/.exec(maxHeightClass);
  if (spacing) return Number(spacing[1]) * 4;
  throw new Error(`ToolScrollableSection: unsupported maxHeightClass "${maxHeightClass}"`);
}

export function ToolScrollableSection(props: ToolScrollableSectionProps) {
  let scroll: ScrollRef | undefined;
  let following = true;
  let lastOffset = 0;

  effect(() => {
    const key = props.followKey;
    untracked(() => {
      if (key === undefined) {
        following = true;
        return;
      }
      if (scroll && following) scroll.scrollToEnd({ animated: false });
    });
  });

  const wheel = (event: WheelEvent) => {
    if (props.followKey !== undefined && event.delta.y < 0) following = false;
  };

  const follow = (event: ScrollEvent) => {
    if (props.followKey === undefined) return;
    const offset = event.offset.y;
    const distanceToEnd = event.contentSize.height - offset - event.size.height;
    if (distanceToEnd <= RESUME_DISTANCE) following = true;
    else if (offset < lastOffset - 1) following = false;
    lastOffset = offset;
  };
  const scrolled = (event: ScrollEvent) => {
    follow(event);
    props.onScroll?.(event);
  };

  const maxHeight = () => toolScrollableMaxHeight(props.maxHeightClass ?? "max-h-[60vh]", windowSize().height);

  return (
    <View class={`w-full min-w-0 flex-none ${props.outerClass ?? ""}`} onWheel={wheel}>
      <ScrollableOverlay
        testID={props.testID}
        ref={(ref) => {
          scroll = ref;
          props.ref?.(ref);
        }}
        fillContainer={false}
        useScrollShadow
        scrollShadowSize={props.shadowSize ?? 24}
        disableHorizontal={props.disableHorizontal}
        onScroll={scrolled}
        onScrollShadowChange={props.onScrollShadowChange}
        class={`min-w-0 max-h-[${maxHeight()}px] ${props.class ?? ""}`}
      >
        <View class="w-full min-w-0">{props.children}</View>
      </ScrollableOverlay>
    </View>
  );
}
