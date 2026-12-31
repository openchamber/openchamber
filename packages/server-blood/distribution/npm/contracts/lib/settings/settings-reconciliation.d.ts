import type { SettingsDocument, createSettingsHelpers } from './settings-helpers.js';
import type { SettingsFileChange, createSettingsFileState } from './settings-file-state.js';
export interface SettingsChangeHandlers {
    onManagedPluginSettingsChanged?: (settings: SettingsDocument) => void;
    onMessageSearchEnabledChanged?: (enabled: boolean) => void;
    onPermissionDefaultModeChanged?: (mode: SettingsDocument[string]) => void;
    onLastDirectoryChanged?: (directory: SettingsDocument[string]) => void;
    onOutboundProxyChanged?: (url: SettingsDocument[string]) => void;
    onProjectsChanged?: (projects: SettingsDocument[string]) => Promise<void> | void;
}
export declare const createRuntimeSettingsApplier: ({ onManagedPluginSettingsChanged, onMessageSearchEnabledChanged, onPermissionDefaultModeChanged, onLastDirectoryChanged, onOutboundProxyChanged, onProjectsChanged, }: Required<SettingsChangeHandlers>) => (previous: SettingsDocument, next: SettingsDocument, changedKeys: string[]) => Promise<void>;
interface ReconciledSettings {
    changes: SettingsFileChange[];
    apply: () => Promise<void>;
}
export declare const createExternalSettingsReconciler: ({ settingsFileState, sanitizeSettingsUpdate, writeJsonFileAtomic, applyRuntimeSettings, settingsFilePath, preferencesFilePath, }: {
    settingsFileState: ReturnType<typeof createSettingsFileState>;
    sanitizeSettingsUpdate: ReturnType<typeof createSettingsHelpers>['sanitizeSettingsUpdate'];
    writeJsonFileAtomic: (filePath: string, text: string, options: {
        acknowledge: boolean;
        expectedRevision: number;
    }) => Promise<void>;
    applyRuntimeSettings: (previous: SettingsDocument, next: SettingsDocument, changedKeys: string[]) => Promise<void>;
    settingsFilePath: string;
    preferencesFilePath: string;
}) => (change: SettingsFileChange) => Promise<ReconciledSettings>;
export {};
