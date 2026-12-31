import type { Stats } from 'node:fs';
import type fs from 'node:fs/promises';
import type path from 'node:path';
import type { AuxiliaryAuthority, ExecutionControls, LeasedTransportContext, LocalGitOptions, PhaseControls, RunResult, TransportContext } from './network-execution-contracts.js';
type SubmoduleCloneOptions<Transfer extends {
    authority: AuxiliaryAuthority;
    context: LeasedTransportContext;
}> = {
    operationId: string;
    directory: string;
    childDirectory: string;
    childExists: boolean;
    gitlink: string;
    rawEndpoint: string;
    controls: ExecutionControls;
    deadline: number;
    fsImpl: typeof fs;
    pathImpl: typeof path;
    openTransport: (directory: string) => Promise<Transfer>;
    transferGit: (transfer: Transfer, args: string[], context: TransportContext, deadline: number, options: {
        ownAudit: boolean;
    }) => Promise<RunResult>;
    localGit: (directory: string, args: string[], controls: ExecutionControls, deadline: number, options?: LocalGitOptions & {
        rawOutput?: false;
    }) => Promise<string>;
    ensureParentDirectories: () => Promise<void>;
    findReferenceStore: () => Promise<string | null>;
    sameAuxiliaryAuthority: (left: AuxiliaryAuthority, right: AuxiliaryAuthority) => boolean;
    safeRevoke: (context: LeasedTransportContext | undefined, operationId: string) => Promise<boolean>;
    quarantineAndClean: (target: string, operationId: string, matches: (moved: string) => Promise<boolean>) => Promise<{
        removed: boolean;
    }>;
    directoryIdentity: (stats: Stats, birthtimeHolds: boolean) => string;
    operationError: (code: string, message: string, status: number) => Error;
    rethrow: (error: Error) => never;
    errorFields: (cause: unknown) => {
        cancelled?: unknown;
        timedOut?: unknown;
        code?: unknown;
    };
    occupied: <Value>(value: Value | undefined) => Value;
    phaseError: (controls: PhaseControls | undefined, deadline: number) => Error | null;
    awaitPhase: <Value>(work: () => Value | PromiseLike<Value>, controls: PhaseControls | undefined, deadline: number) => Promise<Value>;
    awaitMutation: <Value>(work: () => Promise<Value>, controls: PhaseControls | undefined, deadline: number, record: (value: Value) => void | Promise<void>) => Promise<Value>;
};
export declare function cloneSubmoduleCheckout<Transfer extends {
    authority: AuxiliaryAuthority;
    context: LeasedTransportContext;
}>({ operationId, directory, childDirectory, childExists, gitlink, rawEndpoint, controls, deadline, fsImpl, pathImpl, openTransport, transferGit, localGit, ensureParentDirectories, findReferenceStore, sameAuxiliaryAuthority, safeRevoke, quarantineAndClean, directoryIdentity, operationError, rethrow, errorFields, occupied, phaseError, awaitPhase, awaitMutation, }: SubmoduleCloneOptions<Transfer>): Promise<void>;
export {};
