import { CONTEXT_ZONE_DEFAULT_WIDTH } from "@/lib/workspace/zones";
import type { ContextZone } from "@/lib/workspace/zones";
import { clampContextEditorTreeWidth } from "@/stores/useUIStore";
import { scaled } from "./root-size";

export type ContextZoneSizing = {
  vertical: boolean;
  treeWidth: number | null;
  expanded: boolean;
  size?: number;
  available?: number;
  expandedChatSize?: number;
};

const CLOSED_ZONE_SIZE = { left: 0, right: 6, bottom: 8 } as const satisfies Record<ContextZone, number>;

export const closedZoneSize = (zone: ContextZone): number => scaled(CLOSED_ZONE_SIZE[zone]);

const minimum = (vertical: boolean) => vertical ? 160 : 320;
const chatMinimum = (vertical: boolean) => vertical ? 200 : 320;

export function clampContextZoneSize(value: number, vertical: boolean, available?: number): number {
  const maximum = available === undefined ? Infinity : Math.max(minimum(vertical), available - chatMinimum(vertical));
  return Math.min(maximum, Math.max(minimum(vertical), Math.round(value)));
}

export const draggedTreeWidth = (value: number, available = Infinity): number =>
  Math.min(clampContextEditorTreeWidth(value), Math.max(1, available));

export function contextZoneSize(input: ContextZoneSizing): number {
  const { vertical, treeWidth, expanded, available } = input;
  if (treeWidth !== null) return treeWidth;
  if (expanded && available !== undefined) {
    return Math.max(minimum(vertical), available - Math.max(chatMinimum(vertical), input.expandedChatSize ?? chatMinimum(vertical)));
  }
  const fallback = vertical ? 320 : CONTEXT_ZONE_DEFAULT_WIDTH;
  const suggested = input.size ?? fallback;
  return clampContextZoneSize(Number.isFinite(suggested) ? suggested : fallback, vertical, available);
}

export const expandedChatSizeOf = (zone: "left" | "right" | "bottom", manual: number | undefined, sidebarWidth: number): number =>
  Math.max(chatMinimum(zone === "bottom"), manual ?? (zone === "bottom" ? chatMinimum(true) : sidebarWidth));
