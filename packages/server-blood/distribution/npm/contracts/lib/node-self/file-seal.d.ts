import { z } from 'zod';
import type { RelayIdentity } from '../relay/identity.js';
import type { JsonValue } from '../shared/json-values.js';
export declare const MACHINE_FILE_KEY_ROUTE = "/api/openchamber/node/projects/files/key";
export declare const SEALED_PROJECT_FILES_CAPABILITY = "node.project-files.sealed.v1";
export declare const SEALED_PROJECT_FILES_ROUTE = "/api/openchamber/node/projects/files/sealed-copy";
export declare const PROJECT_FILES_SEAL_PURPOSE = "project-files";
export declare const machineFileKeySchema: z.ZodObject<{
    kty: z.ZodLiteral<"EC">;
    crv: z.ZodLiteral<"P-256">;
    x: z.ZodString;
    y: z.ZodString;
}, z.core.$strip>;
type MachineFileKey = z.infer<typeof machineFileKeySchema>;
export declare const machineFileKeyProof: (identity: RelayIdentity) => {
    v: number;
    serverId: string;
    signingPublicJwk: {
        kty: "EC";
        crv: "P-256";
        x: string;
        y: string;
    };
    encryptionPublicJwk: {
        kty: "EC";
        crv: "P-256";
        x: string;
        y: string;
    };
    signature: string;
};
export declare const verifyMachineFileKey: (proof: string, expectedServerId: string) => Promise<MachineFileKey | null>;
export declare const createMachineFileSeal: (serverId: string, key: MachineFileKey) => Promise<(payload: JsonValue, purpose: string) => Promise<{
    sealed: string;
}>>;
export declare const openMachineFilePayload: (identity: RelayIdentity, sealed: string, purpose: string) => Promise<JsonValue>;
export {};
