import { cleanup, signal, View } from "nsh";
import type { JSX, ScrollEvent, ScrollRef, ViewRef } from "nsh";
import { Scrollbar } from "nsh/base";

import { alwaysShowScrollbars } from "./overlay-scrollbar/overlay-scrollbar";
import { ScrollShadow } from "./scroll-shadow";
import type { FadeSurfaceClass, ScrollShadowVisibility } from "./scroll-shadow";

const memory = new Map<string, number>();
export const forgetScroll = (memoryKey: string): void => { memory.delete(memoryKey); };

export type ScrollableOverlayProps = {
  class?: string;
  outerClass?: string;
  contentClass?: string;
  disableHorizontal?: boolean;
  reserveScrollbar?: boolean;
  fillContainer?: boolean;
  preventOverscroll?: boolean;
  useScrollShadow?: boolean;
  scrollShadowSize?: number;
  scrollShadowSurfaceClass?: FadeSurfaceClass;
  hideTopScrollShadow?: boolean;
  hideBottomScrollShadow?: boolean;
  hideDelayMs?: number;
  minThumbSize?: number;
  verticalTrackStart?: number;
  contentOffset?: number;
  memoryKey?: string | null;
  memoryReady?: boolean;
  onScroll?: (event: ScrollEvent) => void;
  onHoveredChange?: (hovered: boolean) => void;
  onScrollShadowChange?: (state: ScrollShadowVisibility) => void;
  ref?: (ref: ScrollRef) => void;
  testID?: string;
  frameTestID?: string;
  children?: JSX.Element;
};

export function ScrollableOverlay(props: ScrollableOverlayProps) {
  const scroller = signal<ViewRef | undefined>(undefined);
  const hovered = signal(false);
  const setHovered = (next: boolean) => {
    hovered.set(next);
    props.onHoveredChange?.(next);
  };
  let leaveTimer: number | undefined;
  const clearLeave = () => {
    if (leaveTimer !== undefined) clearTimeout(leaveTimer);
    leaveTimer = undefined;
  };
  cleanup(clearLeave);
  const remembered = () => (props.memoryKey && props.memoryReady !== false ? memory.get(props.memoryKey) : undefined);
  return (
    <View
      testID={props.frameTestID}
      class={`relative min-h-0 w-full flex-col overflow-hidden ${props.reserveScrollbar === false ? "pr-0" : "pr-[6px]"} ${props.outerClass ?? ""}`}
      onMouseEnter={() => {
        clearLeave();
        setHovered(true);
      }}
      onMouseLeave={() => {
        clearLeave();
        leaveTimer = setTimeout(() => setHovered(false), props.hideDelayMs ?? 1000);
      }}
    >
      <ScrollShadow
        testID={props.testID}
        ref={(ref) => {
          scroller.set(ref);
          props.ref?.(ref);
        }}
        isEnabled={props.useScrollShadow === true}
        size={props.scrollShadowSize}
        surfaceClass={props.useScrollShadow ? props.scrollShadowSurfaceClass : undefined}
        hideTopShadow={props.hideTopScrollShadow}
        hideBottomShadow={props.hideBottomScrollShadow}
        onVisibilityChange={props.onScrollShadowChange}
        preventOverscroll={props.preventOverscroll}
        contentOffset={remembered() ?? props.contentOffset}
        onScroll={(event) => {
          if (props.memoryKey && props.memoryReady !== false) memory.set(props.memoryKey, event.offset.y);
          props.onScroll?.(event);
        }}
        class={`${props.fillContainer === false ? "w-full" : "min-h-0 w-full flex-auto"} ${props.class ?? ""}`}
        frameClass={props.fillContainer === false ? "w-full" : "min-h-0 w-full flex-auto"}
        contentClass={props.contentClass}
      >
        {props.children}
      </ScrollShadow>
      <Scrollbar
        scroll={scroller()}
        mode={hovered() || alwaysShowScrollbars() ? "always" : "scrolling"}
        motion={{ idle: props.hideDelayMs ?? 1000, enter: 200, exit: 200 }}
        minThumbLength={props.minThumbSize ?? 32}
        class="absolute end-0 w-2.5 px-[3px] hover:px-[2px]"
        style={{ top: props.verticalTrackStart ?? 8, bottom: 8 }}
        thumbClass="w-full rounded-full bg-oc-scrollbar-thumb opacity-80 transition-colors hover:bg-oc-scrollbar-thumb-hover hover:opacity-100 active:bg-oc-scrollbar-thumb-hover active:opacity-100"
      />
    </View>
  );
}
