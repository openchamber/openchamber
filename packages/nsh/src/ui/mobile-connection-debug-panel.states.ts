import type { MobileConnectionDebugPanelProps } from "./mobile-connection-debug-panel";

export const mobileConnectionDebugPanelUnit = "mobile-connection-debug-panel";
export const mobileConnectionDebugPanelLocale = "fr";

const at = new Date(2026, 0, 1, 9).getTime();
const entry = (step: string, detail = "") => ({ at, step, detail });
const recent = [entry("probe:start", "direct"), entry("probe:ok", "200")];
export const laterDebugEntry = entry("restore:ready");

export type DebugEntry = ReturnType<typeof entry>;

export function debugFixtureText(entries: readonly DebugEntry[]): string {
  return entries.map(({ step, detail }) => `09:00:00.000 ${step}${detail ? ` ${detail}` : ""}`).join("\n");
}

export type MobileConnectionDebugPanelState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  entries: readonly DebugEntry[];
  safeAreaInsets?: MobileConnectionDebugPanelProps["safeAreaInsets"];
  copyFails?: boolean;
};

const prefix = mobileConnectionDebugPanelUnit;

export const mobileConnectionDebugPanelStates: readonly MobileConnectionDebugPanelState[] = [
  { id: `${prefix}-base`, width: 360, height: 128, direction: "ltr", entries: recent },
  { id: `${prefix}-empty`, width: 360, height: 112, direction: "ltr", entries: [] },
  { id: `${prefix}-copy-failure`, width: 360, height: 128, direction: "ltr", entries: recent, copyFails: true },
  {
    id: `${prefix}-narrow`,
    width: 200,
    height: 160,
    direction: "ltr",
    entries: [
      entry("probe:start", "checking the saved address and waiting for the local server"),
      entry("probe:retry", "direct"),
      entry("probe:retry", "relay"),
      entry("probe:ok", "200"),
    ],
  },
  {
    id: `${prefix}-rtl`,
    width: 360,
    height: 146,
    direction: "rtl",
    entries: recent,
    safeAreaInsets: { top: 10, bottom: 8 },
  },
];
