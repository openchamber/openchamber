import { CONTEXT_ZONE_DEFAULT_WIDTH } from "@/lib/workspace/zones";
import { clampContextEditorTreeWidth } from "@/stores/useUIStore";

export type ContextZoneSizing = {
  vertical: boolean;
  treeWidth: number | null;
  expanded: boolean;
  size?: number;
  available?: number;
  expandedChatSize?: number;
};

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
