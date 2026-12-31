interface SessionWorkSettingsDocument {
    sessionWorkEnabled?: unknown;
    sessionWorkIncludesPinned?: unknown;
    sessionDoneHintEnabled?: unknown;
}
export declare const readWorkSettings: (settings: SessionWorkSettingsDocument | null | undefined) => {
    enabled: boolean;
    pinnedInWork: boolean;
    doneHint: boolean;
};
export {};
