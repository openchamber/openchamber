import type { createDockerPlace } from './places/docker.js';
import type { CommandOptions, CommandResult } from './command-contracts.js';
type DockerPlace = ReturnType<typeof createDockerPlace>;
export type PlaceSpace = Awaited<ReturnType<DockerPlace['list']>>[number];
export interface SpaceSpec {
    id: string;
    name: string;
    project: string;
    created: string;
    memoryBytes: number;
}
export interface SpacePlace {
    id: string;
    machine?: string | null;
    list: () => Promise<PlaceSpace[]>;
    create: (spec: SpaceSpec, options: {
        onStep?: ((step: string) => void) | undefined;
        startConfig: string | null;
    }) => Promise<void>;
    remove: DockerPlace['remove'];
    verify: (spaceId: string) => Promise<{
        check: string;
        message: string;
    }[]>;
    stop: (spaceId: string) => Promise<void>;
    start: (spaceId: string) => Promise<void>;
    exec: (spaceId: string, argv: string[], options?: CommandOptions & {
        target?: string;
    }) => Promise<CommandResult>;
    execArgv: (spaceId: string) => Promise<string[]>;
    connect: DockerPlace['connect'];
}
export interface RememberedSpace {
    id: string;
    placeId: string;
    name: string;
    project: string;
    created: string;
}
export interface SpaceTarget {
    placeId?: string | undefined;
    spaceId: string;
}
export interface SpaceManagerOptions {
    registry: {
        get: (placeId: string | undefined) => SpacePlace | null;
        list: () => SpacePlace[];
    };
    locate?: (spaceId: string) => Promise<string | null>;
    recall?: () => Promise<RememberedSpace[]>;
    now?: () => Date;
}
export declare const PLACE_RETRY_BASE_MS = 15000;
export declare const PLACE_RETRY_CAP_MS: number;
export declare function createSpaceManager({ registry, locate, recall, now }: SpaceManagerOptions): {
    createSpace: ({ placeId, projectDirectory, name, id, onStep, startConfig }: {
        placeId: string | undefined;
        projectDirectory: string;
        name: string;
        id?: string;
        onStep?: (step: string) => void;
        startConfig?: string | null;
    }) => Promise<{
        id: string;
        name: string;
        project: string;
        created: string;
        memoryBytes: number;
        placeId: string;
    }>;
    listSpaces: ({ placeId }: {
        placeId: string;
    }) => Promise<{
        id: string;
        name: string;
        project: string;
        created: string;
        state: string;
        stoppedIdle: boolean;
        gatekeeperRunning: boolean;
        orphans: {
            kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
            name: string;
        }[];
        damaged: boolean;
        missing: string[];
        placeId: string;
    }[]>;
    listAllSpaces: () => Promise<{
        spaces: ({
            id: string;
            placeId: string;
            name: string;
            project: string;
            created: string;
            state: string;
            stoppedIdle: boolean;
            gatekeeperRunning: boolean;
            orphans: never[];
            damaged: boolean;
            missing: never[];
        } | ({
            id: string;
            name: string;
            project: string;
            created: string;
            state: string;
            stoppedIdle: boolean;
            gatekeeperRunning: boolean;
            orphans: {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
            damaged: boolean;
            missing: string[];
        } & {
            placeId: string;
        }))[];
        unavailable: {
            placeId: string;
            failure: unknown;
        }[];
    }>;
    stopSpace: ({ placeId, spaceId }: SpaceTarget) => Promise<void>;
    startSpace: ({ placeId, spaceId }: SpaceTarget) => Promise<void>;
    removeSpace: ({ placeId, spaceId }: SpaceTarget) => Promise<{
        removed: {
            kind: import("./places/docker-wire.js").DockerResourceKind;
            name: string;
        }[];
        failed: import("./places/docker-engine.js").DockerRemovalFailure[];
    }>;
    placeOf: (spaceId: string) => Promise<SpacePlace>;
    exec: (spaceId: string, argv: string[], options?: CommandOptions & {
        target?: string;
    }) => Promise<CommandResult>;
    execArgv: (spaceId: string) => Promise<string[]>;
    connect: (spaceId: string) => Promise<import("./run-command.js").CommandStream>;
    verify: (spaceId: string) => Promise<{
        check: string;
        message: string;
    }[]>;
};
export {};
