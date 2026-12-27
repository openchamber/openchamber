import type { PageRect } from "./dom";

export type Side = "top" | "bottom" | "left" | "right";
export type Lines = "start" | "center" | "end";
export type SideRoom = "flip" | "shift" | "none";
export type Extent = { width: number; height: number };
export type Inset = { top: number; right: number; bottom: number; left: number };

export type Placing = {
  placement?: Side;
  align?: Lines;
  offset?: number;
  alignOffset?: number;
  anchorInset?: number;
  collisionSide?: SideRoom;
  collisionAlign?: "flip";
};

export type Placed = { left: number; top: number; placement: Side; align: Lines; available: Extent };

const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;

export const beside = (side: Side): boolean => side === "left" || side === "right";

const kept = (at: number, from: number, to: number, length: number) => Math.max(from, Math.min(at, to - length));

export function originOf(side: Side, lines: Lines, rtl: boolean): string {
  if (beside(side)) return `${OPPOSITE[side]} ${lines === "center" ? "center" : lines === "start" ? "top" : "bottom"}`;
  return `${lines === "center" ? "center" : (lines === "start") === rtl ? "right" : "left"} ${OPPOSITE[side]}`;
}

export function inset(area: PageRect, by: Inset): PageRect {
  return {
    left: area.left + by.left,
    top: area.top + by.top,
    width: Math.max(0, area.width - by.left - by.right),
    height: Math.max(0, area.height - by.top - by.bottom),
  };
}

export function overlap(area: PageRect, boundary: PageRect): PageRect {
  const left = Math.max(area.left, boundary.left);
  const top = Math.max(area.top, boundary.top);
  const right = Math.min(area.left + area.width, boundary.left + boundary.width);
  const bottom = Math.min(area.top + area.height, boundary.top + boundary.height);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

function pointIn(box: PageRect, by: number, rtl: boolean): PageRect {
  return { ...box, left: rtl ? box.left + box.width - by : box.left + by, width: 0 };
}

export function place(box: PageRect, size: Extent, area: PageRect, options: Placing, rtl: boolean): Placed {
  const { placement: asked = "bottom", align = "center", offset = 0, alignOffset = 0, collisionSide = "flip", anchorInset } = options;
  const anchor = anchorInset === undefined || beside(asked) ? box : pointIn(box, anchorInset, rtl);
  const right = anchor.left + anchor.width;
  const bottom = anchor.top + anchor.height;
  const areaRight = area.left + area.width;
  const areaBottom = area.top + area.height;
  const room = {
    top: anchor.top - offset - area.top,
    bottom: areaBottom - bottom - offset,
    left: anchor.left - offset - area.left,
    right: areaRight - right - offset,
  };
  const needs = beside(asked) ? size.width : size.height;
  const other = OPPOSITE[asked];
  const flips = collisionSide === "flip" && room[asked] < needs && (room[other] >= needs || room[other] > room[asked]);
  const side = flips ? other : asked;
  const across = beside(side);
  const mirrored = rtl && !across;
  const first = mirrored ? "end" : "start";
  const [from, to, length, low, high] = across
    ? [anchor.top, bottom, size.height, area.top, areaBottom]
    : [anchor.left, right, size.width, area.left, areaRight];
  const lined = (lines: Lines) => {
    const along = (lines === "end" ? -alignOffset : alignOffset) * (mirrored ? -1 : 1);
    return (lines === "center" ? (from + to - length) / 2 : lines === first ? from : to - length) + along;
  };
  const outside = (at: number) => Math.max(0, low - at) + Math.max(0, at + length - high);
  const turned = align === "start" ? "end" : "start";
  const turns = options.collisionAlign === "flip" && align !== "center" && outside(lined(turned)) < outside(lined(align));
  const lines = turns ? turned : align;
  const along = kept(lined(lines), low, high, length);
  let left = across
    ? side === "left" ? anchor.left - offset - size.width : right + offset
    : along;
  let top = across
    ? along
    : side === "top" ? anchor.top - offset - size.height : bottom + offset;
  if (collisionSide !== "none") {
    if (across) left = kept(left, area.left, areaRight, size.width);
    else top = kept(top, area.top, areaBottom, size.height);
  }
  const free = collisionSide === "shift" ? (across ? area.width : area.height) : Math.max(0, room[side]);
  return {
    left,
    top,
    placement: side,
    align: lines,
    available: across ? { width: free, height: area.height } : { width: area.width, height: free },
  };
}
