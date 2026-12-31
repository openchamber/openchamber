import type { Duplex } from 'node:stream';
import type { CommandOptions, CommandResult } from '../command-contracts.js';
import type { SpaceSpec } from '../manager.js';
import type { DockerRemovalFailure } from './docker-engine.js';
export interface ContractPlace {
    id: string;
    check: () => Promise<{
        available: boolean;
    }>;
    create: (spec: SpaceSpec) => Promise<void>;
    list: () => Promise<{
        id: unknown;
    }[]>;
    exec: (spaceId: string, argv: string[], options?: CommandOptions & {
        target?: string;
    }) => Promise<CommandResult>;
    execArgv: (spaceId: string) => Promise<string[]>;
    connect: (spaceId: string) => Promise<Duplex>;
    stop: (spaceId: string) => Promise<void>;
    start: (spaceId: string) => Promise<void>;
    remove: (spaceId: string) => Promise<{
        failed: DockerRemovalFailure[];
    }>;
    verify: (spaceId: string) => Promise<{
        check: string;
        message: string;
    }[]>;
}
export interface PlaceContractSuiteOptions {
    enabled?: boolean;
    setup: () => Promise<{
        place: ContractPlace;
        dispose: () => Promise<void>;
    }>;
}
export declare function runPlaceContractSuite(title: string, { enabled, setup }: PlaceContractSuiteOptions): void;
