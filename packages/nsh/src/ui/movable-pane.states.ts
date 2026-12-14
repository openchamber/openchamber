import type { ContextZone } from "@/lib/workspace/zones";

export type MovablePaneState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  zone: ContextZone;
  content: "draft" | "title" | "instructions" | "file" | "empty";
};

export const movablePaneStates: readonly MovablePaneState[] = [
  { id: "movable-pane-base", width: 448, direction: "ltr", zone: "right", content: "draft" },
  { id: "movable-pane-left", width: 448, direction: "ltr", zone: "left", content: "title" },
  { id: "movable-pane-bottom", width: 448, direction: "ltr", zone: "bottom", content: "instructions" },
  { id: "movable-pane-narrow", width: 160, direction: "ltr", zone: "right", content: "title" },
  { id: "movable-pane-rtl", width: 448, direction: "rtl", zone: "right", content: "file" },
  { id: "movable-pane-empty", width: 448, direction: "ltr", zone: "bottom", content: "empty" },
];

export const paneZones = ["left", "right", "bottom"] as const;
export const frameInset = 16;
export const framesTop = 56;
export const frameGap = 8;
export const paneHeight = 36;
export const frameHeight = 2 * paneHeight;
export const fixtureWidth = 480;
export const fixtureHeight = framesTop + (frameHeight + frameGap) * movablePaneStates.length + frameInset - frameGap;
export const rtlFileName = "ملاحظات.md";

export function frameTop(index: number) {
  return framesTop + index * (frameHeight + frameGap);
}

export function zonePlacement(zone: ContextZone) {
  return {
    column: zone === "right" ? 0.5 : 0,
    span: zone === "bottom" ? 1 : 0.5,
    top: zone === "bottom" ? paneHeight : 0,
  };
}

export function nextZone(zone: ContextZone): ContextZone {
  return zone === "right" ? "left" : zone === "left" ? "bottom" : "right";
}
