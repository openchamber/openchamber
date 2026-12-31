import { SpaceError } from '../errors.js';
import type { CommandOptions, CommandResult, RunCommand } from '../command-contracts.js';
import type { DockerLabelledEntry, DockerResourceKind } from './docker-wire.js';
import type { SshConnections } from './ssh-connections.js';
export interface DockerEngineOptions {
    runCommand: RunCommand;
    dockerPath: string;
    dockerHost?: string | null;
    connections?: SshConnections | null;
}
export interface DockerRemovalFailure {
    kind: string;
    name: string;
    message: unknown;
}
interface DockerEntryFields {
    code?: unknown;
    message?: unknown;
    details?: unknown;
    errno?: unknown;
}
export declare const failureField: <Cause>(error: Cause, key: keyof DockerEntryFields) => DockerEntryFields[typeof key];
export declare const CHANGE_TIMEOUT_MS = 120000;
export declare const ROLLBACK_SETTLE_MS = 2000;
export declare const isInterrupted: <Cause>(error: Cause) => boolean;
export declare const entryLabels: (kind: string, entry: DockerLabelledEntry) => import("./docker-wire.js").DockerLabels | null | undefined;
export declare const entryName: (entry: DockerLabelledEntry) => string;
export declare const pause: (milliseconds: number) => Promise<void>;
export declare function createDockerEngine({ runCommand, dockerPath, dockerHost, connections }: DockerEngineOptions): {
    run: (args: string[], timeoutMs: number, options?: CommandOptions, spaceId?: string | null) => Promise<CommandResult>;
    docker: (args: string[], timeoutMs: number) => Promise<string>;
    failure: (args: string[], result: CommandResult) => SpaceError<null, string>;
    inspect: <Kind extends DockerResourceKind>(kind: Kind, name: string) => Promise<import("./docker-wire.js").DockerInspectEntries[Kind] | null>;
    findByLabel: <Kind extends DockerResourceKind>(kind: Kind, filters: string[]) => Promise<import("./docker-wire.js").DockerInspectEntries[Kind][]>;
    removeOne: (kind: string, name: string) => Promise<DockerRemovalFailure | null>;
    removeStoppedContainer: (nameOrId: string) => Promise<DockerRemovalFailure | null>;
    removeByName: (names: [DockerResourceKind, string][]) => Promise<DockerRemovalFailure[]>;
    argsFor: (args: string[]) => string[];
};
export type DockerEngine = ReturnType<typeof createDockerEngine>;
export {};
