import { z } from 'zod';
import type { Application, RequestHandler } from '../shared/http-contracts.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import type { createSkillClientFactory } from './skill-body.js';
export declare const registeredProviderProjects: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodObject<{
    projects: z.ZodOptional<z.ZodNullable<z.ZodArray<z.ZodObject<{
        path: z.ZodString;
    }, z.core.$strip>>>>;
}, z.core.$strip>>>, z.ZodTransform<string[], {
    projects?: {
        path: string;
    }[] | null | undefined;
} | null | undefined>>;
export declare function registerMachineProviderSetup(app: Application, policy: RequestHandler, resolve: ReturnType<typeof createProjectDirectoryRuntime>['resolveProjectDirectory'], clientFor: ReturnType<typeof createSkillClientFactory>, readProjects: () => Promise<string[]>): void;
