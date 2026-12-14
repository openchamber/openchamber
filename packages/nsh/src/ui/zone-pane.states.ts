import type { ContextZone } from "@/lib/workspace/zones";

type ZonePaneState = {
  id: string;
  props: {
    zone: ContextZone;
    isOpen: boolean;
    interactive: boolean;
    hidden: boolean;
    active?: boolean;
    className?: string;
    inert?: boolean;
  };
  content?: "empty" | "description" | "rtl" | "guest";
  parentPaused?: boolean;
  startShown?: boolean;
};

const open = { isOpen: true, interactive: true, hidden: false };
const surface = "flex h-10 items-center gap-2 bg-background px-3";
const guestSurface = `${surface} absolute start-0 end-0 top-12`;

export const zonePaneStates: readonly ZonePaneState[] = [
  { id: "zone-pane-open", props: { ...open, zone: "left", className: surface } },
  { id: "zone-pane-opening", props: { ...open, zone: "left", className: surface, interactive: false } },
  { id: "zone-pane-closing", props: { ...open, zone: "left", className: surface, isOpen: false } },
  { id: "zone-pane-inactive", props: { ...open, zone: "left", className: surface, isOpen: false, active: false } },
  { id: "zone-pane-closed", props: { zone: "left", className: surface, isOpen: false, interactive: false, hidden: true } },
  { id: "zone-pane-hidden", props: { ...open, zone: "left", className: surface, hidden: true } },
  { id: "zone-pane-parent-paused", parentPaused: true, props: { ...open, zone: "left", className: surface } },
  { id: "zone-pane-empty", content: "empty", props: { ...open, zone: "left", className: "h-10 bg-background" } },
  { id: "zone-pane-unskinned", props: { ...open, zone: "left" } },
  { id: "zone-pane-narrow", content: "description", props: { ...open, zone: "left", className: "w-36 h-20 bg-muted px-3 py-2" } },
  { id: "zone-pane-rtl", content: "rtl", props: { ...open, zone: "bottom", className: surface } },
  { id: "zone-pane-inert", props: { ...open, zone: "right", className: surface, inert: true } },
  { id: "zone-pane-guest-hidden", content: "guest", startShown: false, props: { ...open, zone: "right", className: `${guestSurface} z-10`, inert: true } },
  { id: "zone-pane-guest-shown", content: "guest", startShown: true, props: { ...open, zone: "right", className: guestSurface, inert: false } },
];

export const zonePaneFrames = [
  { zone: "left", width: 260, direction: "ltr" },
  { zone: "bottom", width: 260, direction: "rtl" },
  { zone: "right", width: 260, direction: "ltr" },
] as const;

export const ZONE_PANE_GUEST_HIDDEN_CLASS = " opacity-0 pointer-events-none";
export const ZONE_PANE_TEXT_CLASS = "text-[14px] leading-[20px] text-start";
export const ZONE_PANE_CONTROL_CLASS = "relative flex h-8 items-center justify-center rounded-md bg-muted px-3";
export const ZONE_PANE_RTL_TITLE = "واجهة مراجعة تغييرات المشروع والملفات المفتوحة";
