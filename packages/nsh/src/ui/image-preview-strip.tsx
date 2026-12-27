import { effect, Image, reduceMotion, Scroll, signal, untracked, View } from "nsh";
import type { ScrollRef, ViewRef } from "nsh";

import { STRIP_PADDING, thumbnailSide } from "@/components/chat/message/imagePreviewLayout";
import type { GalleryItem } from "@/components/chat/message/imagePreviewSource";

import { direction, t } from "../lib/i18n";
import { Checkerboard } from "./checkerboard";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { createPictureBytes, drawsFromBytes } from "./picture-bytes";
import { TooltipContent } from "./tooltip";

const GAP = 6;
const LOAD_MARGIN = 160;
const CHECKER_SQUARE = 8;

type Size = { width: number; height: number };

export type StripFocus = { move: (to: "next" | "previous" | "first" | "last") => void };

function Thumbnail(props: {
  item: GalleryItem;
  label: string;
  side: number;
  current: boolean;
  focusable: boolean;
  near: boolean;
  onPress: () => void;
  onFocus: () => void;
  onBlur: () => void;
  attach: (node: ViewRef | null) => void;
  testID?: string;
}) {
  const wanted = signal(false);
  const shown = signal<Size | null>(null);
  const broken = signal(false);
  const bytes = createPictureBytes(() => wanted() ? [props.item] : []);
  const source = () => drawsFromBytes(props.item) ? bytes.src(props.item.url) : props.item.url;
  const failed = () => broken() || bytes.failed(props.item.url);
  effect(() => {
    if (props.near) wanted.set(true);
  });
  const box = (): Size => {
    const size = shown();
    if (!size) return { width: props.side, height: props.side };
    const scale = Math.min(1, props.side / size.width, props.side / size.height);
    return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
  };
  return (
    <View
      ref={(node) => props.attach(node)}
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ current: props.current }}
      focusable={props.focusable}
      onPress={() => props.onPress()}
      tooltip={<TooltipContent sideOffset={8}>{props.label}</TooltipContent>}
      onFocus={() => props.onFocus()}
      onBlur={() => props.onBlur()}
      class="relative shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring"
      style={{ width: props.side, height: props.side }}
    >
      {wanted() && !failed() && source() ? (
        <View class={shown() ? "relative" : "relative opacity-0"} style={box()}>
          {shown() ? <Checkerboard width={box().width} height={box().height} square={CHECKER_SQUARE} /> : null}
          <Image
            src={source() ?? ""}
            class="h-full w-full"
            style={{ objectFit: "fill" }}
            accessibilityElementsHidden
            onLoad={({ size }) => {
              if (size.width > 0 && size.height > 0) shown.set({ width: size.width, height: size.height });
              else broken.set(true);
            }}
            onError={() => broken.set(true)}
          />
        </View>
      ) : null}
      {failed() ? <Icon name="image" class="absolute size-5 text-muted-foreground" /> : null}
      {props.current ? <View class="pointer-events-none absolute inset-0 rounded-md border-2 border-primary" /> : null}
    </View>
  );
}
export function ImagePreviewStrip(props: {
  items: readonly GalleryItem[];
  index: number;
  room: number;
  variant?: "card" | "phone";
  labelOf: (index: number) => string;
  onSelect: (index: number) => void;
  onFocusChange: (focused: boolean) => void;
  controls: (strip: StripFocus) => void;
  testID?: string;
}) {
  const variant = untracked(() => props.variant ?? "card");
  const side = thumbnailSide(variant);
  const step = side + GAP;
  const nodes = new Map<number, ViewRef>();
  const focusIndex = signal(untracked(() => props.index));
  const offset = signal(0);
  let scroller: ScrollRef | undefined;
  let placed = false;

  const contentWidth = () => props.items.length * step - GAP + STRIP_PADDING * 2;
  const width = () => (variant === "phone" ? props.room : Math.min(contentWidth(), props.room));
  const startOf = (index: number) => STRIP_PADDING + (direction() === "rtl" ? props.items.length - 1 - index : index) * step;
  const near = (index: number) => {
    const start = startOf(index);
    return start + side >= offset() - LOAD_MARGIN && start <= offset() + width() + LOAD_MARGIN;
  };

  const bringIntoView = (index: number) => {
    const room = untracked(width);
    const from = placed || untracked(direction) === "ltr" ? untracked(offset) : Math.max(0, untracked(contentWidth) - room);
    const start = startOf(index);
    const target = start < from ? start : start + side > from + room ? start + side - room : from;
    if (target === untracked(offset)) return;
    const animated = placed && !untracked(reduceMotion);
    setTimeout(() => scroller?.scrollTo({ x: target, animated }), 0);
  };

  effect(() => {
    const index = props.index;
    const laidOut = width() > 0;
    focusIndex.set(index);
    if (!laidOut) return;
    bringIntoView(index);
    placed = true;
  });

  props.controls({
    move: (to) => {
      const last = props.items.length - 1;
      const from = untracked(focusIndex);
      const target = to === "first" ? 0 : to === "last" ? last : Math.max(0, Math.min(last, from + (to === "next" ? 1 : -1)));
      focusIndex.set(target);
      bringIntoView(target);
      nodes.get(target)?.focus();
    },
  });

  return (
    <View
      testID={props.testID}
      role="toolbar"
      accessibilityLabel={t("chat.imageViewer.strip.label")}
      class={variant === "phone" ? "max-w-full" : `pointer-events-auto max-w-full overflow-hidden rounded-xl bg-oc-glass-popover backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`}
      style={{ width: width() }}
    >
      <Scroll horizontal scrollbar={false} class="w-full" ref={(node) => { scroller = node ?? undefined; }} onScroll={(event) => offset.set(event.offset.x)}>
        <View class="flex-row items-center" style={{ gap: GAP, padding: STRIP_PADDING, width: Math.max(contentWidth(), variant === "phone" ? width() : 0) }}>
          <Each of={props.items.map((item, index) => ({ item, index }))} key={(entry) => entry.index}>
            {(entry) => (
              <Thumbnail
                testID={props.testID ? `${props.testID}-${entry().index}` : undefined}
                item={entry().item}
                label={props.labelOf(entry().index)}
                side={side}
                current={entry().index === props.index}
                focusable={entry().index === focusIndex()}
                near={near(entry().index)}
                onPress={() => props.onSelect(entry().index)}
                onFocus={() => {
                  focusIndex.set(entry().index);
                  props.onFocusChange(true);
                }}
                onBlur={() => props.onFocusChange(false)}
                attach={(node) => {
                  const { index } = untracked(entry);
                  if (node) nodes.set(index, node);
                  else nodes.delete(index);
                }}
              />
            )}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}
