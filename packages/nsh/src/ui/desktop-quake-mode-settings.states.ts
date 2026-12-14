export type QuakeFixtureMode = {
  supported: boolean;
  enabled: boolean;
  combo: string | null;
  storedCombo: string | null;
  active: boolean;
  heightFraction: number;
  isSaving: boolean;
};

export type DesktopQuakeModeSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  quake: QuakeFixtureMode;
  miniChatCombo: string | null;
};

const ON: QuakeFixtureMode = { supported: true, enabled: true, combo: "ctrl+`", storedCombo: "ctrl+`", active: true, heightFraction: 0.6, isSaving: false };

export const desktopQuakeModeSettingsStates: readonly DesktopQuakeModeSettingsState[] = [
  { id: "desktop-quake-mode-settings-off", width: 560, direction: "ltr", quake: { ...ON, enabled: false }, miniChatCombo: null },
  { id: "desktop-quake-mode-settings-on", width: 560, direction: "ltr", quake: ON, miniChatCombo: null },
  { id: "desktop-quake-mode-settings-default-shortcut", width: 560, direction: "ltr", quake: { ...ON, storedCombo: null, heightFraction: 0.33 }, miniChatCombo: null },
  { id: "desktop-quake-mode-settings-inactive", width: 560, direction: "ltr", quake: { ...ON, active: false }, miniChatCombo: "mod+shift+space" },
  { id: "desktop-quake-mode-settings-unassigned", width: 560, direction: "ltr", quake: { ...ON, combo: null, storedCombo: null, heightFraction: 1 }, miniChatCombo: null },
  { id: "desktop-quake-mode-settings-saving", width: 560, direction: "ltr", quake: { ...ON, isSaving: true }, miniChatCombo: null },
  { id: "desktop-quake-mode-settings-unsupported", width: 560, direction: "ltr", quake: { ...ON, supported: false }, miniChatCombo: null },
  { id: "desktop-quake-mode-settings-narrow", width: 280, direction: "ltr", quake: { ...ON, active: false }, miniChatCombo: null },
  { id: "desktop-quake-mode-settings-rtl", width: 560, direction: "rtl", quake: { ...ON, active: false }, miniChatCombo: null },
];
