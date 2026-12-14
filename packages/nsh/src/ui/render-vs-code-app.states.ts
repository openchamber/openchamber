import type { OpenCodeCompatibility } from "@/lib/opencode/compatibility";

export const UNIT = "render-vs-code-app";
export const DIRECTORY = "/fixture/extension";
export const supported: OpenCodeCompatibility = { state: "compatible", version: "2.4.1", installation: "external", canInstall: false };
export const unsupported: OpenCodeCompatibility = { ...supported, state: "incompatible", version: "2.1.0", minimumVersion: "2.4.0" };

export type EntryState = {
  id: string;
  panelType?: "chat" | "settings";
  compatibility?: OpenCodeCompatibility;
  outage?: "server" | "opencode";
  warm?: boolean;
  checking?: boolean;
  recheck?: boolean;
  recovery?: "failed" | "pending";
  width?: number;
  locale?: "ar" | "uk";
};

export const entryStates: readonly EntryState[] = [
  { id: UNIT, compatibility: unsupported, panelType: "settings" },
  { id: `${UNIT}-settings`, compatibility: supported, panelType: "settings" },
  { id: `${UNIT}-chat`, compatibility: supported, panelType: "chat" },
  { id: `${UNIT}-managed`, compatibility: { ...unsupported, installation: "managed", canInstall: true } },
  { id: `${UNIT}-bundled`, compatibility: { ...unsupported, installation: "bundled" } },
  { id: `${UNIT}-checking`, panelType: "settings" },
  { id: `${UNIT}-recheck`, compatibility: supported, panelType: "settings", recheck: true },
  { id: `${UNIT}-recovery-failed`, compatibility: unsupported, recovery: "failed" },
  { id: `${UNIT}-recovery-pending`, compatibility: unsupported, recovery: "pending" },
  { id: `${UNIT}-cold-opencode`, compatibility: unsupported, outage: "opencode" },
  { id: `${UNIT}-cold-server`, compatibility: unsupported, outage: "server" },
  { id: `${UNIT}-warm-outage`, compatibility: unsupported, outage: "opencode", warm: true },
  { id: `${UNIT}-checking-outage`, compatibility: unsupported, outage: "opencode", checking: true },
  { id: `${UNIT}-narrow`, compatibility: unsupported, width: 260 },
  { id: `${UNIT}-rtl`, compatibility: unsupported, width: 300, locale: "ar" },
  { id: `${UNIT}-uk`, compatibility: unsupported, locale: "uk" },
];

export function entryState(id: string | null | undefined): EntryState {
  return entryStates.find((state) => state.id === id) ?? entryStates[0];
}
