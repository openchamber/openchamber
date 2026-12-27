import { computed, effect, Scroll, signal, View } from "nsh";
import type { JSX, ScrollEvent, ScrollRef } from "nsh";

export type ScrollShadowOrientation = "vertical" | "horizontal";
export type ScrollShadowVisibility = "both" | "none" | "top" | "bottom" | "left" | "right";

const SUBPIXEL_TOLERANCE = 1;

export type ScrollEdges = { before: boolean; after: boolean };

export type ScrollGeometry = { at: number; content: number; viewport: number };

export function scrollEdges({ at, content, viewport }: ScrollGeometry, offset: number): ScrollEdges {
  return {
    before: at > offset + SUBPIXEL_TOLERANCE,
    after: content - (at + viewport) > offset + SUBPIXEL_TOLERANCE,
  };
}

export function visibilityOf(edges: ScrollEdges, orientation: ScrollShadowOrientation): ScrollShadowVisibility {
  const [before, after] = orientation === "vertical" ? (["top", "bottom"] as const) : (["left", "right"] as const);
  if (edges.before && edges.after) return "both";
  if (edges.before) return before;
  if (edges.after) return after;
  return "none";
}

export function fadeMask(edges: ScrollEdges, size: number, orientation: ScrollShadowOrientation, length: number): string | undefined {
  if ((!edges.before && !edges.after) || length <= 0) return undefined;
  const direction = orientation === "vertical" ? "to bottom" : "to right";
  const start = edges.before ? `transparent 0px, #000 ${size}px` : "#000 0px";
  const end = edges.after ? `#000 ${Math.max(0, length - size)}px, transparent ${length}px` : `#000 ${length}px`;
  return `linear-gradient(${direction}, ${start}, ${end})`;
}

export type FadeSurfaceClass = `from-${string}`;

export type ScrollShadowProps = {
  orientation?: ScrollShadowOrientation;
  offset?: number;
  size?: number;
  isEnabled?: boolean;
  hideTopShadow?: boolean;
  hideBottomShadow?: boolean;
  surfaceClass?: FadeSurfaceClass;
  contentOffset?: number;
  preventOverscroll?: boolean;
  onVisibilityChange?: (state: ScrollShadowVisibility) => void;
  onScroll?: (event: ScrollEvent) => void;
  ref?: (ref: ScrollRef) => void;
  class?: string;
  contentClass?: string;
  frameClass?: string;
  testID?: string;
  children?: JSX.Element;
};

export function ScrollShadow(props: ScrollShadowProps) {
  const orientation = () => props.orientation ?? "vertical";
  const size = () => props.size ?? 48;
  const at = signal(Math.abs(props.contentOffset ?? 0));
  const content = signal(0);
  const viewport = signal(0);
  const edges = computed<ScrollEdges>(
    () => {
      if (props.isEnabled === false) return { before: false, after: false };
      const raw = scrollEdges({ at: at(), content: content(), viewport: viewport() }, props.offset ?? 0);
      const vertical = orientation() === "vertical";
      return {
        before: raw.before && !(vertical && props.hideTopShadow === true),
        after: raw.after && !(vertical && props.hideBottomShadow === true),
      };
    },
    { equals: (a, b) => a !== undefined && a.before === b.before && a.after === b.after },
  );
  let visible: ScrollShadowVisibility = "none";
  effect(() => {
    const state = visibilityOf(edges(), orientation());
    if (state === visible) return;
    visible = state;
    props.onVisibilityChange?.(state);
  });

  const measure = (event: ScrollEvent) => {
    props.onScroll?.(event);
    const vertical = orientation() === "vertical";
    at.set(Math.abs(vertical ? event.offset.y : event.offset.x));
    content.set(vertical ? event.contentSize.height : event.contentSize.width);
    viewport.set(vertical ? event.size.height : event.size.width);
  };

  const scroll = () => (
    <Scroll
      testID={props.testID}
      ref={props.ref}
      horizontal={orientation() === "horizontal"}
      scrollbar={false}
      bounces={!props.preventOverscroll}
      contentOffset={
        props.contentOffset === undefined
          ? undefined
          : orientation() === "vertical"
            ? { y: props.contentOffset }
            : { x: props.contentOffset }
      }
      scrollEventThrottle={0}
      onScroll={measure}
      onLayout={({ bounds }) => viewport.set(orientation() === "vertical" ? bounds.size.height : bounds.size.width)}
      class={props.class}
      style={props.surfaceClass || orientation() !== "vertical" ? undefined : { maskImage: fadeMask(edges(), size(), orientation(), viewport()) }}
    >
      <View
        class={`${orientation() === "vertical" ? "w-full" : "h-full flex-row"} ${props.contentClass ?? ""}`}
        onLayout={({ bounds }) => content.set(orientation() === "vertical" ? bounds.size.height : bounds.size.width)}
      >
        {props.children}
      </View>
    </Scroll>
  );

  if (!props.surfaceClass) return scroll();
  const vertical = orientation() === "vertical";
  return (
    <View class={`relative ${props.frameClass ?? "flex-1 min-h-0"}`}>
      {scroll()}
      <View
        accessibilityElementsHidden
        class={`pointer-events-none absolute ${vertical ? "inset-x-0 top-0 bg-linear-to-b" : "inset-y-0 start-0 bg-linear-to-r rtl:bg-linear-to-l"} to-transparent ${props.surfaceClass}`}
        style={{ ...(vertical ? { height: size() } : { width: size() }), maxHeight: vertical ? "50%" : undefined, opacity: edges().before ? 1 : 0 }}
      />
      <View
        accessibilityElementsHidden
        class={`pointer-events-none absolute ${vertical ? "inset-x-0 bottom-0 bg-linear-to-t" : "inset-y-0 end-0 bg-linear-to-l rtl:bg-linear-to-r"} to-transparent ${props.surfaceClass}`}
        style={{ ...(vertical ? { height: size() } : { width: size() }), maxHeight: vertical ? "50%" : undefined, opacity: edges().after ? 1 : 0 }}
      />
    </View>
  );
}
