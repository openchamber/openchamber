import type { ContextZone } from "@/lib/workspace/zones";

import type { ZoneDrag, ZoneRect } from "./zone-drop-overlay";

export type ZoneDropOverlayFixtureState = {
  id: string;
  frame: { width: number; height: number };
  locale: "en" | "ar";
  drag: ZoneDrag | null;
  labelKey?: "contextPanel.mode.files";
  hovered: ContextZone | null;
  inContextWindow?: boolean;
  passThrough?: boolean;
};

const FRAME = { width: 1280, height: 800 };
const NARROW = { width: 640, height: 480 };
const EMPTY = { left: 0, top: 0, width: 0, height: 0 };
const GUEST_ICON = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%3E%3Cpath%20d='M12%202L22%2012L12%2022L2%2012Z'/%3E%3C/svg%3E";

const rects = ({ width, height }: typeof FRAME) => ({
  left: { left: 16, top: 16, width: 240, height: height - 32 },
  right: { left: width - 256, top: 16, width: 240, height: height - 32 },
  bottom: { left: 272, top: height - 216, width: width - 544, height: 200 },
}) satisfies Record<ContextZone, ZoneRect>;

const drag = (frame = FRAME): ZoneDrag => ({
  mode: "file",
  label: "",
  from: "right",
  targets: rects(frame),
  frames: rects(frame),
});

const base = { frame: FRAME, locale: "en", drag: drag(), labelKey: "contextPanel.mode.files", hovered: "left" } as const;
const mainRects = rects(FRAME);
const rtl = { ...mainRects, left: mainRects.right, right: mainRects.left };
const guest = { ...drag(), mode: "plugin:diagram", label: "Diagram" } as const;

export const zoneDropProbe = {
  style: { left: 32, top: 32, width: 80, height: 32 },
  labelKey: "dialog.common.actions.close",
  markerStyle: { left: 280, top: 32, width: 12, height: 12 },
} as const;

export const zoneDropOverlayStates: readonly ZoneDropOverlayFixtureState[] = [
  { ...base, id: "zone-drop-overlay" },
  { ...base, id: "zone-drop-overlay-bottom", hovered: "bottom" },
  { ...base, id: "zone-drop-overlay-none", hovered: null },
  { ...base, id: "zone-drop-overlay-no-drag", drag: null, hovered: null },
  {
    ...base, id: "zone-drop-overlay-hidden-zone", hovered: "right",
    drag: { ...drag(), frames: { ...mainRects, bottom: { ...mainRects.bottom, height: 0 } } },
  },
  { ...base, id: "zone-drop-overlay-context-window", hovered: "bottom", inContextWindow: true },
  {
    ...base, id: "zone-drop-overlay-hidden-plate", inContextWindow: true,
    drag: { ...drag(), targets: { ...mainRects, right: EMPTY } },
  },
  { ...base, id: "zone-drop-overlay-no-icon", drag: guest, labelKey: undefined },
  { ...base, id: "zone-drop-overlay-explicit-icon", drag: { ...guest, mode: "file", icon: "terminal-box" }, labelKey: undefined },
  { ...base, id: "zone-drop-overlay-guest-icon", drag: { ...guest, icon: "terminal-box", iconSrc: GUEST_ICON }, labelKey: undefined },
  {
    ...base, id: "zone-drop-overlay-long", hovered: null, labelKey: undefined,
    drag: { ...drag(), label: "A workspace extension with a long name that stays on the drag chip" },
  },
  { ...base, id: "zone-drop-overlay-narrow", frame: NARROW, drag: drag(NARROW), hovered: "right" },
  { ...base, id: "zone-drop-overlay-rtl", locale: "ar", drag: { ...drag(), targets: rtl, frames: rtl } },
  { ...base, id: "zone-drop-overlay-pass-through", passThrough: true },
];

export function zoneDropOverlayState(unit: string | undefined) {
  return zoneDropOverlayStates.find(({ id }) => id === unit) ?? zoneDropOverlayStates[0];
}
