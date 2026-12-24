import { computed, context, signal } from "nsh";
import type { Point, ViewRef } from "nsh";

import { CONTEXT_ZONES } from "@/lib/workspace/zones";
import type { ContextZone } from "@/lib/workspace/zones";

import { direction } from "../lib/i18n";
import { startZoneDragGesture, useZoneDragStore } from "../ported/components/layout/zoneDrag";
import { select } from "../state/bind";
import type { ZoneDropOverlayProps } from "./zone-drop-overlay";

type Layout = ReturnType<Parameters<typeof startZoneDragGesture>[2]>;
type OutsideTest = (point: Point) => boolean;
type DraggedSurface = Parameters<typeof startZoneDragGesture>[0];

type ZoneCards = { [zone in ContextZone]: ViewRef | null };

const rectOf = async (ref: ViewRef | null) => {
  const frame = await ref?.measure();
  return frame ? { left: frame.pagePosition.x, top: frame.pagePosition.y, width: frame.bounds.size.width, height: frame.bounds.size.height } : null;
};

export type ZoneDragHandle = {
  move: (point: Point) => void;
  finish: (directory: string | null | undefined) => Promise<boolean>;
  cancel: () => void;
};

export type ZoneDragSurface = {
  setRow: (ref: ViewRef | null) => void;
  setChat: (ref: ViewRef | null) => void;
  setBottomZone: (ref: ViewRef | null) => void;
  setCard: (zone: ContextZone, ref: ViewRef | null) => void;
  start: (dragged: DraggedSurface, isOutside: OutsideTest | Promise<OutsideTest>) => ZoneDragHandle;
  overlay: Readonly<Pick<ZoneDropOverlayProps, "drag" | "hovered" | "pointer">>;
};

export function createZoneDragSurface(options: { centre: boolean; layoutDirection?: "ltr" | "rtl" }): ZoneDragSurface {
  let row: ViewRef | null = null;
  let chat: ViewRef | null = null;
  let bottomZone: ViewRef | null = null;
  const cards: ZoneCards = { left: null, right: null, bottom: null };
  const pointer = signal<Point | null>(null);
  const held = computed(() => pointer() !== null);
  const drag = select(useZoneDragStore, (state) => state.drag);
  const hovered = select(useZoneDragStore, (state) => state.hovered);

  const measure = async (): Promise<Layout> => {
    const [rowRect, chatRect, bottomRect, ...cardRects] = await Promise.all([rectOf(row), rectOf(chat), rectOf(bottomZone), ...CONTEXT_ZONES.map((zone) => rectOf(cards[zone]))]);
    const openZoneCards: Layout["openZoneCards"] = { left: null, right: null, bottom: null };
    CONTEXT_ZONES.forEach((zone, index) => { openZoneCards[zone] = cardRects[index]; });
    return { row: rowRect, chatColumn: chatRect, bottomZone: openZoneCards.bottom && bottomRect, openZoneCards, centre: options.centre, rtl: (options.layoutDirection ?? direction()) === "rtl" };
  };

  return {
    setRow: (ref) => { row = ref; },
    setChat: (ref) => { chat = ref; },
    setBottomZone: (ref) => { bottomZone = ref; },
    setCard: (zone, ref) => { cards[zone] = ref; },
    start(dragged, isOutside) {
      let layout: Layout = { row: null, chatColumn: null, bottomZone: null, openZoneCards: { left: null, right: null, bottom: null }, centre: options.centre, rtl: false };
      let outside: OutsideTest = () => false;
      const gesture = startZoneDragGesture(dragged, (point) => outside(point), () => layout);
      let last: Point | null = null;
      const ready = Promise.all([measure(), isOutside]).then(([measured, test]) => {
        layout = measured;
        outside = test;
        if (last) gesture.move(last);
      });
      return {
        move(point) {
          last = point;
          pointer.set(point);
          gesture.move(point);
        },
        async finish(directory) {
          pointer.set(null);
          await ready;
          return gesture.finish(directory);
        },
        cancel() {
          pointer.set(null);
          gesture.cancel();
        },
      };
    },
    overlay: {
      get drag() { return held() ? drag() : null; },
      get hovered() { return hovered(); },
      get pointer() { return pointer(); },
    },
  };
}

export const ZoneDragContext = context<ZoneDragSurface | null>(null);

export type TabDragOut = { move: (point: Point) => void; finish: () => boolean | Promise<boolean>; cancel: () => void };
export const TabDragOutContext = context<((isOutside: (point: Point) => boolean) => TabDragOut | null) | null>(null);
