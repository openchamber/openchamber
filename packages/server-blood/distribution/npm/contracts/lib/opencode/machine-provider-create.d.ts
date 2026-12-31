import { z } from 'zod';
import type { createSkillClientFactory } from './skill-body.js';
export declare const machineProviderID: z.ZodString;
export declare const machineProviderKey: z.ZodPipe<z.ZodString, z.ZodString>;
export declare const machineConnectionConfig: z.ZodObject<{
    discovery: z.ZodOptional<z.ZodObject<{
        format: z.ZodEnum<{
            litellm: "litellm";
            openai: "openai";
            openrouter: "openrouter";
        }>;
        path: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
    name: z.ZodString;
    package: z.ZodString;
    canonical: z.ZodOptional<z.ZodNull>;
    settings: z.ZodObject<{
        baseURL: z.ZodURL;
        tls: z.ZodOptional<z.ZodNull>;
    }, z.core.$strict>;
    models: z.ZodRecord<z.ZodString, z.ZodRecord<z.ZodString, z.ZodJSONSchema>>;
    headers: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
}, z.core.$strict>;
export declare const machineProviderCreate: z.ZodObject<{
    providerID: z.ZodString;
    attempt: z.ZodUUID;
    scope: z.ZodLiteral<"user">;
    hasCredential: z.ZodLiteral<true>;
    key: z.ZodPipe<z.ZodString, z.ZodString>;
    config: z.ZodObject<{
        discovery: z.ZodOptional<z.ZodObject<{
            format: z.ZodEnum<{
                litellm: "litellm";
                openai: "openai";
                openrouter: "openrouter";
            }>;
            path: z.ZodOptional<z.ZodString>;
        }, z.core.$strict>>;
        name: z.ZodString;
        package: z.ZodString;
        canonical: z.ZodOptional<z.ZodNull>;
        settings: z.ZodObject<{
            baseURL: z.ZodURL;
            tls: z.ZodOptional<z.ZodNull>;
        }, z.core.$strict>;
        models: z.ZodRecord<z.ZodString, z.ZodRecord<z.ZodString, z.ZodJSONSchema>>;
        headers: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    }, z.core.$strict>;
}, z.core.$strict>;
type CreationRequest = z.infer<typeof machineProviderCreate>;
type Client = ReturnType<ReturnType<typeof createSkillClientFactory>>;
export declare function createMachineProvider(body: CreationRequest, client: Client, checkout: string | null): Promise<boolean>;
export declare class RemovedProviderCreation extends Error {
}
export declare class RolledBackProviderCreation extends Error {
}
export {};
