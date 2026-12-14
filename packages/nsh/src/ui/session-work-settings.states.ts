export type SessionWorkSettingsState = {
  id: string;
  width: number;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  vscodeRuntime: boolean;
  workEnabled: boolean;
  doneHintEnabled: boolean;
  access: "unavailable" | "missing" | "ready" | "enterprise";
  autoDoneDays: number;
  showChatsSection: boolean;
  showSubagentSessions: boolean;
};

const base = {
  id: "session-work-settings-base",
  width: 560,
  locale: "en",
  direction: "ltr",
  vscodeRuntime: false,
  workEnabled: true,
  doneHintEnabled: false,
  access: "unavailable",
  autoDoneDays: 10,
  showChatsSection: true,
  showSubagentSessions: false,
} satisfies SessionWorkSettingsState;

export const sessionWorkSettingsStates: readonly SessionWorkSettingsState[] = [
  base,
  { ...base, id: "session-work-settings-narrow", width: 280 },
  { ...base, id: "session-work-settings-rtl", locale: "ar", direction: "rtl", autoDoneDays: 0 },
  { ...base, id: "session-work-settings-vscode", vscodeRuntime: true, autoDoneDays: 3 },
  { ...base, id: "session-work-settings-ready", access: "ready", autoDoneDays: 0, showChatsSection: false, showSubagentSessions: true },
  { ...base, id: "session-work-settings-work-off", workEnabled: false, access: "ready" },
  { ...base, id: "session-work-settings-saved-work-off", workEnabled: false, doneHintEnabled: true, access: "ready" },
  { ...base, id: "session-work-settings-saved-jev-missing", doneHintEnabled: true, access: "missing" },
  { ...base, id: "session-work-settings-enterprise", access: "enterprise" },
];

export function sessionWorkSettingsState(id?: string) {
  return sessionWorkSettingsStates.find((state) => state.id === id) ?? base;
}
