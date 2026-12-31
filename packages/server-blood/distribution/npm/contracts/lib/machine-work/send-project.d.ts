import { z } from 'zod';
import { type PrepareMachineFileSeal } from '../nodes/file-sealing.js';
import { type RequestNode } from './node-call.js';
export interface CarryCandidate {
    path: string;
    size: number;
    suggested: boolean;
}
export declare const listCarryCandidates: (directory: string) => Promise<{
    files: CarryCandidate[];
    truncated: boolean;
}>;
export declare const readCarriedFiles: (directory: string, picked: readonly string[]) => Promise<{
    path: string;
    content: string;
    mode: number;
}[]>;
export declare const withoutCredentials: (url: string) => string;
export declare const originOf: (directory: string) => Promise<{
    identity: string;
    url: string;
} | null>;
declare const identityProfileSchema: z.ZodObject<{
    id: z.ZodString;
    account: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        provider: z.ZodString;
        instance: z.ZodString;
        accountId: z.ZodString;
    }, z.core.$strip>>>;
    transport: z.ZodOptional<z.ZodEnum<{
        account: "account";
        anonymous: "anonymous";
        ssh: "ssh";
        system: "system";
    }>>;
    sshCredentialId: z.ZodOptional<z.ZodString>;
}, z.core.$loose>;
type IdentityProfile = z.infer<typeof identityProfileSchema>;
export declare const cloneRequestFor: ({ url, identity, profiles, defaultIdentityId, destinationPath }: {
    url: string;
    identity: string;
    profiles: IdentityProfile[];
    defaultIdentityId: string | null;
    destinationPath: string;
}) => {
    operation: string;
    destinationPath: string;
    gitIdentityId: string;
    remoteUrl: string;
    transportMode: string;
    credentialAccount: {
        provider: string;
        instance: string;
        accountId: string;
    };
    providerAccount: {
        provider: string;
        instance: string;
        accountId: string;
    };
} | {
    gitIdentityId?: undefined;
    operation: string;
    destinationPath: string;
    remoteUrl: string;
    transportMode: string;
    credentialAccount: {
        provider: string;
        instance: string;
        accountId: string;
    };
    providerAccount: {
        provider: string;
        instance: string;
        accountId: string;
    };
} | {
    operation: string;
    destinationPath: string;
    gitIdentityId: string;
    remoteUrl: string;
    transportMode: string;
    sshCredentialId: string;
} | {
    gitIdentityId?: undefined;
    operation: string;
    destinationPath: string;
    remoteUrl: string;
    transportMode: string;
    sshCredentialId: string;
} | {
    operation: string;
    destinationPath: string;
    gitIdentityId: string;
    remoteUrl: string;
    transportMode: string;
} | {
    gitIdentityId?: undefined;
    operation: string;
    destinationPath: string;
    remoteUrl: string;
    transportMode: string;
} | {
    operation: string;
    destinationPath: string;
    gitIdentityId: string;
    remoteUrl: string;
    transportMode: string;
    unverifiedConfirmed: boolean;
} | {
    gitIdentityId?: undefined;
    operation: string;
    destinationPath: string;
    remoteUrl: string;
    transportMode: string;
    unverifiedConfirmed: boolean;
};
export interface SendProjectDependencies {
    requestNode: RequestNode;
    prepareMachineFileSeal: PrepareMachineFileSeal;
}
export declare function createProjectSender({ requestNode, prepareMachineFileSeal }: SendProjectDependencies): {
    match(nodeId: string, directory: string): Promise<{
        identity: string;
        checkouts: {
            directory: string;
            name: string;
        }[];
    }>;
    send(nodeId: string, { directory, files, target, machine }: {
        directory: string;
        files: string[];
        target: {
            kind: 'existing';
            directory: string;
        } | {
            kind: 'clone';
        };
        machine: string;
    }): Promise<{
        directory: string;
        key: string;
        identity: string;
        cloned: boolean;
        written: number;
        kept: string[];
    }>;
};
export {};
