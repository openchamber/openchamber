import { z } from 'zod';
import type { createSkillClientFactory } from './skill-body.js';
export declare const endpointEdit: z.ZodObject<{
    providerID: z.ZodString;
    version: z.ZodString;
    key: z.ZodPipe<z.ZodString, z.ZodString>;
    baseURL: z.ZodURL;
    copyID: z.ZodOptional<z.ZodString>;
    attempt: z.ZodUUID;
}, z.core.$strict>;
type Client = ReturnType<ReturnType<typeof createSkillClientFactory>>;
export declare const isMachineEndpointChanging: (providerID: string) => boolean;
export declare function machineProviderConfigPaths(client: Client, registeredProjects: string[], checkout: string | null): Promise<Set<string | null>>;
export declare function changeMachineProviderEndpoint(body: z.infer<typeof endpointEdit>, checkout: string | null, client: Client, registeredProjects: string[]): Promise<"changed" | "conflict" | "disconnected" | "forbidden" | "interrupted" | "saved">;
export {};
