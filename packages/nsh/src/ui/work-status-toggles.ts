import type { Bounds, Point, ViewRef } from "nsh";

// The header buttons that toggle the floating panel. A press on one is the button's
// own (it closes the panel), not a press outside, as React's [data-work-status-toggle]:
// closing on its press down would let its press reopen the panel.
const toggles = new Set<ViewRef>();

export function registerWorkStatusToggle(node: ViewRef | null) {
  if (node) toggles.add(node);
}

// The popups the card opens (React's [data-work-status-popup]: a menu or a dialog,
// which NSH shows outside the card's tree): a press in one is not outside the card.
// Each keeps its rect in the root view, from its last layout (a view's measure) or
// placement (a menu's onPosition, its whole popup box), so the check is synchronous
// at the press: a menu item's press closes its menu, and a measure taken after the
// press could find it gone. A popup counts only while it is open (`active`).
type Rect = { x: number; y: number; width: number; height: number };
type PopupRegion = { node: ViewRef | null; rect: Rect | null; active: () => boolean };
const popups = new Set<PopupRegion>();

export function registerWorkStatusPopup(active: () => boolean) {
  const region: PopupRegion = { node: null, rect: null, active };
  popups.add(region);
  const update = () => {
    const node = region.node;
    if (!node) return;
    void node.measure().then((box) => {
      if (!popups.has(region) || region.node !== node) return;
      region.rect = box ? { x: box.pagePosition.x, y: box.pagePosition.y, width: box.bounds.size.width, height: box.bounds.size.height } : null;
    });
  };
  return {
    ref: (node: ViewRef) => {
      region.node = node;
      update();
    },
    update,
    setBounds: (bounds: Bounds | null) => {
      region.rect = bounds ? { x: bounds.origin.x, y: bounds.origin.y, width: bounds.size.width, height: bounds.size.height } : null;
    },
    remove: () => {
      popups.delete(region);
    },
  };
}

const contains = (rect: Rect, point: Point) =>
  point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;

export function pressedWorkStatusPopup(point: Point): boolean {
  for (const region of popups) {
    if (region.rect && region.active() && contains(region.rect, point)) return true;
  }
  return false;
}

export async function pressedWorkStatusToggle(point: Point): Promise<boolean> {
  for (const node of [...toggles]) {
    const box = await node.measure();
    if (!box) {
      toggles.delete(node);
      continue;
    }
    if (contains({ x: box.pagePosition.x, y: box.pagePosition.y, width: box.bounds.size.width, height: box.bounds.size.height }, point)) return true;
  }
  return false;
}
