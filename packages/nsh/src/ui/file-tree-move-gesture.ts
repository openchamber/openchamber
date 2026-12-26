import { cleanup, untracked } from "nsh";
import type { GestureResponderEvent, ResponderGestureState } from "nsh";

import type { FileTreeEntry } from "@/components/layout/fileTreeMoveDrag";

import { placeMentionZones, takesFileMentions, type FileMentionZone, type Measurable, type PlacedMentionZone } from "./file-mention-drag";
import type { createFileTreeDrop } from "./file-tree-drop";

type Drop = Pick<ReturnType<typeof createFileTreeDrop>, "canMove" | "onMoveDragChange" | "onMoveDrop" | "moveTargetFor" | "setMoveDropTarget"> & {
  mentionPath: (path: string) => string;
};
type Box = { entry: FileTreeEntry; top: number; bottom: number };
type Area = { left: number; top: number; right: number; bottom: number };

// React's click slop: a pointer that moves less than this stays a click on the row.
const DRAG_SLOP = 8;

/**
 * Moving a file or folder by dragging its row inside the tree, or mentioning it by dragging the row
 * onto a message field, as React's HTML5 drag does it.
 * NSH has no drag between views, so the row that is pressed keeps the pointer and the tree's
 * rows are measured when the drag starts, when the tree scrolls, and before the release lands. A finger keeps scrolling: moves are pointer-only,
 * as React disables them on touch-only devices.
 */
export function createFileTreeMoveGesture(drop: Drop) {
  const rows = new Map<string, { entry: FileTreeEntry; view: () => Measurable | undefined }>();
  let tree: Measurable | undefined;
  let drag: { source: FileTreeEntry; boxes: Box[]; area: Area | null; target: string | null; zones: PlacedMentionZone[]; mention: FileMentionZone | null; token: number } | null = null;
  let token = 0;

  const end = (commit: boolean) => {
    const current = drag;
    drag = null;
    token += 1;
    if (!current) return;
    current.mention?.setOver(false);
    if (commit && current.mention) current.mention.drop(drop.mentionPath(current.source.path));
    else if (commit && current.target) drop.onMoveDrop(current.source, current.target);
    drop.setMoveDropTarget(null);
    drop.onMoveDragChange(null);
  };

  const measureRows = async (state: NonNullable<typeof drag>) => {
    const entries = [...rows.values()];
    const [zones, area, ...measured] = await Promise.all([placeMentionZones(), tree?.measure() ?? null, ...entries.map((row) => row.view()?.measure() ?? null)]);
    if (drag !== state || state.token !== token) return;
    state.zones = zones;
    state.area = area ? {
      left: area.pagePosition.x,
      top: area.pagePosition.y,
      right: area.pagePosition.x + area.bounds.size.width,
      bottom: area.pagePosition.y + area.bounds.size.height,
    } : null;
    state.boxes = measured.flatMap((box, index) => box
      ? [{ entry: entries[index].entry, top: box.pagePosition.y, bottom: box.pagePosition.y + box.bounds.size.height }]
      : []);
  };

  const track = (event: { pageX: number; pageY: number }) => {
    const state = drag;
    if (!state?.area) return;
    const { pageX, pageY } = event;
    const inTree = pageX >= state.area.left && pageX <= state.area.right && pageY >= state.area.top && pageY <= state.area.bottom;
    const over = inTree ? state.boxes.find((box) => pageY >= box.top && pageY < box.bottom)?.entry ?? null : undefined;
    const mention = inTree ? null : state.zones.find((zone) => pageX >= zone.left && pageX <= zone.right && pageY >= zone.top && pageY <= zone.bottom)?.zone ?? null;
    if (mention !== state.mention) {
      state.mention?.setOver(false);
      mention?.setOver(true);
      state.mention = mention;
    }
    state.target = over === undefined || !untracked(() => drop.canMove) ? null : drop.moveTargetFor(state.source, over);
    drop.setMoveDropTarget(state.target);
  };

  // The wheel scrolls the tree under a held pointer, so cached rows go stale: measure again
  // on scroll, and always once more before a release picks its target.
  const remeasure = () => {
    if (drag) void measureRows(drag);
  };

  const release = async (event: { pageX: number; pageY: number }) => {
    const state = drag;
    if (!state) return;
    const point = { pageX: event.pageX, pageY: event.pageY };
    await measureRows(state);
    if (drag !== state) return;
    track(point);
    end(true);
  };

  cleanup(() => end(false));

  return {
    /** The tree's scroll area: a release outside it cancels the move. */
    treeRef: (view: Measurable) => {
      tree = view;
    },
    /** The tree's `onScroll`: rows moved under the pointer. */
    treeScrolled: remeasure,
    /** Props for a row's outer view, called while the row renders; `view` is that view, measured when a drag starts. */
    row(entry: FileTreeEntry, view: () => Measurable | undefined) {
      rows.set(entry.path, { entry, view });
      cleanup(() => {
        if (rows.get(entry.path)?.view === view) rows.delete(entry.path);
      });
      return {
        onMoveShouldSetResponderCapture: (event: GestureResponderEvent, gesture: ResponderGestureState) =>
          event.pointerType !== "touch" && Math.hypot(gesture.dx, gesture.dy) > DRAG_SLOP && (untracked(() => drop.canMove) || takesFileMentions()),
        onResponderGrant: () => {
          end(false);
          drop.onMoveDragChange(entry);
          const state: NonNullable<typeof drag> = { source: entry, boxes: [], area: null, target: null, zones: [], mention: null, token };
          drag = state;
          void measureRows(state);
          return true;
        },
        onResponderMove: track,
        onResponderRelease: (event: { pageX: number; pageY: number }) => void release(event),
        onResponderTerminate: () => end(false),
        onResponderTerminationRequest: () => drag === null,
      };
    },
  };
}
