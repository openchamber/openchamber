import type { MobileSavedConnection } from "@/apps/mobileConnections";

import type { MobileConnectionNotice } from "./mobile-connections-view";

export const directUrl = "https://workstation.example.test";
export const primary: MobileSavedConnection = {
  id: "desk", label: "Workstation", lastUsedAt: 2,
  candidates: [{ kind: "direct", url: directUrl }],
};
export const secondary: MobileSavedConnection = {
  id: "spare", label: "A spare computer with a long connection name", lastUsedAt: 1,
  candidates: [{ kind: "direct", url: "https://spare.example.test" }],
};
export const relay: MobileSavedConnection = {
  id: "relay", label: "Relay computer", lastUsedAt: 3,
  candidates: [{ kind: "relay", relay: {
    relayUrl: "wss://relay.example.test/ws", serverId: "relay-example",
    hostEncPubJwk: { kty: "EC", crv: "P-256", x: "fixture", y: "fixture" },
  } }],
};

export type MobileConnectionsViewState = {
  id: string;
  mode: "welcome" | "instances";
  width: number;
  connections: MobileSavedConnection[];
  notice?: MobileConnectionNotice;
  active?: boolean;
  rtl?: boolean;
  probe?: "password" | "busy" | "error";
  scan?: "ok" | "permission-denied" | "invalid" | "unsupported" | "failed" | "cancelled" | "waiting" | "completing";
};

const base = { mode: "welcome", width: 380, connections: [] } satisfies Omit<MobileConnectionsViewState, "id">;
const saved = { ...base, connections: [primary, secondary] };
const instances = { ...saved, mode: "instances" } satisfies Omit<MobileConnectionsViewState, "id">;
const warning = (kind: MobileConnectionNotice["kind"]): MobileConnectionNotice => ({ kind, label: primary.label });

export const mobileConnectionsViewStates: readonly MobileConnectionsViewState[] = [
  { ...base, id: "mobile-connections-view" },
  { ...base, id: "mobile-connections-view-narrow", width: 280, scan: "invalid" },
  { ...base, id: "mobile-connections-view-rtl", width: 310, rtl: true, notice: warning("auth-expired") },
  { ...base, id: "mobile-connections-view-unreachable", notice: warning("unreachable") },
  { ...saved, id: "mobile-connections-view-relay-limit", notice: warning("relay-limit") },
  { ...saved, id: "mobile-connections-view-saved" },
  { ...instances, id: "mobile-connections-view-instances" },
  { ...instances, id: "mobile-connections-view-empty-instances", connections: [] },
  { ...instances, id: "mobile-connections-view-live", active: true },
  { ...instances, id: "mobile-connections-view-relay", connections: [relay, primary] },
  { ...instances, id: "mobile-connections-view-last", connections: [primary] },
  { ...saved, id: "mobile-connections-view-password", probe: "password" },
  { ...saved, id: "mobile-connections-view-busy", probe: "busy" },
  { ...saved, id: "mobile-connections-view-error", probe: "error" },
  { ...base, id: "mobile-connections-view-qr-denied", scan: "permission-denied" },
  { ...base, id: "mobile-connections-view-qr-failed", scan: "failed" },
  { ...base, id: "mobile-connections-view-qr-unsupported", scan: "unsupported" },
  { ...base, id: "mobile-connections-view-qr-cancelled", scan: "cancelled" },
  { ...base, id: "mobile-connections-view-qr-waiting", scan: "waiting" },
  { ...base, id: "mobile-connections-view-qr-completing", scan: "completing", probe: "busy" },
  { ...instances, id: "mobile-connections-view-qr-add", scan: "ok" },
];
