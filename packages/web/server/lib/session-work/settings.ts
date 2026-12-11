interface SessionWorkSettingsDocument {
  sessionWorkEnabled?: unknown;
  sessionWorkIncludesPinned?: unknown;
  sessionDoneHintEnabled?: unknown;
}

export const readWorkSettings = (settings: SessionWorkSettingsDocument | null | undefined) => ({
  enabled: settings?.sessionWorkEnabled !== false,
  pinnedInWork: settings?.sessionWorkIncludesPinned === true,
  doneHint: settings?.sessionDoneHintEnabled !== false,
});
