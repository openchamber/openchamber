import type { promises as fsPromises } from 'node:fs';
import { createMagicPromptRuntime } from './runtime.js';
import type { JsonValue, MagicPromptOwnerDependencies, MagicPromptProject, ProjectMagicPromptDependencies } from './runtime.js';
import type { Router } from '../shared/http-contracts.js';
type RouteApp = Pick<Router, 'get' | 'put' | 'delete'>;
type RouteDependencies = Omit<MagicPromptOwnerDependencies, 'realpath' | 'listProjects'> & ProjectMagicPromptDependencies & {
    runtime?: ReturnType<typeof createMagicPromptRuntime> | undefined;
    fsPromises: Pick<typeof fsPromises, 'mkdir' | 'readFile' | 'rename' | 'rm' | 'writeFile' | 'realpath'>;
    openchamberDataDir: string;
    readSettingsFromDisk: () => Promise<{
        projects?: JsonValue;
    } | null>;
    sanitizeProjects: (input: JsonValue | undefined) => MagicPromptProject[] | undefined;
};
export declare const registerMagicPromptRoutes: (app: RouteApp, dependencies: RouteDependencies) => {
    overridesForDirectory: (directory: string) => Promise<import("./runtime.js").MagicPromptOverrides>;
};
export {};
