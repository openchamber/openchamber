import type { GuestSurfaceDocking } from "@/lib/guests/surfaces";
import type { InstalledGuest } from "@/lib/guests/types";

export type GuestPanelContentState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  sharedSurface: boolean;
  docking: GuestSurfaceDocking | null;
  surfaceMounted: boolean;
  panelOpen?: boolean;
  guestPresent?: boolean;
};

export const GUEST_PANEL_MODE = "plugin:fixture-guest" as const;
export const GUEST_MISSING_MODE = "plugin:missing-fixture-guest" as const;
export const guestPanelGuest: InstalledGuest = {
  id: "fixture-guest",
  name: "Illustration preview",
  icon: "",
  enabled: false,
  capabilities: { requested: [], granted: [] },
  service: { runtime: "host", surface: true, granted: true },
};

export const guestPanelContentStates: readonly GuestPanelContentState[] = [
  { id: "guest-dock-top", width: 480, height: 320, direction: "ltr", sharedSurface: true, docking: { dock: "top", size: 120 }, surfaceMounted: true, guestPresent: true },
  { id: "guest-dock-bottom", width: 480, height: 320, direction: "ltr", sharedSurface: true, docking: { dock: "bottom", size: 10 }, surfaceMounted: false, panelOpen: false },
  { id: "guest-dock-left", width: 480, height: 320, direction: "ltr", sharedSurface: true, docking: { dock: "left", size: 160 }, surfaceMounted: true, guestPresent: true },
  { id: "guest-dock-right-rtl", width: 240, height: 320, direction: "rtl", sharedSurface: true, docking: { dock: "right", size: 400 }, surfaceMounted: true, guestPresent: true },
  { id: "guest-private", width: 480, height: 140, direction: "ltr", sharedSurface: false, docking: null, surfaceMounted: false },
  { id: "guest-private-with-dock", width: 240, height: 140, direction: "rtl", sharedSurface: false, docking: { dock: "bottom", size: 120 }, surfaceMounted: true, panelOpen: false },
  { id: "guest-shared", width: 480, height: 140, direction: "ltr", sharedSurface: true, docking: null, surfaceMounted: true, guestPresent: true },
  { id: "guest-unmounted", width: 480, height: 140, direction: "ltr", sharedSurface: true, docking: null, surfaceMounted: false },
];
