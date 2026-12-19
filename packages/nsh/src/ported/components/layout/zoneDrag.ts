import { create } from "zustand";

import type { IconName } from "@/components/icon/icons";
import type { ContextPanelMode } from "@/lib/surfaces/modes";
import {
  computeCenterDropTargets, computeZoneDropFrames, computeZoneDropTargets, hitTestZoneDropTargets,
  type ZoneDropTargets, type ZonePoint, type ZoneRect,
} from "@/lib/workspace/zoneDropTargets";
import { shownContextModes, type ContextZone } from "@/lib/workspace/zones";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

type DraggedSurface = {
  mode: ContextPanelMode;
  label: string;
  icon?: IconName;
  iconSrc?: string;
  from: ContextZone;
};
type ActiveZoneDrag = DraggedSurface & { targets: ZoneDropTargets; frames: ZoneDropTargets };
type ZoneDragLayout = {
  row: ZoneRect | null;
  chatColumn: ZoneRect | null;
  bottomZone: ZoneRect | null;
  openZoneCards: Record<ContextZone, ZoneRect | null>;
  centre: boolean;
  rtl: boolean;
};

export const useZoneDragStore = create<{ drag: ActiveZoneDrag | null; hovered: ContextZone | null }>(
  () => ({ drag: null, hovered: null }),
);

function visibleRect(rect: ZoneRect | null): ZoneRect | null {
  return rect && rect.width > 0 && rect.height > 0 ? rect : null;
}

export function beginZoneDrag(drag: DraggedSurface, layout: ZoneDragLayout): boolean {
  const row = visibleRect(layout.row);
  const chatColumn = visibleRect(layout.chatColumn);
  if (!row || !chatColumn) return false;
  const cards = {
    left: visibleRect(layout.openZoneCards.left),
    right: visibleRect(layout.openZoneCards.right),
    bottom: visibleRect(layout.openZoneCards.bottom),
  };
  const measured = layout.centre
    ? computeCenterDropTargets(row, chatColumn)
    : computeZoneDropTargets(row, chatColumn, {
      left: Boolean(layout.rtl ? cards.right : cards.left),
      right: Boolean(layout.rtl ? cards.left : cards.right),
    }, visibleRect(layout.bottomZone));
  const targets = layout.rtl ? { ...measured, left: measured.right, right: measured.left } : measured;
  const frames = computeZoneDropFrames(targets, cards);
  useZoneDragStore.setState({ drag: { ...drag, targets, frames }, hovered: null });
  return true;
}

export function updateZoneDrag(point: ZonePoint): void {
  const { drag, hovered } = useZoneDragStore.getState();
  if (!drag) return;
  const next = hitTestZoneDropTargets(drag.targets, point);
  if (next !== hovered) useZoneDragStore.setState({ hovered: next });
}

export function cancelZoneDrag(): void {
  if (useZoneDragStore.getState().drag) useZoneDragStore.setState({ drag: null, hovered: null });
}

export function finishZoneDrag(directory: string | null | undefined): boolean {
  const { drag, hovered } = useZoneDragStore.getState();
  cancelZoneDrag();
  if (!drag || !hovered) return false;
  const ui = useUIStore.getState();
  if (hovered !== drag.from) ui.moveContextSurfaceToZone(drag.mode, hovered);
  const directoryKey = directory ? normalizeContextPanelDirectoryKey(directory) : "";
  if (directoryKey) {
    const after = useUIStore.getState();
    if (!shownContextModes(after.contextPanelByDirectory[directoryKey], after.contextSurfaceZones).has(drag.mode)) {
      after.openContextSurface(directoryKey, drag.mode);
    }
  }
  return true;
}

export type ZoneDragGesture = {
  move: (point: ZonePoint) => void;
  finish: (directory: string | null | undefined) => boolean;
  cancel: () => void;
};

export function startZoneDragGesture(
  drag: DraggedSurface,
  isOutside: (point: ZonePoint) => boolean,
  readLayout: () => ZoneDragLayout,
): ZoneDragGesture {
  let active = false;
  let stopped = false;
  return {
    move(point) {
      if (stopped) return;
      if (isOutside(point)) {
        if (!active) active = beginZoneDrag(drag, readLayout());
        if (active) updateZoneDrag(point);
      } else if (active) {
        cancelZoneDrag();
        active = false;
      }
    },
    finish(directory) {
      if (stopped) return false;
      stopped = true;
      if (!active) return false;
      finishZoneDrag(directory);
      return true;
    },
    cancel() {
      if (stopped) return;
      stopped = true;
      if (active) cancelZoneDrag();
    },
  };
}
