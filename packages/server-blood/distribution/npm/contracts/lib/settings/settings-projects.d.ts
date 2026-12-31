import type { SettingsDocument } from './settings-helpers.js';
import type { SettingsProject } from './settings-normalization-runtime.js';
export interface SettingsMergeOptions {
    removedProjectIds?: readonly string[];
    projectAdditions?: Record<string, number>;
    projectRemovals?: Record<string, number>;
}
export declare const sanitizeRemovedProjectIds: (value: SettingsDocument[string]) => string[];
export declare const readProjectRemovalVersions: (value: SettingsDocument[string]) => {
    [k: string]: number;
};
export declare const projectWithMembershipVersion: (project: SettingsProject, versions: Record<string, number>) => SettingsProject;
export declare const readProjectMembershipChanges: (settings: SettingsDocument) => {
    removedProjectIds: string[];
    projectAdditions: Record<string, number>;
    projectRemovals: Record<string, number>;
};
export declare const projectMembershipPaths: (settings: SettingsDocument) => {
    path: string;
}[];
export declare const withProjectMembership: <T extends {
    projects?: SettingsProject[];
}>(response: T, settings: SettingsDocument) => T & {
    projects?: SettingsProject[] | undefined;
    projectMembershipRevision: number;
};
export declare const mergePersistedProjects: (current: SettingsDocument, next: SettingsDocument, changes: SettingsDocument, sanitizeProjects: (input: SettingsDocument[string]) => SettingsProject[] | undefined, options?: SettingsMergeOptions) => void;
