import { cleanup, effect, inputModality, keymap, PanResponder, signal, View } from "nsh";
import type { GestureResponderEvent, JSX, Point, ViewRef, ViewStyle } from "nsh";

import { SECTION_SORT_GROUP, sectionDragId } from "@/components/session/sidebar/projects/sectionDrag";

import { liftTooltipHold } from "./tooltip-hold";

type DragInput = "keyboard" | "pointer";

export type SidebarBlockDragSource = {
  id: string;
  type: "section" | "project";
  sortGroup: string;
  sectionId?: string;
  rowKey: string;
  element: () => ViewRef | undefined;
};

export type SidebarSectionDragSource = SidebarBlockDragSource & {
  type: "section";
  sortGroup: typeof SECTION_SORT_GROUP;
  sectionId: string;
};

export type SidebarBlockSortable<Source extends SidebarBlockDragSource = SidebarBlockDragSource> = {
  isDragging?: boolean;
  isSorting?: boolean;
  translate?: Point;
  transition?: { duration: number; easing: ViewStyle["transitionTimingFunction"] };
  instructions?: string;
  register?: (source: Source) => void | (() => void);
  start: (source: Source, input: DragInput) => boolean;
  move: (source: Source, offsetY: number) => void;
  step: (source: Source, direction: -1 | 1) => void;
  finish: (source: Source, commit: boolean) => void;
};

export type SidebarSectionSortable = SidebarBlockSortable<SidebarSectionDragSource>;

export type SortableSidebarSectionProps = {
  sectionId: string;
  rowKey: string;
  disabled: boolean;
  label: string;
  children: JSX.Element;
  sortable?: SidebarSectionSortable;
  testID?: string;
};

export function SortableSidebarSection(props: SortableSidebarSectionProps) {
  return (
    <SortableSidebarBlock
      testID={props.testID}
      disabled={props.disabled}
      label={props.label}
      sortable={props.sortable}
      source={(element): SidebarSectionDragSource => ({
        id: sectionDragId(props.sectionId),
        type: "section",
        sortGroup: SECTION_SORT_GROUP,
        sectionId: props.sectionId,
        rowKey: props.rowKey,
        element,
      })}
    >
      {props.children}
    </SortableSidebarBlock>
  );
}

export type SortableSidebarBlockProps<Source extends SidebarBlockDragSource> = {
  source: (element: () => ViewRef | undefined) => Source;
  disabled: boolean;
  label?: string;
  keyboard?: boolean;
  onKeyboardFocusChange?: (focused: boolean) => void;
  children: JSX.Element;
  sortable?: SidebarBlockSortable<Source>;
  class?: string;
  testID?: string;
};

type Drag<Source extends SidebarBlockDragSource> = {
  input: DragInput;
  source: Source;
  finish: SidebarBlockSortable<Source>["finish"];
};

export const pressWithoutLift = (shown: () => boolean) => (event: GestureResponderEvent) => {
  if (shown()) event.stopPropagation();
};

export function SortableSidebarBlock<Source extends SidebarBlockDragSource>(props: SortableSidebarBlockProps<Source>) {
  const drag = signal<Drag<Source> | null>(null);
  const focused = signal(false);
  const view = signal<ViewRef | undefined>(undefined);
  const enabled = () => !props.disabled && !!props.sortable;
  const byKeyboard = () => !props.disabled && (props.label !== undefined || (enabled() && props.keyboard === true));
  const dragging = () => props.sortable?.isDragging ?? drag() !== null;
  let pending: { id: number; touch: boolean; startedAt: number } | undefined;
  let pressedY = 0;
  let hold: ReturnType<typeof setTimeout> | undefined;

  const source = (): Source => props.source(view);

  function start(input: DragInput) {
    const sortable = props.sortable;
    if (!sortable || !enabled() || drag()) return;
    const row = source();
    if (sortable.start(row, input)) drag.set({ input, source: row, finish: sortable.finish });
  }

  function clearPending() {
    if (hold !== undefined) clearTimeout(hold);
    hold = undefined;
    pending = undefined;
  }

  function finish(commit: boolean) {
    clearPending();
    const current = drag();
    if (!current) return;
    drag.set(null);
    current.finish(current.source, commit);
  }

  function finishKeyboard(commit: boolean) {
    finish(commit);
    if (!focused()) view()?.focus();
  }

  function finishPointer(commit: boolean) {
    if (drag()?.input === "pointer") finish(commit);
    else clearPending();
  }

  function endTouch(event: GestureResponderEvent, commit: boolean) {
    const pointer = pending?.id;
    if (pointer === event.identifier || event.changedTouches.some((touch) => touch.identifier === pointer)) {
      if (drag()?.input === "pointer") liftTooltipHold();
      finishPointer(commit);
    }
  }

  function pointerDown(event: GestureResponderEvent) {
    if (event.touches.length !== 1) {
      finishPointer(false);
      return;
    }
    if (!enabled() || drag()) return;
    clearPending();
    const touch = event.pointerType === "touch";
    pressedY = event.pageY;
    pending = { id: event.identifier, touch, startedAt: event.timestamp };
    if (touch) hold = setTimeout(() => start("pointer"), 200);
  }

  function move(event: GestureResponderEvent) {
    const current = drag();
    if (current?.input === "pointer") props.sortable?.move(current.source, event.pageY - pressedY);
  }

  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (event, gesture) => {
      const pointer = pending;
      if (!pointer || !enabled() || event.identifier !== pointer.id || event.touches.length !== 1) return false;
      const distance = Math.hypot(gesture.dx, gesture.dy);
      if (!pointer.touch) return distance > 4;
      if (drag()?.input === "pointer" || event.timestamp - pointer.startedAt >= 200) return true;
      if (distance > 6) clearPending();
      return false;
    },
    onPanResponderGrant: (event) => {
      start("pointer");
      move(event);
    },
    onPanResponderMove: move,
    onPanResponderRelease: () => finishPointer(true),
    onPanResponderTerminate: () => finishPointer(false),
  });

  effect(() => {
    if (!enabled()) finish(false);
  });

  effect(() => {
    if (view() && enabled()) return props.sortable?.register?.(source());
  });

  effect(() => {
    if (!enabled()) return;
    const current = drag();
    if (current?.input === "pointer") return keymap.bind("escape", () => finish(false), { when: "always" });
    if (!current) {
      if (!focused() || props.sortable?.isSorting) return;
      return keymap.bind({
        space: () => start("keyboard"), enter: () => start("keyboard"),
        "shift+space": () => start("keyboard"), "shift+enter": () => start("keyboard"),
      }, { forFocus: true });
    }
    const drop = () => finishKeyboard(true);
    const done = keymap.bind({
      space: drop, enter: drop, "shift+space": drop, "shift+enter": drop, tab: drop, "shift+tab": drop, escape: () => finishKeyboard(false),
    }, { forFocus: true, overFocused: true });
    const arrows = keymap.bind({
      up: () => props.sortable?.step(current.source, -1),
      down: () => props.sortable?.step(current.source, 1),
    }, { forFocus: true, overFocused: true, repeat: true });
    return () => { done(); arrows(); };
  });

  cleanup(() => finish(false));

  const style = (): ViewStyle => {
    const offset = props.sortable?.translate;
    const transition = props.sortable?.transition;
    return {
      transform: [{ translateX: offset?.x ?? 0 }, { translateY: offset?.y ?? 0 }],
      transitionProperty: transition ? "transform" : undefined,
      transitionDuration: transition?.duration,
      transitionTimingFunction: transition?.easing,
    };
  };

  return (
    <View
      {...pan.panHandlers}
      ref={(node) => { view.set(node); }}
      testID={props.testID}
      role={byKeyboard() ? "button" : undefined}
      focusable={byKeyboard() ? true : undefined}
      accessibilityLabel={byKeyboard() ? props.label : undefined}
      accessibilityDescription={props.sortable?.instructions}
      accessibilityState={{ pressed: dragging() ? true : undefined }}
      onFocus={() => {
        focused.set(true);
        props.onKeyboardFocusChange?.(inputModality() === "keyboard");
      }}
      onBlur={() => {
        focused.set(false);
        props.onKeyboardFocusChange?.(false);
      }}
      onTouchStart={pointerDown}
      onTouchEnd={(event) => endTouch(event, true)}
      onTouchCancel={(event) => endTouch(event, false)}
      class={`${props.class ?? ""} focus-visible:bg-interactive-hover ${props.disabled ? "" : "cursor-grab active:cursor-grabbing"} ${dragging() ? "opacity-0" : ""}`}
      style={style()}
    >
      {props.children}
    </View>
  );
}
