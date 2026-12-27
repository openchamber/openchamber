import { cleanup, colorScheme, computed, effect, PanResponder, platform, Scroll, signal, Text, token, View } from "nsh";
import type { JSX, Point, ScrollRef, ViewStyle, ViewRef, WheelEvent } from "nsh";
import { Tab, Tabs } from "nsh/base";

import { useDeviceInfo } from "@/lib/device";

import { phoneSurface } from "../host/phone-surface";
import { useHook } from "../state/hooks/use-hook";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import type { TabDragOut } from "./zone-drag";

export type SortableTabsStripItem = {
  id: string;
  label: string;
  icon?: JSX.Element;
  title?: string;
  labelledName?: string;
  closable?: boolean;
  closeLabel?: string;
  closeShortcut?: string;
  preview?: boolean;
  labelFolder?: string;
  accessory?: JSX.Element;
};


export type SortableTabsStripProps = {
  items: readonly SortableTabsStripItem[];
  activeId: string | null;
  label: string;
  closeLabel: (label: string) => string;
  onSelect: (id: string) => void;
  onClose?: (id: string) => void;
  onReorder?: (id: string, overId: string) => void;
  onDoubleClickTab?: (id: string) => void;
  onTabContextMenu?: (id: string, point: Point) => void;
  onTabDragOut?: (id: string, isOutside: (point: Point) => boolean) => TabDragOut | null;
  layoutMode?: "scrollable" | "fit";
  scrollWithWheel?: boolean;
  variant?: "default" | "active-pill" | "animated";
  pillSize?: "toolbar" | "form";
  activePillInsetClass?: string;
  activePillButtonClass?: string;
  inactiveTabsIconOnly?: boolean;
  iconOnly?: boolean;
  animateActivePill?: boolean;
  intrinsicWidth?: boolean;
  smallText?: boolean;
  tabHeight?: number;
  /** The phone drawer's pill strip: the track fills its 36px header row
      instead of growing from the tabs, and below the web strip's 23rem
      container width a tab insets by 8px and an icon-only tab keeps a 36px
      body, as `pill-tabs__track`/`pill-tabs__button` do in React. */
  compactPill?: boolean;
  direction?: "ltr" | "rtl";
  class?: string;
  testID?: string;
};

type TabBox = { x: number; width: number };
type Drag = { id: string; offset: number };
const DRAG_OUT_SLACK = 16;
const touch = platform.idiom === "phone" || platform.idiom === "pad";

const withAlpha = (color: string, alpha: number): string => {
  const hex = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(color.trim());
  if (!hex) return color;
  const value = Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, "0");
  return `#${hex[1]}${value}`;
};

// React's `.dark .oc-raised` lights the pill's top edge (0.5px at 8% of the
// foreground) and lays a 1% sheen over its top half. The native indicator takes
// no children, and drawing a second view would drop that light out of the
// indicator's own travel; a background gradient rides the same view instead, so
// the geometry, the native motion and every other variant stay untouched.
function pillLighting(): ViewStyle | undefined {
  if (colorScheme() !== "dark") return undefined;
  const foreground = String(token("foreground"));
  const edge = withAlpha(foreground, 0.08);
  const sheen = withAlpha(foreground, 0.01);
  return { backgroundImage: `linear-gradient(180deg, ${edge} 0px, ${edge} 0.5px, ${sheen} 0.5px, transparent 50%)` };
}

export function verticalWheelDelta(event: Pick<WheelEvent, "delta" | "deltaMode" | "modifiers">): number {
  const { delta, deltaMode, modifiers } = event;
  if (modifiers.shift || modifiers.control || modifiers.platform || Math.abs(delta.y) <= Math.abs(delta.x)) return 0;
  return delta.y * (deltaMode === "lines" ? 16 : 1);
}

type HeldTab = { out: TabDragOut | null; last: Point | null; released: boolean; ready: Promise<void> };

function release(held: HeldTab | null) {
  if (!held) return;
  held.released = true;
  held.out?.cancel();
}

function IndicatorAnchor(props: { selected: boolean }) {
  return <Tab disabled selected={props.selected} accessibilityElementsHidden class="pointer-events-none absolute inset-0" />;
}

export function SortableTabsStrip(props: SortableTabsStripProps) {
  const items = computed(() => props.items);
  const device = useHook(() => useDeviceInfo());
  const mobile = () => device().isMobile || phoneSurface();
  const closeAtRest = () => mobile() || device().isTablet;
  const pill = () => props.variant === "active-pill" || props.variant === "animated";
  const scrollable = () => props.layoutMode !== "fit";
  const rtl = () => props.direction === "rtl";
  const fade = () => pill() ? 32 : 24;
  const height = () => !pill() ? props.tabHeight ?? 30 : props.variant === "animated" || props.pillSize === "form" ? 28 : mobile() ? 38 : 24;
  const compact = () => Boolean(props.compactPill) && pill();
  const trackHeight = () => compact() ? 36 : undefined;
  const closeSize = () => Math.min(20, Math.max(16, height() * 0.65));
  const underlineReach = () => {
    const active = items().find((item) => item.id === props.activeId);
    return active && !pill() && !active.icon && active.closable !== false && props.onClose ? closeSize() + 4 : 0;
  };
  const boxes = signal(new Map<string, TabBox>());
  const intrinsicWidths = signal(new Map<string, number>());
  const viewport = signal(0);
  const content = signal(0);
  const offset = signal(0);
  const drag = signal<Drag | null>(null);
  const maxOffset = () => Math.max(0, content() - viewport());
  const narrowTrack = () => viewport() <= 368;
  const iconTabWidth = () => compact() && narrowTrack() ? 36 : undefined;
  const activeBox = computed(() => props.activeId === null ? undefined : boxes().get(props.activeId));
  let strip: ViewRef | undefined;
  const tabNodes = new Set<ViewRef>();
  let scroll: ScrollRef | undefined;
  let held: HeldTab | null = null;
  let dragStartOffset = 0;

  function scrollTo(x: number) {
    const next = Math.max(0, Math.min(x, maxOffset()));
    if (next !== offset()) scroll?.scrollTo({ x: next, animated: false });
  }

  let labelsKey = "";
  effect(() => {
    const key = items().map((item) => `${item.id}\u0000${item.labelFolder ?? ""}/${item.label}`).join("\u0001");
    if (key === labelsKey) return;
    labelsKey = key;
    if (intrinsicWidths().size) intrinsicWidths.set(new Map());
  });
  effect(() => {
    const box = activeBox();
    const width = viewport();
    const limit = maxOffset();
    const inset = fade();
    if (!scrollable() || !box || !width) return;
    const left = box.x;
    const right = left + box.width;
    queueMicrotask(() => {
      if (activeBox() !== box) return;
      const at = offset();
      const margin = box.width > width - inset * 2 ? 0 : inset;
      if (left < at + margin) scrollTo(left < inset ? 0 : left - margin);
      else if (right > at + width - margin) scrollTo(right + inset > width + limit ? limit : right + margin - width);
    });
  });
  effect(() => () => {
    release(held);
  });

  function wheel(event: WheelEvent) {
    if (!scrollable() || !props.scrollWithWheel) return;
    const delta = verticalWheelDelta(event);
    if (delta) scrollTo(offset() + (rtl() ? -delta : delta));
  }

  function finish(id: string, commit: boolean) {
    const moved = drag();
    const dropped = held;
    held = null;
    drag.set(null);
    if (!commit || !moved || moved.id !== id || !items().some((item) => item.id === id)) {
      release(dropped);
      return;
    }
    const over = closestTab(id, moved.offset);
    const reorder = () => { if (over !== id) props.onReorder?.(id, over); };
    if (!dropped) {
      reorder();
      return;
    }
    void dropped.ready.then(() => dropped.out?.finish() ?? false).then((leftStrip) => { if (!leftStrip) reorder(); });
  }

  function closestTab(id: string, movedBy: number) {
    const measured = boxes();
    const source = measured.get(id);
    if (!source) return id;
    const center = source.x + source.width / 2 + movedBy;
    let closest = id;
    let distance = Math.abs(movedBy);
    for (const item of items()) {
      const box = measured.get(item.id);
      if (!box) continue;
      const next = Math.abs(center - box.x - box.width / 2);
      if (next < distance) {
        distance = next;
        closest = item.id;
      }
    }
    return closest;
  }

  function Item(itemProps: { item: SortableTabsStripItem }) {
    const item = () => itemProps.item;
    const id = () => item().id;
    const selected = () => id() === props.activeId;
    const iconOnly = () => pill() && Boolean(item().icon) && (props.iconOnly || (props.inactiveTabsIconOnly && !selected()));
    const tabPadding = () => (pill() && (compact() || !props.intrinsicWidth) && narrowTrack()) || (!compact() && iconOnly() && !scrollable()) ? "px-2" : "px-3";
    const label = () => item().labelFolder ? `${item().labelFolder}/${item().label}` : item().label;
    const closable = () => item().closable !== false && !!props.onClose;
    const closeLabel = () => item().closeLabel ?? props.closeLabel(item().label);
    const moving = () => drag()?.id === id() ? drag()?.offset : undefined;
    const intrinsic = () => scrollable() || (pill() && selected() && props.inactiveTabsIconOnly);
    const minFit = () => !scrollable() && pill() && !intrinsic() && !mobile();
    const fittedWidth = () => minFit() ? intrinsicWidths().get(id()) : undefined;
    const hovered = signal(false);
    let downAt = 0;
    let touchMoved = false;
    let tabNode: ViewRef | null = null;
    const takeFocus = () => {
      for (const node of tabNodes) if (node !== tabNode) node.blur();
      setTimeout(() => tabNode?.focus(), 0);
    };
    cleanup(() => {
      if (tabNode) tabNodes.delete(tabNode);
      tabNode = null;
    });
    let dragged = false;
    let lastClick: { at: number; point: Point } | undefined;

    const pan = PanResponder.create({
      onPanResponderGrant: (_event, gesture) => {
        release(held);
        held = null;
        dragStartOffset = offset();
        dragged = true;
        lastClick = undefined;
        drag.set({ id: id(), offset: gesture.dx });
        if (!strip || !props.onTabDragOut) return;
        const tab = id();
        const current: HeldTab = { out: null, last: null, released: false, ready: Promise.resolve() };
        held = current;
        current.ready = strip.measure().then((rect) => {
          if (!rect || current.released) return;
          const { x, y } = rect.pagePosition;
          const { width, height } = rect.bounds.size;
          current.out = props.onTabDragOut?.(tab, (point) => point.x < x || point.x > x + width
            || point.y < y - DRAG_OUT_SLACK || point.y > y + height + DRAG_OUT_SLACK) ?? null;
          if (current.last) current.out?.move(current.last);
        });
      },
      onMoveShouldSetPanResponder: (_event, gesture) => {
        const distance = Math.hypot(gesture.dx, gesture.dy);
        if (!touch) return distance >= 8;
        if (Date.now() - downAt < 200 && distance > 6) touchMoved = true;
        return !touchMoved && Date.now() - downAt >= 200 && distance > 0;
      },
      onPanResponderMove: (_event, gesture) => {
        drag.set({ id: id(), offset: gesture.dx + offset() - dragStartOffset });
        if (!held) return;
        held.last = { x: gesture.moveX, y: gesture.moveY };
        held.out?.move(held.last);
      },
      onPanResponderRelease: () => finish(id(), true),
      onPanResponderTerminate: () => finish(id(), false),
    });

    function close() {
      props.onClose?.(id());
    }

    return (
      <View
        class={`relative min-w-0 flex-row items-center ${intrinsic() ? "shrink-0" : minFit() && fittedWidth() === undefined ? "shrink-0" : "flex-1 basis-0"}`}
        onLayout={({ bounds }) => {
          const { x } = bounds.origin;
          const { width } = bounds.size;
          if (minFit() && fittedWidth() === undefined && width > 0) {
            intrinsicWidths.set(new Map(intrinsicWidths()).set(id(), width));
          }
          const current = boxes().get(id());
          if (current?.x !== x || current.width !== width) boxes.set(new Map(boxes()).set(id(), { x, width }));
        }}
        onMouseEnter={() => hovered.set(true)}
        onMouseLeave={() => hovered.set(false)}
        onMouseUp={(event) => {
          if (event.button === "middle" && closable()) close();
        }}
        onContextMenu={props.onTabContextMenu && !mobile() ? (event) => props.onTabContextMenu?.(id(), event.pagePosition) : undefined}
        style={{
          width: minFit() && fittedWidth() === undefined ? "max-content" : undefined,
          minWidth: fittedWidth(),
          transform: moving() === undefined ? undefined : [{ translateX: moving() ?? 0 }],
          opacity: moving() === undefined ? 1 : 0.5,
        }}
      >
        <View
          class={`relative ${intrinsic() ? "shrink-0" : "flex-1 basis-0"} ${minFit() ? "" : "min-w-0"}`}
          {...(props.onReorder ? pan.panHandlers : {})}
          onTouchStart={() => {
            downAt = Date.now();
            touchMoved = false;
            dragged = false;
          }}
        >
          <IndicatorAnchor selected={selected()} />
          <View
            role="tab"
            focusable
            testID={props.testID ? `${props.testID}-${id()}` : undefined}
            accessibilityLabel={iconOnly() ? item().title ?? item().label : item().labelledName ?? label()}
            tooltip={rowTooltip(item().title ?? item().label)}
            accessibilityState={{ selected: selected() }}
            ref={(node) => { tabNode = node; tabNodes.add(node); }}
            onPress={() => {
              takeFocus();
              props.onSelect(id());
            }}
            onMouseUp={props.onDoubleClickTab ? ({ button, pagePosition }) => {
              if (button !== "left" || dragged) return;
              const at = Date.now();
              if (lastClick && at - lastClick.at < 500
                && Math.hypot(pagePosition.x - lastClick.point.x, pagePosition.y - lastClick.point.y) <= 4) {
                lastClick = undefined;
                props.onDoubleClickTab?.(id());
              } else {
                lastClick = { at, point: pagePosition };
              }
            } : undefined}
            class={`group min-w-0 flex-row items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-interactive-focus-ring ${scrollable() && !pill() ? "justify-start" : "justify-center"} ${tabPadding()} ${!item().labelFolder && scrollable() && props.variant !== "active-pill" ? "max-w-56" : ""} ${pill() ? `rounded-md ${props.activePillButtonClass ?? ""}` : ""}`}
            style={{ height: height(), minWidth: iconOnly() ? iconTabWidth() : undefined }}
          >
            {selected() && props.animateActivePill === false ? (
              <View accessibilityElementsHidden class={`pointer-events-none absolute inset-x-0 ${pill()
                ? "inset-y-0 rounded-md bg-surface-background dark:bg-surface-elevated inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
                : "-bottom-px h-[3px] rounded-t-[2px] bg-foreground"}`} />
            ) : null}
            {item().icon ? (
              <View accessibilityElementsHidden class={`size-4 shrink-0 items-center justify-center${selected() || (pill() && hovered()) ? "" : " text-muted-foreground"} transition-opacity`}
                style={{ opacity: closable() && (closeAtRest() || hovered()) ? 0 : 1 }}
              >{item().icon}</View>
            ) : null}
            {!iconOnly() ? (
              <>
                <Text
                  class={`min-w-0 shrink overflow-hidden transition-colors duration-150 ${pill() ? "text-sm font-medium" : `text-[12px] leading-[20px] ${props.smallText ? "" : "max-[1025px]:pointer-coarse:text-[16px]"}`} ${selected() || hovered() ? "text-foreground" : "text-muted-foreground"} ${item().preview ? "italic" : ""}`}
                  style={{ numberOfLines: 1, writingDirection: item().labelFolder ? "ltr" : undefined }}
                >{label()}</Text>
                {item().accessory}
              </>
            ) : null}
          </View>
        </View>
        {closable() ? (
          <View
            testID={props.testID ? `${props.testID}-${id()}-close` : undefined}
            role="button"
            accessibilityLabel={closeLabel()}
            tooltip={rowTooltip(item().closeShortcut ? `${closeLabel()} (${item().closeShortcut})` : closeLabel(), { side: "bottom" })}
            focusable={!item().icon || closeAtRest()}
            onPress={close}
            class={`shrink-0 items-center justify-center text-muted-foreground transition-opacity hover:text-foreground focus-visible:opacity-100 ${item().icon
              ? "absolute start-3 size-4 rounded-sm"
              : pill() ? "-ms-2.5 me-1 h-[88%] w-5 rounded-md" : "me-1 rounded-sm"}`}
            style={{ opacity: hovered() || (item().icon ? closeAtRest() : selected()) ? 1 : 0,
              width: !item().icon && !pill() ? closeSize() : undefined,
              height: !item().icon && !pill() ? closeSize() : undefined,
              pointerEvents: item().icon && !closeAtRest() && !hovered() ? "none" : undefined }}
          ><Icon name="close" class="size-3.5" /></View>
        ) : null}
      </View>
    );
  }

  const list = () => (
    <Tabs
      testID={props.testID ? `${props.testID}-list` : undefined}
      accessibilityLabel={props.label}
      orientation="horizontal"
      indicatorClass={props.animateActivePill === false ? undefined : pill()
        ? "inset-y-0.5 rounded-md bg-surface-background dark:bg-surface-elevated inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
        : `-bottom-px h-[3px] rounded-t-[2px] bg-foreground${underlineReach() > 0 ? ` -me-[${underlineReach()}px]` : ""}`}
      indicatorStyle={props.animateActivePill === false || !pill() ? undefined : pillLighting()}
      onLayout={({ bounds }) => content.set(bounds.size.width)}
      class={`relative flex-row items-center ${scrollable() ? "shrink-0" : "w-full"} ${pill() ? `rounded-lg bg-foreground/[0.04] p-0.5 gap-0.5 shadow-[inset_0_1px_2px_0_rgba(0,0,0,0.05)] dark:shadow-[inset_0_1px_2px_0_rgba(0,0,0,0.4)] ${props.activePillInsetClass ?? ""}` : ""}`}
      style={{ direction: props.direction, minWidth: props.intrinsicWidth ? undefined : viewport(), height: trackHeight() }}
    >
      <Each of={items()} key={(item) => item.id}>{(item) => <Item item={item()} />}</Each>
    </Tabs>
  );

  return (
    <View
      ref={(node) => { strip = node; }}
      testID={props.testID}
      class={`relative min-w-0 overflow-hidden ${props.intrinsicWidth ? "self-start" : "flex-1"} ${props.class ?? ""}`}
      style={{ direction: props.direction }}
      onLayout={({ bounds }) => viewport.set(bounds.size.width)}
      onWheel={wheel}
    >
      {scrollable() ? (
        <>
          <Scroll horizontal scrollbar={false} ref={(node) => { scroll = node; }}
            scrollEventThrottle={0}
            onScroll={({ offset: point }) => offset.set(point.x)}
            class="min-w-0"
          >{list()}</Scroll>
          <View accessibilityElementsHidden class={`pointer-events-none absolute inset-y-0 start-0 ${rtl() ? "bg-linear-to-l" : "bg-linear-to-r"} from-background to-transparent`}
            style={{ width: fade(), opacity: (rtl() ? maxOffset() - offset() : offset()) > 2 ? 1 : 0 }} />
          <View accessibilityElementsHidden class={`pointer-events-none absolute inset-y-0 end-0 ${rtl() ? "bg-linear-to-r" : "bg-linear-to-l"} from-background to-transparent`}
            style={{ width: fade(), opacity: (rtl() ? offset() : maxOffset() - offset()) > 2 ? 1 : 0 }} />
        </>
      ) : list()}
    </View>
  );
}
