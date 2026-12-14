import type { GuestHostSurface } from "@openchamber/sdk";
import type { InstalledGuest } from "@/lib/guests/types";

export const PLUGIN_PANE_GUESTS: InstalledGuest[] = [
  { id: "fixture-page", name: "Page fixture", icon: "window", entry: "index.html", capabilities: { requested: [], granted: [] } },
  { id: "fixture-error", name: "Error fixture", icon: "window", entry: "index.html", capabilities: { requested: [], granted: [] } },
  { id: "fixture-ready", name: "Ready fixture", icon: "window", entry: "index.html", statusEntry: "status.html", capabilities: { requested: [], granted: [] } },
  { id: "fixture-disabled", name: "Disabled fixture", icon: "window", entry: "index.html", enabled: false, capabilities: { requested: [], granted: [] } },
];

export const PLUGIN_PANE_READY_GRANT = { grant: "fixture-grant", expiresAt: 4102444800000 };

export const PLUGIN_PANE_READY_DOCUMENT = "<!doctype html><html><body></body></html>";

export type PluginPaneState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  guestId: string;
  surface: GuestHostSurface;
  frame: "none" | "error" | "ready";
  guestActive: boolean;
};

export const pluginPaneStates: readonly PluginPaneState[] = [
  { id: "plugin-pane-missing", width: 360, height: 160, direction: "ltr", guestId: "fixture-missing", surface: "panel", frame: "none", guestActive: true },
  { id: "plugin-pane-missing-block", width: 360, height: 120, direction: "ltr", guestId: "fixture-missing", surface: "block", frame: "none", guestActive: true },
  { id: "plugin-pane-loading", width: 360, height: 160, direction: "ltr", guestId: "fixture-page", surface: "page", frame: "none", guestActive: true },
  { id: "plugin-pane-error", width: 360, height: 160, direction: "ltr", guestId: "fixture-error", surface: "panel", frame: "error", guestActive: true },
  { id: "plugin-pane-error-narrow", width: 200, height: 160, direction: "ltr", guestId: "fixture-error", surface: "panel", frame: "error", guestActive: true },
  { id: "plugin-pane-error-rtl", width: 360, height: 160, direction: "rtl", guestId: "fixture-error", surface: "panel", frame: "error", guestActive: true },
  { id: "plugin-pane-disabled", width: 360, height: 160, direction: "ltr", guestId: "fixture-disabled", surface: "panel", frame: "none", guestActive: false },
  { id: "plugin-pane-ready", width: 360, height: 160, direction: "ltr", guestId: "fixture-ready", surface: "panel", frame: "ready", guestActive: true },
  { id: "plugin-pane-ready-status", width: 360, height: 120, direction: "ltr", guestId: "fixture-ready", surface: "status", frame: "ready", guestActive: true },
];
