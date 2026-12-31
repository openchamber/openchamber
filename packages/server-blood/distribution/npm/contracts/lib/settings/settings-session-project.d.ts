import type { createSettingsFileState } from './settings-file-state.js';
import type { SettingsDocument } from './settings-helpers.js';
import type { SettingsProject } from './settings-normalization-runtime.js';
type ResolveProject = (projects: SettingsProject[]) => SettingsProject | Promise<SettingsProject>;
export declare const createSessionProjectRegistrar: ({ save, settingsFileState, readSettingsStrict, sanitizeProjects, writeSettings }: {
    save: (operation: () => Promise<SettingsProject>) => Promise<SettingsProject>;
    settingsFileState: Pick<ReturnType<typeof createSettingsFileState>, 'readForWrite'>;
    readSettingsStrict: () => Promise<SettingsDocument>;
    sanitizeProjects: (projects: SettingsDocument[string]) => SettingsProject[] | undefined;
    writeSettings: (text: string, expectedRevision: number) => Promise<void>;
}) => (resolveProject: ResolveProject) => Promise<SettingsProject>;
export {};
