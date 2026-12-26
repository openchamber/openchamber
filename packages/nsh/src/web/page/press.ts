import type { DragMoves, PageElement, PageEvent, Values } from "./dom";
import { decide, startsAt } from "./activation";
import { fieldsOf, isAnimated } from "./guards";
import type { Handlers } from "./handlers";
import { modifiersOf, NO_MODIFIERS, positions } from "./payloads";
import { guestTakes } from "./pieces/hosts";
import type { PageTouches, TouchPhase } from "./seam";
import { hasSelection } from "./selection";
import { isField, isInside, pathOf } from "./walk";

const TAPS = ["onPress", "onPressDown", "onPressUp"];
const LONG_PRESS_MS = 500;
const MOVES_BY = 10;
const PAN_STARTS_AT = 6;
const VELOCITY_MS = 100;

type Point = { x: number; y: number };
type Pick = { taken: boolean; press: PageElement | null; long: PageElement | null };
type Pan = { element: PageElement; started: boolean; base: Point; ready: boolean };

type Pointer = {
  id: number;
  type: string;
  path: PageElement[];
  touches: boolean;
  start: Point;
  at: Point;
  last: PageEvent;
  samples: { time: number; x: number; y: number }[];
  press: PageElement | null;
  long: PageElement | null;
  down: boolean;
  held: boolean;
  cancelled: boolean;
  timer?: ReturnType<typeof setTimeout>;
  drag?: DragMoves;
  scrolls?: boolean;
  pan?: Pan;
  gate?: PageElement;
};

export function createPress(page: Handlers) {
  const { root, seam } = page;
  const pointers = new Map<number, Pointer>();
  let ended: Pointer | null = null;
  let responder: PageElement | null = null;
  let blocking = false;
  let key: { element: PageElement } | null = null;

  let gestures: PageTouches | undefined;
  const touches = () => gestures ??= seam.touches({
    inside: (outer, inner) => isInside(outer, inner),
    responder(element, block) {
      responder = element;
      blocking = element !== null && block;
      if (element) for (const pointer of pointers.values()) page.input.keepPointer(pointer.id);
    },
  });

  const pick = (path: readonly PageElement[]): Pick => {
    let long: PageElement | null = null;
    const field = path[0] && isField(path[0]) ? path[0] : null;
    const listens = (element: PageElement) => [...TAPS, "onLongPress"].some((name) => page.hears(element, name));
    const off = path.findLastIndex((element) => element.$page!.disabled);
    if (path.slice(0, off + 1).some(listens)) return { taken: true, press: null, long };
    for (const element of field ? [field] : path.slice(off + 1)) {
      if (!listens(element)) continue;
      const taps = TAPS.some((name) => page.hears(element, name));
      if (taps) return { taken: true, press: element, long: long ?? (page.hears(element, "onLongPress") ? element : null) };
      long ??= element;
    }
    return { taken: !!field || !!long, press: null, long };
  };

  const pressedAt = (element: PageElement, event: PageEvent, clickCount: number) => ({ ...positions(page.input, element, event), modifiers: modifiersOf(event), clickCount });
  const withoutPointer = (element: PageElement) => {
    const { left, top } = element.getBoundingClientRect();
    return { ...positions(page.input, element, { clientX: left, clientY: top }), modifiers: NO_MODIFIERS, clickCount: 0 };
  };

  const release = (pointer: Pointer) => {
    clearTimeout(pointer.timer);
    if (!pointer.down) return;
    pointer.down = false;
    if (pointer.press && page.hears(pointer.press, "onPressUp")) page.call(pointer.press, "onPressUp", pressedAt(pointer.press, pointer.last, 1));
  };
  const cancelPress = (pointer: Pointer) => {
    pointer.cancelled = true;
    release(pointer);
  };

  const touch = (phase: TouchPhase, changed: Pointer, activated?: PageElement) => {
    const down = [...pointers.values()].filter((pointer) => pointer.touches);
    if (!changed.touches) return;
    const point = (pointer: Pointer, event: PageEvent) => {
      const [pageX, pageY] = page.input.point(event);
      const { position } = positions(page.input, pointer.path[0]!, event);
      return {
        identifier: pointer.id, target: 0, pageX, pageY, locationX: position.x, locationY: position.y, timestamp: event.timeStamp,
        pointerType: pointer.type, pressure: phase === "end" ? 0 : event.pressure ?? 0, tiltX: event.tiltX || 0, tiltY: event.tiltY || 0,
        eraser: pointer.type === "pen" && (event.buttons & 32) !== 0, barrel: pointer.type === "pen" && (event.buttons & 2) !== 0,
      };
    };
    gestures?.dispatch({
      phase, activated,
      points: down.map((pointer) => ({
        ...point(pointer, pointer.last), path: pointer.path, changed: pointer === changed,
        coalesced: pointer === changed && phase === "move" ? (pointer.last.getCoalescedEvents?.() ?? []).slice(0, -1).map((event) => point(pointer, event)) : [],
      })),
    });
  };

  const track = (pointer: Pointer, event: PageEvent) => {
    const [x, y] = page.input.point(event);
    pointer.at = { x, y };
    pointer.last = event;
    pointer.samples.push({ time: event.timeStamp, x, y });
    if (pointer.samples.length > 16) pointer.samples.shift();
  };
  const velocity = ({ samples }: Pointer, now: number): Point => {
    const newest = samples.at(-1)!;
    const oldest = samples.find(({ time }) => now - time <= VELOCITY_MS) ?? newest;
    const seconds = (newest.time - oldest.time) / 1000;
    return seconds > 0 ? { x: (newest.x - oldest.x) / seconds, y: (newest.y - oldest.y) / seconds } : { x: 0, y: 0 };
  };
  const movedBy = (pointer: Pointer): Point => ({ x: pointer.at.x - pointer.start.x, y: pointer.at.y - pointer.start.y });

  const setPan = (pan: Pan, by: Point) => {
    const values = pan.element.$page!.pan;
    if (!values || !pan.ready) return;
    for (const axis of ["x", "y"] as const) {
      const target = values[axis];
      if (isAnimated(target)) target.set(pan.base[axis] + by[axis]);
    }
  };
  const panned = (pointer: Pointer, now: number, cancelled: boolean) => {
    const { element, base, ready } = pointer.pan!;
    const translation = movedBy(pointer);
    const values = element.$page!.pan;
    const value: Values = {};
    if (ready && values?.x) value.x = base.x + translation.x;
    if (ready && values?.y) value.y = base.y + translation.y;
    return { cancelled, origin: { ...pointer.start }, translation, velocity: cancelled ? { x: 0, y: 0 } : velocity(pointer, now), value };
  };
  const startPan = (pointer: Pointer) => {
    const pan = pointer.pan!;
    pan.started = true;
    cancelPress(pointer);
    page.input.keepPointer(pointer.id);
    if (page.hears(pan.element, "onPanStart")) page.call(pan.element, "onPanStart", { ...panned(pointer, pointer.last.timeStamp, false), translation: { x: 0, y: 0 } });
    const values = pan.element.$page!.pan;
    const readBase = async (axis: "x" | "y") => {
      const source = values?.[axis];
      if (isAnimated(source)) pan.base[axis] = await source.getValue();
    };
    void Promise.all([readBase("x"), readBase("y")]).then(() => {
      pan.ready = true;
      setPan(pan, movedBy(pointer));
    });
  };

  const down = (event: PageEvent): boolean | "own" => {
    if (event.pointerType !== "touch") ended = null;
    const path = pathOf(event.target, root);
    if (!path.length) return false;
    const [x, y] = page.input.point(event);
    const pressedInside = guestTakes(event.target, "press");
    const touchedInside = guestTakes(event.target, "touch");
    const { taken, press, long } = pressedInside ? { taken: false, press: null, long: null } : pick(path);
    const pointer: Pointer = {
      id: event.pointerId, type: event.pointerType || "mouse", path, touches: !touchedInside && path.some((element) => gestures?.hears(element)),
      start: { x, y }, at: { x, y }, last: event, samples: [{ time: event.timeStamp, x, y }],
      press, long, down: false, held: false, cancelled: false,
    };
    ended = pointer;
    if (!pressedInside && !touchedInside && !guestTakes(event.target, "pan") && !isField(path[0]!)) {
      const dragged = path.find((element) => element.$page!.drag && !element.$page!.disabled);
      const drag = dragged?.$page!.drag!(event);
      if (dragged && drag) {
        pointer.drag = drag;
        pointer.scrolls = dragged.$page!.dragTouch !== "none";
        pointer.cancelled = true;
        pointers.set(pointer.id, pointer);
        dragged.setPointerCapture(pointer.id);
        return "own";
      }
      const panning = path.find(({ $page }) => $page!.pan || $page!.handlers.has("onPanStart") || $page!.handlers.has("onPanEnd"));
      if (panning && startsAt(fieldsOf(panning.$page!.activation ?? {}), x, y, root)) pointer.pan = { element: panning, started: false, base: { x: 0, y: 0 }, ready: false };
      pointer.gate = path.find(({ $page }) => $page!.activation && startsAt($page!.activation, x, y, root));
    }
    pointers.set(pointer.id, pointer);
    touch("start", pointer);
    if (press || long) {
      pointer.down = true;
      if (press && page.hears(press, "onPressDown")) page.call(press, "onPressDown", pressedAt(press, event, 1));
      if (long) {
        pointer.timer = setTimeout(() => {
          pointer.held = true;
          page.call(long, "onLongPress", pressedAt(long, pointer.last, 1));
        }, long.$page!.longPress ?? LONG_PRESS_MS);
      }
    }
    return taken || pointer.pan !== undefined;
  };

  const move = (event: PageEvent) => {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    track(pointer, event);
    if (pointer.drag) {
      event.preventDefault();
      page.batch(() => pointer.drag!.move(event));
      return;
    }
    const by = movedBy(pointer);
    let activated: PageElement | undefined;
    if (pointer.gate) {
      const decision = decide(pointer.gate.$page!.activation!, by.x, by.y);
      if (decision) {
        activated = pointer.gate;
        cancelPress(pointer);
      }
      if (decision !== undefined) pointer.gate = undefined;
    }
    touch("move", pointer, activated);
    const distance = Math.hypot(by.x, by.y);
    const { pan } = pointer;
    if (pan && !pan.started && responder && responder !== pan.element) pointer.pan = undefined;
    else if (pan && !pan.started) {
      const { activation } = pan.element.$page!;
      const decision = activation ? decide(activation, by.x, by.y) : distance > PAN_STARTS_AT || undefined;
      if (decision) startPan(pointer);
      else if (decision === false) pointer.pan = undefined;
    }
    if (pan?.started) {
      event.preventDefault();
      setPan(pan, by);
    }
    if (distance > MOVES_BY) {
      clearTimeout(pointer.timer);
      if (!pointer.cancelled && (pointer.type === "touch" || responder)) cancelPress(pointer);
    }
  };

  const up = (event: PageEvent, cancelled: boolean) => {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    if (pointer.drag) {
      pointers.delete(pointer.id);
      page.batch(() => pointer.drag!.end());
      return;
    }
    if (!cancelled) track(pointer, event);
    touch(cancelled ? "cancel" : "end", pointer);
    pointers.delete(pointer.id);
    if (cancelled) cancelPress(pointer);
    else release(pointer);
    if (pointer.pan?.started && page.hears(pointer.pan.element, "onPanEnd")) page.call(pointer.pan.element, "onPanEnd", panned(pointer, pointer.last.timeStamp, cancelled));
  };

  const click = (event: PageEvent): boolean => {
    const path = pathOf(event.target, root);
    if (!path.length || guestTakes(event.target, "press")) return false;
    const chosen = pick(path);
    const last = ended;
    if (event.detail === 0 || !last) {
      const { press } = chosen;
      if (press && !event.target.closest("[inert]")) {
        if (page.hears(press, "onPressDown")) page.call(press, "onPressDown", withoutPointer(press));
        if (page.hears(press, "onPressUp")) page.call(press, "onPressUp", withoutPointer(press));
        if (page.hears(press, "onPress")) page.call(press, "onPress", withoutPointer(press));
      }
      return chosen.taken;
    }
    const { press } = last;
    if (press && !last.held && !last.cancelled && !press.$page!.disabled && path.includes(press) && page.hears(press, "onPress") && !hasSelection(press)) page.call(press, "onPress", pressedAt(press, event, event.detail));
    return chosen.taken || last.pan !== undefined;
  };

  const keyEnd = (inside: boolean) => {
    const held = key;
    key = null;
    if (!held?.element.isConnected) return;
    if (page.hears(held.element, "onPressUp")) page.call(held.element, "onPressUp", withoutPointer(held.element));
    if (inside && page.hears(held.element, "onPress")) page.call(held.element, "onPress", withoutPointer(held.element));
  };

  return {
    touches, down, move, up, click, keyEnd,
    presses: (focus: PageElement) => !!focus.$page && !focus.$page.disabled && !isField(focus) && focus.tabIndex >= 0 && page.hears(focus, "onPress"),
    pressKey(event: PageEvent, element: PageElement) {
      key = { element };
      if (page.hears(element, "onPressDown")) page.call(element, "onPressDown", withoutPointer(element));
      if (event.key === "Enter") keyEnd(true);
    },
    keyHeld: () => key !== null,
    blocks: () => blocking || [...pointers.values()].some(({ drag, scrolls, pan }) => (!!drag && !scrolls) || !!pan?.started),
    dragging: () => [...pointers.values()].some(({ drag }) => !!drag),
  };
}
