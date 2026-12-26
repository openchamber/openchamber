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
  collisionSide?: SideRoom;
};

export type Placed = { left: number; top: number; placement: Side; available: Extent };

const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;

export const beside = (side: Side): boolean => side === "left" || side === "right";

const kept = (at: number, from: number, to: number, length: number) => Math.max(from, Math.min(at, to - length));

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

export function place(anchor: PageRect, size: Extent, area: PageRect, options: Placing, rtl: boolean): Placed {
  const { placement: asked = "bottom", align = "center", offset = 0, alignOffset = 0, collisionSide = "flip" } = options;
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
  const lined = (from: number, to: number, length: number) =>
    align === "center" ? (from + to - length) / 2 : align === first ? from : to - length;
  const along = (align === "end" ? -alignOffset : alignOffset) * (mirrored ? -1 : 1);
  let left = across
    ? side === "left" ? anchor.left - offset - size.width : right + offset
    : kept(lined(anchor.left, right, size.width) + along, area.left, areaRight, size.width);
  let top = across
    ? kept(lined(anchor.top, bottom, size.height) + along, area.top, areaBottom, size.height)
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
    available: across ? { width: free, height: area.height } : { width: area.width, height: free },
  };
}
