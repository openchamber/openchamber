import type { SessionCostSettings } from "@/stores/useSessionCostSettingsStore";

export { default as sessionCostSettingsInteractionStates } from "../../units/session-cost-settings/interactions.json";

export type SessionCostSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  settings?: SessionCostSettings;
  isMobile?: boolean;
};

const enabledSettings: SessionCostSettings = {
  sessionCostAlertsEnabled: true,
  sessionCostWarnThreshold: 19,
  sessionCostCriticalThreshold: 20,
};

export const sessionCostSettingsStates = [
  { id: "session-cost-settings-base", width: 520, direction: "ltr", locale: "en" },
  { id: "session-cost-settings-enabled", width: 520, direction: "ltr", locale: "en", settings: enabledSettings },
  { id: "session-cost-settings-wide", width: 680, direction: "ltr", locale: "en", settings: enabledSettings },
  { id: "session-cost-settings-narrow", width: 242, direction: "ltr", locale: "en", settings: enabledSettings },
  {
    id: "session-cost-settings-rtl",
    width: 242,
    direction: "rtl",
    locale: "ar",
    settings: { ...enabledSettings, sessionCostWarnThreshold: 123456789.5, sessionCostCriticalThreshold: 9876543210 },
  },
  {
    id: "session-cost-settings-minimum",
    width: 520,
    direction: "ltr",
    locale: "en",
    settings: { ...enabledSettings, sessionCostWarnThreshold: 1 },
  },
  { id: "session-cost-settings-mobile", width: 350, direction: "ltr", locale: "en", settings: enabledSettings, isMobile: true },
  { id: "session-cost-settings-mobile-disabled", width: 350, direction: "ltr", locale: "en", isMobile: true },
] as const satisfies readonly SessionCostSettingsState[];

export function sessionCostSettingsState(id: string | undefined): SessionCostSettingsState {
  return sessionCostSettingsStates.find((state) => state.id === id) ?? sessionCostSettingsStates[0];
}
