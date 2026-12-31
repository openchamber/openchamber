import type { ProjectIdentityRuntime } from '../../project-identity/runtime.js';
export declare const projectScopeOf: (key: string) => string;
export declare const createProjectScopeBindings: (runtime: ProjectIdentityRuntime, dataDir: string, namespace: string) => {
    list: () => Promise<Map<string, {
        id: string;
        directory: string;
    }>>;
    hasCheckout: (directory: string) => Promise<boolean>;
    boundDirectory: (scope: string) => Promise<string | null>;
};
