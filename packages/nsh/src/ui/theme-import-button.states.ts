export type ThemeImportButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  installerBusy: boolean;
};

export const themeImportButtonStates: readonly ThemeImportButtonState[] = [
  { id: "theme-import-button-base", width: 320, direction: "ltr", installerBusy: false },
  { id: "theme-import-button-wide", width: 640, direction: "ltr", installerBusy: false },
  { id: "theme-import-button-busy", width: 640, direction: "ltr", installerBusy: true },
  { id: "theme-import-button-busy-narrow", width: 320, direction: "ltr", installerBusy: true },
  { id: "theme-import-button-narrow", width: 160, direction: "ltr", installerBusy: false },
  { id: "theme-import-button-rtl", width: 640, direction: "rtl", installerBusy: false },
];
