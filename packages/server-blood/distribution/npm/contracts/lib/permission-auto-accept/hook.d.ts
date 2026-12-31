import { z } from 'zod';
import type { EnterprisePolicy } from '../enterprise-mode.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
export declare const createPermissionHookPluginHelpers: (limitFiles?: readonly string[]) => string;
export declare const createPermissionHookSetupCode: ({ callbackExpr, isActiveExpr }: {
    callbackExpr: string;
    isActiveExpr?: string;
}) => string;
export declare const permissionHookEventSchema: z.ZodObject<{
    sessionID: z.ZodString;
    agent: z.ZodOptional<z.ZodString>;
    action: z.ZodString;
    resources: z.ZodArray<z.ZodString>;
    metadata: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodType<import("../shared/json-values.js").JsonValue, unknown, z.core.$ZodTypeInternals<import("../shared/json-values.js").JsonValue, unknown>>>>;
    source: z.ZodOptional<z.ZodObject<{
        type: z.ZodString;
        messageID: z.ZodString;
        id: z.ZodString;
    }, z.core.$strip>>;
    effect: z.ZodEnum<{
        allow: "allow";
        ask: "ask";
    }>;
}, z.core.$strip>;
export type PermissionHookEvent = z.infer<typeof permissionHookEventSchema>;
export interface PermissionHookAnswer {
    effect: 'allow' | 'ask';
    message?: string;
}
export interface PermissionHookPluginDependencies {
    fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'writeFile'>;
    path: Pick<typeof import('node:path'), 'join'>;
    instanceDir: string;
    limitFiles?: readonly string[] | undefined;
    readPolicy?: () => Pick<EnterprisePolicy, 'policyError'>;
}
export declare const materializePermissionHookPlugin: ({ fsPromises, path, instanceDir, limitFiles, readPolicy }: PermissionHookPluginDependencies) => Promise<string>;
export interface PermissionEvaluateRouteDependencies {
    authorizeRequest: (req: Pick<Request, 'socket' | 'headers'>) => boolean;
    evaluate: (event: PermissionHookEvent) => Promise<PermissionHookAnswer>;
}
export declare const registerPermissionEvaluateRoute: (app: Application, express: Pick<ExpressFactory, 'json'>, { authorizeRequest, evaluate }: PermissionEvaluateRouteDependencies) => void;
