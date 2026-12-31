import type { CommandOptions, RunCommand } from '../command-contracts.js';
import type { HardeningViolation } from '../hardening.js';
import { openCommandStream as openCommandStreamProcess } from '../run-command.js';
import type { ToolsSource } from '../tools.js';
import type { DockerRemovalFailure } from './docker-engine.js';
import type { SshConnections } from './ssh-connections.js';
import type { DockerResourceKind } from './docker-wire.js';
export declare const DOCKER_SSH_PLACE_ID = "docker-ssh";
export declare const SPACE_BASE_IMAGE = "node@sha256:3d27e5c11e5786e309ec3e03f93ae536eb36e6e5eb3714d5eb3300a36157add0";
export declare const RETIRED_SPACE_BASE_IMAGES: string[];
export interface ExecOptions extends CommandOptions {
    target?: string;
}
export interface SpaceSpec {
    id: string;
    name: string;
    project: string;
    created: string;
    memoryBytes: number;
}
export interface DockerPlaceOptions {
    runCommand: RunCommand;
    openCommandStream?: typeof openCommandStreamProcess;
    dockerPath: string;
    dockerHost?: string | null;
    connections?: SshConnections | null;
    id?: string;
    colimaPath?: string | null;
    owner: string;
    toolsSource: ToolsSource;
    wait?: (milliseconds: number) => Promise<void>;
    now?: () => Date;
}
export declare function createDockerPlace({ runCommand, openCommandStream, dockerPath, dockerHost, connections, id, colimaPath, owner, toolsSource, wait, now }: DockerPlaceOptions): {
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
    create: ({ id, name, project, created, memoryBytes }: SpaceSpec, { onStep, startConfig }?: {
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
    exec: (spaceId: string, argv: string[], options?: ExecOptions) => Promise<import("../command-contracts.js").CommandResult>;
    execArgv: (spaceId: string) => Promise<[string, ...string[]]>;
    connect: (spaceId: string) => Promise<import("../run-command.js").CommandStream>;
    stop: (spaceId: string) => Promise<void>;
    start: (spaceId: string) => Promise<void>;
    remove: (spaceId: string) => Promise<{
        removed: {
            kind: DockerResourceKind;
            name: string;
        }[];
        failed: DockerRemovalFailure[];
    }>;
    verify: (spaceId: string) => Promise<HardeningViolation[]>;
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
