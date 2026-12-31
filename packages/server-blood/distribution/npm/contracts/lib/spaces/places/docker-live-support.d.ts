import { z } from 'zod';
import type { ToolsSource } from '../tools.js';
export declare const LIVE_DOCKER_ENABLED: boolean;
export declare const parseListenerAddresses: (line: string) => string[];
export declare const upstreamSeenSchema: z.ZodObject<{
    method: z.ZodString;
    path: z.ZodString;
    authorization: z.ZodString;
    apiKey: z.ZodString;
    team: z.ZodString;
    headerNames: z.ZodArray<z.ZodString>;
}, z.core.$loose>;
export declare const parseUpstreamLog: (log: string) => {
    method: string;
    path: string;
    authorization: string;
    apiKey: string;
    team: string;
    headerNames: string[];
    line: string;
}[];
export declare function createLiveDockerPlace({ toolsSource, dockerHost }?: {
    toolsSource?: ToolsSource;
    dockerHost?: string | null;
}): {
    place: {
        id: string;
        machine: string | null;
        check: () => Promise<{
            available: false;
            code: string;
            message: string;
        } | {
            available: true;
            version: string;
            os: string;
            arch: string;
            hostIsolation: boolean;
        }>;
        create: ({ id, name, project, created, memoryBytes }: import("./docker.js").SpaceSpec, { onStep, startConfig }?: {
            onStep?: ((step: string) => void) | undefined;
            startConfig?: string | null;
        }) => Promise<void>;
        list: () => Promise<{
            id: string;
            name: string;
            project: string;
            created: string;
            state: string;
            stoppedIdle: boolean;
            gatekeeperRunning: boolean;
            orphans: {
                kind: keyof import("./docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
            damaged: boolean;
            missing: string[];
        }[]>;
        exec: (spaceId: string, argv: string[], options?: import("./docker.js").ExecOptions) => Promise<import("../command-contracts.js").CommandResult>;
        execArgv: (spaceId: string) => Promise<[string, ...string[]]>;
        connect: (spaceId: string) => Promise<import("../run-command.js").CommandStream>;
        stop: (spaceId: string) => Promise<void>;
        start: (spaceId: string) => Promise<void>;
        remove: (spaceId: string) => Promise<{
            removed: {
                kind: import("./docker-wire.js").DockerResourceKind;
                name: string;
            }[];
            failed: import("./docker-engine.js").DockerRemovalFailure[];
        }>;
        verify: (spaceId: string) => Promise<import("../hardening.js").HardeningViolation[]>;
        readDisk: () => Promise<{
            imageBytes: number | null;
            imagePulling: boolean;
            imageFailure: {
                code: unknown;
                message: unknown;
            } | null;
            toolsBytes: number;
            spacesBytes: number;
            bytesBySpace: Record<string, number>;
            freeBytes: number;
            freesImage: boolean;
        }>;
        cleanUpDisk: () => Promise<{
            freedBytes: number;
            kept: import("./docker-disk.js").KeptResource[];
            machine: {
                state: string;
                message?: undefined;
            } | {
                state: string;
                message: {};
            };
        }>;
        pullImage: () => Promise<void>;
        imagePulling: () => boolean;
        close: () => void | undefined;
    };
    placeWith: (source: ToolsSource) => {
        id: string;
        machine: string | null;
        check: () => Promise<{
            available: false;
            code: string;
            message: string;
        } | {
            available: true;
            version: string;
            os: string;
            arch: string;
            hostIsolation: boolean;
        }>;
        create: ({ id, name, project, created, memoryBytes }: import("./docker.js").SpaceSpec, { onStep, startConfig }?: {
            onStep?: ((step: string) => void) | undefined;
            startConfig?: string | null;
        }) => Promise<void>;
        list: () => Promise<{
            id: string;
            name: string;
            project: string;
            created: string;
            state: string;
            stoppedIdle: boolean;
            gatekeeperRunning: boolean;
            orphans: {
                kind: keyof import("./docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
            damaged: boolean;
            missing: string[];
        }[]>;
        exec: (spaceId: string, argv: string[], options?: import("./docker.js").ExecOptions) => Promise<import("../command-contracts.js").CommandResult>;
        execArgv: (spaceId: string) => Promise<[string, ...string[]]>;
        connect: (spaceId: string) => Promise<import("../run-command.js").CommandStream>;
        stop: (spaceId: string) => Promise<void>;
        start: (spaceId: string) => Promise<void>;
        remove: (spaceId: string) => Promise<{
            removed: {
                kind: import("./docker-wire.js").DockerResourceKind;
                name: string;
            }[];
            failed: import("./docker-engine.js").DockerRemovalFailure[];
        }>;
        verify: (spaceId: string) => Promise<import("../hardening.js").HardeningViolation[]>;
        readDisk: () => Promise<{
            imageBytes: number | null;
            imagePulling: boolean;
            imageFailure: {
                code: unknown;
                message: unknown;
            } | null;
            toolsBytes: number;
            spacesBytes: number;
            bytesBySpace: Record<string, number>;
            freeBytes: number;
            freesImage: boolean;
        }>;
        cleanUpDisk: () => Promise<{
            freedBytes: number;
            kept: import("./docker-disk.js").KeptResource[];
            machine: {
                state: string;
                message?: undefined;
            } | {
                state: string;
                message: {};
            };
        }>;
        pullImage: () => Promise<void>;
        imagePulling: () => boolean;
        close: () => void | undefined;
    };
    dispose: () => Promise<void>;
    host: {
        runUnrestricted: (script: string) => Promise<import("../command-contracts.js").CommandResult>;
        startHostListener: () => Promise<{
            port: number;
            candidates: string[];
            stop: () => Promise<import("../command-contracts.js").CommandResult>;
        }>;
        createPlainInternalNetwork: () => Promise<{
            run: (script: string) => Promise<import("../command-contracts.js").CommandResult>;
            remove: () => Promise<import("../command-contracts.js").CommandResult>;
        }>;
        spaceMetadata: (spaceId: string) => Promise<string>;
        gatekeeperMetadata: (spaceId: string) => Promise<string>;
        spaceAddress: (spaceId: string) => Promise<string>;
        gatekeeperAddresses: (spaceId: string) => Promise<{
            inner: string;
            outer: string;
        }>;
        startWindowUpstream: (spaceId: string) => Promise<{
            url: string;
            seen: () => Promise<{
                method: string;
                path: string;
                authorization: string;
                apiKey: string;
                team: string;
                headerNames: string[];
                line: string;
            }[]>;
            stop: () => Promise<import("../command-contracts.js").CommandResult>;
        }>;
        connectWindowUpstream: (spaceId: string) => Promise<import("../command-contracts.js").CommandResult>;
        probeFromOuterNetwork: (spaceId: string, script: string) => Promise<import("../command-contracts.js").CommandResult>;
        startBlockedName: (spaceId: string) => Promise<{
            alias: string;
            address: string;
            stop: () => Promise<import("../command-contracts.js").CommandResult>;
        }>;
        volumes: () => Promise<string[]>;
        logBytes: (spaceId: string) => Promise<number>;
    };
    owner: string;
};
