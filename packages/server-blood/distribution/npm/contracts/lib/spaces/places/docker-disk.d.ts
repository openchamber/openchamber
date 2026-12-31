import type { RunCommand } from '../command-contracts.js';
import type { DockerEngine } from './docker-engine.js';
import type { createDockerTools } from './docker-tools.js';
export declare const parseDockerSize: (text: string | null | undefined) => number;
export interface ImagePullState {
    pulling: boolean;
    failure: {
        code: unknown;
        message: unknown;
    } | null;
}
export interface KeptResource {
    kind: string;
    name: string;
    reason: 'in_use' | 'failed';
    message: unknown;
}
export interface DockerDiskOptions {
    engine: DockerEngine;
    runCommand: RunCommand;
    colimaPath: string | null;
    owner: string;
    image: string;
    retiredImages?: string[];
    tools: ReturnType<typeof createDockerTools>;
    imagePullState?: () => ImagePullState;
}
export declare function createDockerDisk({ engine, runCommand, colimaPath, owner, image, retiredImages, tools, imagePullState }: DockerDiskOptions): {
    read: () => Promise<{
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
    cleanUp: () => Promise<{
        freedBytes: number;
        kept: KeptResource[];
        machine: {
            state: string;
            message?: undefined;
        } | {
            state: string;
            message: {};
        };
    }>;
};
