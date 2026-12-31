import { z } from 'zod';
export declare const machineDiscoveryRequest: z.ZodObject<{
    baseURL: z.ZodURL;
    providerID: z.ZodOptional<z.ZodString>;
    apiKey: z.ZodOptional<z.ZodString>;
    headers: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    tls: z.ZodOptional<z.ZodNull>;
    enrich: z.ZodOptional<z.ZodBoolean>;
    metadataProviderID: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export declare function discoverMachineProviderModels(body: z.infer<typeof machineDiscoveryRequest>, directory: string | null): Promise<import("./model-discovery.js").ProviderModelDiscoveryResult>;
