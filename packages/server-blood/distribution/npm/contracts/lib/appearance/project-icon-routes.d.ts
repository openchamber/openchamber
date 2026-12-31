import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
import type nodeCrypto from 'node:crypto';
import { type StartGit } from '../git-process/index.js';
import type { Application } from '../shared/http-contracts.js';
import type { SessionProject } from '../projects/contracts.js';
import type { createFsSearchRuntime as createSearchRuntime } from '../fs/search.js';
export interface ProjectIconProject extends SessionProject {
    iconImage?: {
        mime: string;
        updatedAt: number;
        source: 'custom' | 'auto';
    } | null;
}
export interface ProjectIconSettings {
    projects?: unknown;
}
export type ProjectIconSavedSettings = {
    projects?: ProjectIconProject[];
};
export interface ProjectIconDependencies {
    fsPromises: Pick<typeof fs, 'readFile' | 'writeFile' | 'unlink' | 'mkdir' | 'readdir'>;
    path: typeof nodePath;
    crypto: Pick<typeof nodeCrypto, 'createHash'>;
    openchamberDataDir: string;
    sanitizeProjects: (input: ProjectIconSettings['projects']) => ProjectIconProject[] | undefined;
    readSettingsFromDiskMigrated: () => Promise<ProjectIconSettings>;
    persistSettings: (changes: ProjectIconSavedSettings) => Promise<ProjectIconSavedSettings>;
    persistResolvedSettings: (resolve: (current: ProjectIconSettings) => ProjectIconSavedSettings) => Promise<ProjectIconSavedSettings>;
    createFsSearchRuntime: typeof createSearchRuntime;
    spawn?: StartGit;
    resolveGitBinaryForSpawn: () => string;
}
export declare const INERT_IMAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
export declare const injectSvgRootColor: (svgMarkup: string, color: string) => string;
export declare const registerProjectIconRoutes: (app: Application, dependencies: ProjectIconDependencies) => void;
