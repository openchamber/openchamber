export const settingsWindowStates = [
  { id: "open", open: true },
  { id: "closed", open: false },
  { id: "overlay", open: true, overlay: true },
  { id: "narrow-rtl", open: true, narrow: true, rtl: true },
] as const;

export type SettingsWindowCase = typeof settingsWindowStates[number]["id"];
