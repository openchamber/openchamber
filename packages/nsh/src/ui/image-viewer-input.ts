import { cleanup, effect } from "nsh";
import type { GestureResponderEvent, PinchEvent, Point, PointerType, TouchPoint, WheelEvent } from "nsh";

export type ImageViewerInput = {
  open: () => boolean;
  ignores: () => boolean;
  wheelZoom: (factor: number, at: Point) => void;
  wheelPan: (dx: number, dy: number) => void;
  wheelEnd: () => void;
  pinchStart: (at: Point) => void;
  pinchMove: (ratio: number, at: Point) => void;
  pinchEnd: () => void;
  dragStart: (afterPinch: boolean) => boolean;
  dragMove: (delta: Point) => void;
  dragEnd: (delta: Point, velocity: Point, cancelled: boolean) => void;
  tap: () => void;
  doubleTap: (at: Point) => void;
};

type Sample = Point & { time: number };

type DragTrack = {
  pointer: PointerType;
  id: number;
  start: Sample;
  samples: Sample[];
  accepted: boolean | null;
  afterPinch: boolean;
};

const DRAG_SLOP = 6;
const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_DISTANCE = 32;
const WHEEL_QUIET_MS = 160;
const WHEEL_LINE_PIXELS = 16;
const WHEEL_MAX_ZOOM_DELTA = 30;
const VELOCITY_WINDOW_MS = 90;
const MAX_SAMPLES = 12;

const sampleOf = (touch: TouchPoint): Sample => ({ x: touch.pageX, y: touch.pageY, time: touch.timestamp });
const distance = (a: TouchPoint, b: TouchPoint) => Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
const midpoint = (a: TouchPoint, b: TouchPoint): Point => ({ x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2 });

const velocityOf = (samples: readonly Sample[]): Point => {
  const last = samples.at(-1);
  const first = last && samples.find((sample) => last.time - sample.time <= VELOCITY_WINDOW_MS);
  const elapsed = last && first ? last.time - first.time : 0;
  return last && first && elapsed > 0 ? { x: (last.x - first.x) / elapsed, y: (last.y - first.y) / elapsed } : { x: 0, y: 0 };
};

export function imageViewerInput(input: ImageViewerInput) {
  let drag: DragTrack | null = null;
  let pinchDistance: number | null = null;
  let touching = 0;
  let touchpadRatio: number | null = null;
  let lastTap: Sample | null = null;
  let tapTimer: ReturnType<typeof setTimeout> | undefined;
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;
  const reset = () => {
    clearTimeout(tapTimer);
    clearTimeout(wheelTimer);
    drag = null;
    pinchDistance = null;
    touching = 0;
    touchpadRatio = null;
    lastTap = null;
  };
  cleanup(reset);
  effect(() => {
    if (!input.open()) reset();
  });

  const track = (touch: TouchPoint, afterPinch: boolean): DragTrack => {
    const start = sampleOf(touch);
    return { pointer: touch.pointerType, id: touch.identifier, start, samples: [start], accepted: null, afterPinch };
  };

  const reportTap = (at: Sample, pointer: PointerType) => {
    const double = lastTap !== null && at.time - lastTap.time <= DOUBLE_TAP_MS && Math.hypot(at.x - lastTap.x, at.y - lastTap.y) <= DOUBLE_TAP_DISTANCE;
    clearTimeout(tapTimer);
    if (pointer === "mouse") input.tap();
    if (double) {
      lastTap = null;
      input.doubleTap(at);
      return;
    }
    lastTap = at;
    if (pointer !== "mouse") tapTimer = setTimeout(() => input.tap(), DOUBLE_TAP_MS);
  };

  const finishDrag = (current: DragTrack, at: Sample, cancelled: boolean) => {
    drag = null;
    if (current.accepted) {
      const delta = { x: at.x - current.start.x, y: at.y - current.start.y };
      input.dragEnd(delta, cancelled ? { x: 0, y: 0 } : velocityOf(current.samples), cancelled);
    } else if (current.accepted === null && !cancelled && !current.afterPinch) {
      reportTap(at, current.pointer);
    }
  };

  const onTouchStart = ({ touches }: GestureResponderEvent) => {
    touching = touches.length;
    const [first, second] = touches;
    if (!first || input.ignores()) return;
    if (!second) {
      drag = track(first, false);
      return;
    }
    if (touches.length > 2) return;
    if (drag) finishDrag(drag, drag.samples.at(-1) ?? drag.start, true);
    clearTimeout(tapTimer);
    lastTap = null;
    pinchDistance = distance(first, second);
    input.pinchStart(midpoint(first, second));
  };

  const onTouchMove = ({ touches }: GestureResponderEvent) => {
    const [first, second] = touches;
    if (pinchDistance !== null && first && second) {
      if (pinchDistance > 0) input.pinchMove(distance(first, second) / pinchDistance, midpoint(first, second));
      return;
    }
    const current = drag;
    const touch = current && touches.find(({ identifier }) => identifier === current.id);
    if (!current || !touch) return;
    const at = sampleOf(touch);
    current.samples.push(at);
    if (current.samples.length > MAX_SAMPLES) current.samples.shift();
    const delta = { x: at.x - current.start.x, y: at.y - current.start.y };
    if (current.accepted === null) {
      if (Math.hypot(delta.x, delta.y) < DRAG_SLOP) return;
      current.accepted = input.dragStart(current.afterPinch);
    }
    if (current.accepted) input.dragMove(delta);
  };

  const endTouch = ({ touches, changedTouches }: GestureResponderEvent, cancelled: boolean) => {
    const remaining = touches.filter(({ identifier }) => !changedTouches.some((changed) => changed.identifier === identifier));
    touching = remaining.length;
    if (pinchDistance !== null) {
      if (remaining.length > 1) return;
      pinchDistance = null;
      input.pinchEnd();
      if (remaining[0] && !cancelled) drag = track(remaining[0], true);
      return;
    }
    const current = drag;
    const touch = current && changedTouches.find(({ identifier }) => identifier === current.id);
    if (current && touch) finishDrag(current, sampleOf(touch), cancelled);
  };

  const onWheel = ({ delta, deltaMode, modifiers, pagePosition }: WheelEvent) => {
    const unit = deltaMode === "lines" ? WHEEL_LINE_PIXELS : 1;
    if (modifiers.control || modifiers.platform) {
      const capped = Math.max(-WHEEL_MAX_ZOOM_DELTA, Math.min(WHEEL_MAX_ZOOM_DELTA, delta.y * unit));
      input.wheelZoom(Math.exp(-capped / 100), pagePosition);
    } else {
      input.wheelPan(delta.x * unit, delta.y * unit);
    }
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => input.wheelEnd(), WHEEL_QUIET_MS);
  };

  const onPinch = ({ phase, delta, pagePosition }: PinchEvent) => {
    if (phase === "start" || touchpadRatio === null) {
      if (touching > 0) return;
      touchpadRatio = 1;
      input.pinchStart(pagePosition);
    }
    touchpadRatio *= 1 + delta;
    input.pinchMove(touchpadRatio, pagePosition);
    if (phase !== "end") return;
    touchpadRatio = null;
    input.pinchEnd();
  };

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd: (event: GestureResponderEvent) => endTouch(event, false),
    onTouchCancel: (event: GestureResponderEvent) => endTouch(event, true),
    onWheel,
    onPinch,
  };
}
