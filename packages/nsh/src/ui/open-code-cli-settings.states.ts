export type OpenCodeCliSettingsState = { id: string; width: number; direction: "ltr" | "rtl" };

export const openCodeCliSettingsStates: readonly OpenCodeCliSettingsState[] = [
  { id: "open-code-cli-settings-base", width: 640, direction: "ltr" },
  { id: "open-code-cli-settings-narrow", width: 320, direction: "ltr" },
  { id: "open-code-cli-settings-rtl", width: 640, direction: "rtl" },
];
