export const DESKTOP_APP_SETTINGS_WIDTH = 640;

export const desktopAppStatuses = {
  launchAtLogin: { supported: true, enabled: true },
  minimizeToTray: { supported: true, enabled: false },
  keepAwake: { supported: true, enabled: false, active: false },
  miniChatShortcut: { supported: true, combo: null, active: false },
};

export const desktopAppSavedSettings = { desktopMacMenuBarEnabled: true };

export const desktopAppDirections = ["ltr", "rtl"] as const;
