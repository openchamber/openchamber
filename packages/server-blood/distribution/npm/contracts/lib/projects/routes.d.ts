import type { Application } from '../shared/http-contracts.js';
import type { DirectoryValidation, SessionProject } from './contracts.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
import type { createProjectConfigRuntime } from './project-config.js';
export interface ProjectDirectoryDependencies {
    fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir'>;
    validateDirectoryPath: (directory: string) => Promise<DirectoryValidation>;
    readSettingsFromDisk: () => Promise<SettingsDocument>;
    sanitizeProjects: (projects: SettingsDocument[string]) => SessionProject[] | null | undefined;
    persistSettings: (settings: {
        projects: SessionProject[];
        activeProjectId: string;
        lastDirectory: string;
    }) => Promise<SettingsDocument>;
}
export interface ProjectSetupDependencies {
    projectConfigRuntime: Pick<ReturnType<typeof createProjectConfigRuntime>, 'readProjectSetup' | 'updateSharedProjectSetup' | 'updateProjectSetup'>;
}
export declare const registerProjectDirectoryRoutes: (app: Application, dependencies: ProjectDirectoryDependencies) => void;
export declare const registerProjectSetupRoutes: (app: Application, dependencies: ProjectSetupDependencies) => void;
