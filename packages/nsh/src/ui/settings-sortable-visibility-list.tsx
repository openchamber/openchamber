import { announce, computed, PanResponder, platform, signal, View } from "nsh";
import type { KeyEvent } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { SettingsCheckboxRow } from "./settings-section";
import { Tooltip } from "./tooltip";

export type SortableVisibilityItem = {
  id: string;
  label: string;
  visible: boolean;
  locked?: boolean;
  groupStart?: boolean;
};

export type SettingsSortableVisibilityListProps = {
  items: SortableVisibilityItem[];
  onVisibleChange: (id: string, visible: boolean) => void;
  onReorder: (ids: string[]) => void;
  settingsItemPrefix: string;
  dragInstructions: string;
  onDraggingChange?: (dragging: boolean) => void;
  testID?: string;
};

type RowBox = { y: number; height: number };
type Drag = { id: string; over: string; offset: number; keyboard: boolean };

const MOUSE_DISTANCE = 8;
const TOUCH_DELAY = 200;
const TOUCH_TOLERANCE = 6;
const touch = platform.idiom === "phone" || platform.idiom === "pad";

function arrayMove<T>(items: readonly T[], from: number, to: number): T[] {
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

export function SettingsSortableVisibilityList(props: SettingsSortableVisibilityListProps) {
  const boxes = signal(new Map<string, RowBox>());
  const drag = signal<Drag | null>(null);
  const part = (name: string, id: string) => (props.testID ? `${props.testID}-${name}-${id}` : undefined);

  const indexOf = (id: string) => props.items.findIndex((item) => item.id === id);

  const position = (activeId: string, overId: string = activeId) => {
    const item = props.items.find((entry) => entry.id === activeId);
    if (!item) return undefined;
    return t("contextRail.configure.position", {
      label: item.label,
      position: indexOf(overId) + 1,
      count: props.items.length,
    });
  };

  const say = (message: string | undefined) => {
    if (message) announce(message);
  };

  const offsetTo = (activeId: string, overId: string) => {
    const measured = boxes();
    const active = measured.get(activeId);
    const over = measured.get(overId);
    if (!active || !over || activeId === overId) return 0;
    return indexOf(overId) > indexOf(activeId) ? over.y + over.height - active.height - active.y : over.y - active.y;
  };

  const closest = (activeId: string, offset: number) => {
    const measured = boxes();
    const active = measured.get(activeId);
    if (!active) return activeId;
    const center = active.y + active.height / 2 + offset;
    let found = activeId;
    let distance = Number.POSITIVE_INFINITY;
    for (const item of props.items) {
      const box = measured.get(item.id);
      if (!box) continue;
      const next = Math.abs(center - box.y - box.height / 2);
      if (next < distance) {
        distance = next;
        found = item.id;
      }
    }
    return found;
  };

  const begin = (id: string, keyboard: boolean) => {
    drag.set({ id, over: id, offset: 0, keyboard });
    props.onDraggingChange?.(true);
    say(position(id));
  };

  const moveTo = (over: string, offset: number) => {
    const current = drag();
    if (!current) return;
    if (current.over !== over) say(position(current.id, over));
    drag.set({ ...current, over, offset });
  };

  const end = () => {
    const current = drag();
    if (!current) return;
    drag.set(null);
    props.onDraggingChange?.(false);
    say(position(current.id, current.over));
    if (current.id === current.over) return;
    const from = indexOf(current.id);
    const to = indexOf(current.over);
    if (from < 0 || to < 0) return;
    props.onReorder(arrayMove(props.items, from, to).map((item) => item.id));
  };

  const cancel = () => {
    if (!drag()) return;
    drag.set(null);
    props.onDraggingChange?.(false);
    say(t("contextRail.configure.dragCancelled"));
  };

  const shiftOf = (id: string) => {
    const current = drag();
    if (!current) return 0;
    if (current.id === id) return current.offset;
    const active = boxes().get(current.id);
    if (!active) return 0;
    const from = indexOf(current.id);
    const to = indexOf(current.over);
    const at = indexOf(id);
    if (from < to && at > from && at <= to) return -active.height;
    if (to < from && at >= to && at < from) return active.height;
    return 0;
  };

  function Row(rowProps: { item: SortableVisibilityItem }) {
    const item = () => rowProps.item;
    const id = () => item().id;
    const label = () => t("contextRail.configure.reorder", { label: item().label });
    const dragging = computed(() => drag()?.id === id());
    let downAt = 0;
    let touchMoved = false;

    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => {
        if (drag()?.keyboard) return false;
        const distance = Math.hypot(gesture.dx, gesture.dy);
        if (!touch) return distance >= MOUSE_DISTANCE;
        if (Date.now() - downAt < TOUCH_DELAY && distance > TOUCH_TOLERANCE) touchMoved = true;
        return !touchMoved && Date.now() - downAt >= TOUCH_DELAY && distance > 0;
      },
      onPanResponderGrant: () => begin(id(), false),
      onPanResponderMove: (_event, gesture) => moveTo(closest(id(), gesture.dy), gesture.dy),
      onPanResponderRelease: () => end(),
      onPanResponderTerminate: () => cancel(),
    });

    const key = (event: KeyEvent) => {
      const current = drag();
      if (!current) {
        if (event.key === " " || event.key === "Enter") begin(id(), true);
        return;
      }
      if (current.id !== id() || !current.keyboard) return;
      if (event.key === " " || event.key === "Enter" || event.key === "Tab") end();
      else if (event.key === "Escape") cancel();
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const at = indexOf(current.over) + (event.key === "ArrowDown" ? 1 : -1);
        const next = props.items[at];
        if (next) moveTo(next.id, offsetTo(current.id, next.id));
      }
    };

    return (
      <View
        testID={part("row", id())}
        class={cx("relative flex-row items-center gap-2", dragging() ? "z-10 opacity-60" : "transition duration-200 ease-out")}
        style={{ transform: [{ translateY: shiftOf(id()) }] }}
        onLayout={({ bounds }) => {
          const y = bounds.origin.y;
          const height = bounds.size.height;
          const current = boxes().get(id());
          if (current?.y !== y || current.height !== height) boxes.set(new Map(boxes()).set(id(), { y, height }));
        }}
      >
        {item().groupStart ? (
          <View
            testID={part("divider", id())}
            accessibilityElementsHidden
            class="pointer-events-none absolute inset-x-0 -top-px h-px bg-edge-muted"
          />
        ) : null}
        <Tooltip testID={part("tooltip", id())} open={dragging() ? false : undefined} content={label()} triggerClass="shrink-0">
          <View
            {...pan.panHandlers}
            accessibilityHint={props.dragInstructions}
            onKeyDown={key}
            onTouchStart={() => {
              downAt = Date.now();
              touchMoved = false;
            }}
          >
            <Button
              testID={part("handle", id())}
              variant="ghost"
              size="icon"
              accessibilityLabel={label()}
              class="shrink-0 select-none text-muted-foreground hover:bg-transparent"
            >
              <Icon name="draggable" class="size-4" />
            </Button>
          </View>
        </Tooltip>
        <SettingsCheckboxRow
          testID={part("check", id())}
          settingsItem={`${props.settingsItemPrefix}${id()}`}
          checked={item().visible}
          onChange={(visible: boolean) => props.onVisibleChange(id(), visible)}
          disabled={item().locked}
          label={item().label}
          ariaLabel={item().label}
          class="min-w-0 flex-1"
        />
      </View>
    );
  }

  return (
    <View testID={props.testID} class="flex-col">
      {() => props.items.map((item) => <Row item={item} />)}
    </View>
  );
}
