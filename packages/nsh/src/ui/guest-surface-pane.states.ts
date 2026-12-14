import type { SurfaceControlState } from "@/lib/guests/surface-client";
import type { InstalledGuest } from "@/lib/guests/types";

export type GuestSurfacePaneEndReason = "service-stopped" | "extension-unavailable" | "host-shutdown";

export type GuestSurfacePaneConnection = "pending" | "lost" | "open";

export type GuestSurfacePaneState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  guestId: string;
  guest: { name: string; enabled: boolean } | null;
  connection: GuestSurfacePaneConnection;
  ended?: GuestSurfacePaneEndReason;
  control?: SurfaceControlState;
  frame?: { title?: string; agentActive: boolean };
};

export const GUEST_SURFACE_FRAME = {
  width: 96,
  height: 60,
  mime: "image/png" as const,
  base64:
    "iVBORw0KGgoAAAANSUhEUgAAAGAAAAA8CAIAAAAWtijjAAAAdElEQVR4nO3QMQ0AIADAMPRhCZNIwgEfYUeTCVg65tq6NL4fxAMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAAQIECFA4QIAAAQIUDhAgQE874guajmxkBBkAAAAASUVORK5CYII=",
};

const LONG_NAME = "Remote browser of the staging environment with a very long extension name";

export const guestSurfacePaneStates: readonly GuestSurfacePaneState[] = [
  { id: "guest-surface-pane-missing", width: 320, height: 160, direction: "ltr", guestId: "gsp-missing", guest: null, connection: "pending" },
  { id: "guest-surface-pane-unavailable", width: 320, height: 160, direction: "ltr", guestId: "gsp-unavailable", guest: { name: "Browser", enabled: false }, connection: "pending" },
  { id: "guest-surface-pane-connecting", width: 320, height: 160, direction: "ltr", guestId: "gsp-connecting", guest: { name: "Browser", enabled: true }, connection: "pending" },
  { id: "guest-surface-pane-reconnecting", width: 320, height: 160, direction: "ltr", guestId: "gsp-reconnecting", guest: { name: "Browser", enabled: true }, connection: "lost" },
  { id: "guest-surface-pane-ended", width: 320, height: 160, direction: "ltr", guestId: "gsp-ended", guest: { name: "Browser", enabled: true }, connection: "open", ended: "extension-unavailable" },
  { id: "guest-surface-pane-ready", width: 320, height: 160, direction: "ltr", guestId: "gsp-ready", guest: { name: "Browser", enabled: true }, connection: "open", frame: { agentActive: false } },
  { id: "guest-surface-pane-agent", width: 320, height: 160, direction: "ltr", guestId: "gsp-agent", guest: { name: "Browser", enabled: true }, connection: "open", frame: { title: "Docs", agentActive: true } },
  { id: "guest-surface-pane-you", width: 320, height: 160, direction: "ltr", guestId: "gsp-you", guest: { name: "Browser", enabled: true }, connection: "open", control: { controller: "user", mine: true }, frame: { title: "Docs", agentActive: false } },
  { id: "guest-surface-pane-other", width: 320, height: 160, direction: "ltr", guestId: "gsp-other", guest: { name: "Browser", enabled: true }, connection: "open", control: { controller: "user", mine: false }, frame: { agentActive: false } },
  { id: "guest-surface-pane-long", width: 320, height: 160, direction: "ltr", guestId: "gsp-long", guest: { name: LONG_NAME, enabled: true }, connection: "open", frame: { agentActive: false } },
  { id: "guest-surface-pane-narrow", width: 200, height: 160, direction: "ltr", guestId: "gsp-narrow", guest: { name: "Browser", enabled: true }, connection: "open", control: { controller: "user", mine: true }, frame: { title: LONG_NAME, agentActive: false } },
  { id: "guest-surface-pane-rtl", width: 320, height: 160, direction: "rtl", guestId: "gsp-rtl", guest: { name: "Browser", enabled: true }, connection: "open", ended: "service-stopped" },
];

export const guestSurfacePaneGuests = (): InstalledGuest[] =>
  guestSurfacePaneStates.flatMap(({ guestId, guest }) =>
    guest
      ? [{
          id: guestId,
          name: guest.name,
          icon: "",
          enabled: guest.enabled,
          capabilities: { requested: [], granted: [] },
          service: { runtime: "host" as const, surface: true as const, granted: true },
        }]
      : [],
  );
