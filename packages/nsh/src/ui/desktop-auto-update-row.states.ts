type DesktopAutoUpdateRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    enabled: boolean;
    autoUpdate?: boolean | null;
  };
  pendingRead?: boolean;
  saveFails?: boolean;
};

export const desktopAutoUpdateRowLocale = "fr";
export const desktopAutoUpdateRowErrorID = "desktop-auto-update-row-save-error";

export const desktopAutoUpdateRowStates: readonly DesktopAutoUpdateRowState[] = [
  { id: "desktop-auto-update-row-disabled", width: 320, direction: "ltr", props: { enabled: false, autoUpdate: true } },
  { id: "desktop-auto-update-row-loading", width: 320, direction: "ltr", props: { enabled: true }, pendingRead: true },
  { id: "desktop-auto-update-row-unavailable", width: 320, direction: "ltr", props: { enabled: true, autoUpdate: null } },
  { id: "desktop-auto-update-row-off", width: 320, direction: "ltr", props: { enabled: true, autoUpdate: false } },
  { id: "desktop-auto-update-row-on", width: 320, direction: "ltr", props: { enabled: true, autoUpdate: true } },
  { id: "desktop-auto-update-row-narrow", width: 180, direction: "ltr", props: { enabled: true, autoUpdate: false } },
  { id: "desktop-auto-update-row-rtl", width: 320, direction: "rtl", props: { enabled: true, autoUpdate: true } },
  { id: "desktop-auto-update-row-wide", width: 600, direction: "ltr", props: { enabled: true, autoUpdate: false } },
  { id: "desktop-auto-update-row-save-fails", width: 320, direction: "ltr", props: { enabled: true, autoUpdate: false }, saveFails: true },
];
