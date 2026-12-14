import type { OpenCodeCompatibility } from "@/lib/opencode/compatibility";

export const GATE_ID = "open-code-compatibility-gate";
export const V1: OpenCodeCompatibility = { state: "incompatible", version: "1.18.30", installation: "managed", canInstall: false };
export const V2: OpenCodeCompatibility = { ...V1, state: "compatible", version: "2.4.5" };
export const UPGRADE: OpenCodeCompatibility = { ...V1, canInstall: true, binary: "/work/bin/opencode" };
export const UPDATED_V1: OpenCodeCompatibility = { ...UPGRADE, version: "1.18.31" };
export const REMOTE_V1: OpenCodeCompatibility = { ...V1, version: "1.18.32", installation: "external" };

export type CompatibilityFixtureState = {
  id: string;
  initial: OpenCodeCompatibility;
  enabled?: boolean;
  pending?: boolean;
  readFails?: boolean;
  unavailable?: boolean;
  recovery?: "hold" | "fail" | "unavailable" | "restart" | "install";
  prefetch?: "ready" | "failed";
  desktop?: "ready" | "incompatible" | "throws" | "pending";
  width?: number;
  rtl?: boolean;
};

export const gateStates: readonly CompatibilityFixtureState[] = [
  { id: "managed", initial: V1 },
  { id: "installable", initial: UPGRADE, recovery: "install" },
  { id: "external", initial: REMOTE_V1 },
  { id: "bundled", initial: { ...V1, installation: "bundled" } },
  { id: "no-version", initial: { ...V1, version: null } },
  { id: "outdated", initial: { ...UPGRADE, version: "2.0.14", minimumVersion: "2.0.15" } },
  { id: "outdated-external", initial: { ...REMOTE_V1, version: "2.0.14", minimumVersion: "2.0.15" } },
  { id: "narrow-rtl", initial: { ...UPGRADE, binary: "/work/bin/packaged-openchamber/opencode-with-a-very-long-filename" }, rtl: true, width: 270 },
  { id: "compatible", initial: V2 },
  { id: "disabled", initial: V2, enabled: false },
  { id: "pending", initial: V2, pending: true },
  { id: "read-failed", initial: V1, readFails: true },
  { id: "unavailable", initial: V1, unavailable: true },
  { id: "prefetched", initial: V1, prefetch: "ready" },
  { id: "prefetch-failed", initial: V1, prefetch: "failed" },
  { id: "install-failed", initial: UPGRADE, recovery: "fail" },
  { id: "check-unavailable", initial: V1, recovery: "unavailable" },
  { id: "reconnect-pending", initial: V1, recovery: "hold" },
  { id: "restart-pending", initial: V1, recovery: "restart" },
  { id: "desktop-ready", initial: V2, desktop: "ready" },
  { id: "desktop-incompatible", initial: V1, desktop: "incompatible" },
  { id: "desktop-old-bridge", initial: V1, desktop: "throws" },
  { id: "desktop-switch-pending", initial: V2, desktop: "pending" },
];

export function compatibilityGate<T>() {
  let finish: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, finish };
}
