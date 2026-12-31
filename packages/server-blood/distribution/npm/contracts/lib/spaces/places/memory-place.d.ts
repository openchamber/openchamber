import net from 'node:net';
import type { SpaceSpec } from '../manager.js';
import type { CommandOptions } from '../command-contracts.js';
export declare function createMemoryPlace({ id }?: {
    id?: string | undefined;
}): {
    id: string;
    check: () => Promise<{
        available: boolean;
        version: string;
        os: string;
        arch: string;
        hostIsolation: boolean;
    }>;
    pullImage: () => Promise<void>;
    imagePulling: () => boolean;
    create: ({ id: spaceId, name, project, created }: Pick<SpaceSpec, 'id' | 'name' | 'project' | 'created'>) => Promise<void>;
    list: () => Promise<{
        id: string;
        name: string;
        project: string;
        created: string;
        state: 'running' | 'exited';
        stoppedIdle: boolean;
        gatekeeperRunning: boolean;
        orphans: {
            kind: string;
            name: string;
        }[];
        damaged: boolean;
        missing: string[];
    }[]>;
    exec: (spaceId: string, argv: string[], options?: CommandOptions & {
        target?: string;
    }) => Promise<{
        code: number;
        stdout: string;
        stderr: string;
    }>;
    execArgv: (spaceId: string) => Promise<string[]>;
    connect: (spaceId: string) => Promise<net.Socket>;
    stop: (spaceId: string) => Promise<void>;
    start: (spaceId: string) => Promise<void>;
    remove: (spaceId: string) => Promise<{
        removed: {
            kind: string;
            name: string;
        }[];
        failed: never[];
    }>;
    verify: (spaceId: string) => Promise<never[]>;
};
