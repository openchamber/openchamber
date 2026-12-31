import type { Application, Request, Response } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { ProjectDirectoryRequest, ProjectDirectoryResolution } from '../projects/project-directory-runtime.js';
export interface PwaSettings {
    pwaAppName?: JsonValue;
    pwaOrientation?: JsonValue;
}
export interface PwaManifestDependencies {
    resolveProjectDirectory: (request: ProjectDirectoryRequest) => Promise<ProjectDirectoryResolution>;
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    readSettingsFromDiskMigrated: () => Promise<PwaSettings>;
    normalizePwaAppName: (value: JsonValue | undefined, fallback: string) => string;
    normalizePwaOrientation: (value: JsonValue | undefined, fallback: string) => string;
    isRequestAuthorized: (req: Request, res: Response) => Promise<boolean>;
}
export declare const registerPwaManifestRoute: (app: Application, dependencies: PwaManifestDependencies) => void;
