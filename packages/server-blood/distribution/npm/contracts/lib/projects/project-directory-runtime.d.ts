import { type Reachability } from '../directory-reachability/index.js';
import type { promises as nodeFsPromises } from 'node:fs';
import type { PlatformPath } from 'node:path';
import type { Request } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
import type { DirectoryValidation, SessionProject } from './contracts.js';
type ReadDirectorySettings = () => Promise<SettingsDocument>;
type DirectorySettingsSource = {
    readSettingsFromDiskMigrated: ReadDirectorySettings;
    getReadSettingsFromDiskMigrated?: never;
} | {
    readSettingsFromDiskMigrated?: ReadDirectorySettings;
    getReadSettingsFromDiskMigrated: () => ReadDirectorySettings;
};
export type ProjectDirectoryDependencies = DirectorySettingsSource & {
    fsPromises: Pick<typeof nodeFsPromises, 'realpath' | 'stat'>;
    path: Pick<PlatformPath, 'resolve'>;
    normalizeDirectoryPath: (value: string) => string;
    sanitizeProjects: (value: SettingsDocument[string]) => SessionProject[] | null | undefined;
    refuseDirectory?: (candidate: string) => string | null;
    checkDirectory?: (directory: string) => Promise<Reachability>;
    noProjectDirectory?: string | null;
};
export type ProjectDirectoryRequest = {
    get?: (name: string) => string | string[] | null | undefined;
    query?: Request['query'];
};
export type ProjectDirectoryValidation = (DirectoryValidation & {
    ok: true;
    requestedDirectory: string;
}) | Extract<DirectoryValidation, {
    ok: false;
}>;
export interface ProjectDirectoryResolution {
    directory: string | null;
    requestedDirectory: string | null;
    error: string | null;
}
export declare const createProjectDirectoryRuntime: (dependencies: ProjectDirectoryDependencies) => {
    resolveDirectoryCandidate: (value: JsonValue | undefined) => string | null;
    validateDirectoryPath: (candidate: JsonValue | undefined) => Promise<ProjectDirectoryValidation>;
    resolveProjectDirectory: (req: ProjectDirectoryRequest, { orNoProjectDirectory }?: {
        orNoProjectDirectory?: boolean;
    }) => Promise<ProjectDirectoryResolution>;
    resolveOptionalProjectDirectory: (req: ProjectDirectoryRequest) => Promise<ProjectDirectoryResolution>;
};
export {};
