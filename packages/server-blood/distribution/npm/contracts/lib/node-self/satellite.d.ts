import { z } from 'zod';
import { RESOLVED_WORKTREE_START_COMMIT } from '../git/service-contracts.js';
export declare const SATELLITE_FETCH_INTERVAL_MS: number;
export declare const MAX_SATELLITE_PROJECTS = 50;
export declare const SATELLITE_STATES: readonly ['cloning', 'ready', 'needs_sign_in', 'failed'];
export type SatelliteState = (typeof SATELLITE_STATES)[number];
export interface SatelliteStatus {
    identity: string;
    directory: string | null;
    state: SatelliteState;
    fetchedAt: string | null;
    error: string | null;
    prefix?: string;
}
export type GitOutcome<Success extends object = object> = ({
    ok: true;
} & Success) | {
    ok: false;
    message: string;
};
type SatelliteStart = {
    commit: string;
    ref: string;
};
export interface SatelliteGit {
    clone: (cloneUrl: string, directory: string, signal: AbortSignal) => Promise<GitOutcome>;
    fetch: (directory: string, identity: string, signal: AbortSignal) => Promise<GitOutcome<{
        prefix: string;
        start: SatelliteStart | null;
    }>>;
    localStart: (directory: string, identity: string, startRef?: string) => Promise<SatelliteStart | null>;
    identityOf: (directory: string) => Promise<string | null>;
    topLevel: (directory: string) => Promise<string | null>;
}
export declare const isSignInFailure: (message: string) => boolean;
export declare const satelliteProjectSchema: z.ZodObject<{
    identity: z.ZodString;
    cloneUrl: z.ZodString;
    prefix: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type SatelliteProject = z.infer<typeof satelliteProjectSchema>;
export declare const isAcceptedCloneUrl: ({ identity, cloneUrl }: SatelliteProject) => boolean;
export interface SatelliteDependencies {
    storeFile: string;
    projectsRoot: () => Promise<string>;
    knownProjects: () => Promise<{
        path: string;
        identity: string | null;
    }[]>;
    registerProject: (directory: string, label: string) => Promise<void>;
    git: SatelliteGit;
    exists?: (target: string) => Promise<boolean>;
    onChange?: () => void;
    now?: () => number;
    setTimer?: (callback: () => void, milliseconds: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
    logger?: Pick<Console, 'warn'>;
    isBlocked?: () => boolean;
}
export declare function createSatellites({ storeFile, projectsRoot, knownProjects, registerProject, git, exists, onChange, now, setTimer, clearTimer, logger, isBlocked }: SatelliteDependencies): {
    start: () => Promise<void>;
    apply: (hub: string, projects: SatelliteProject[]) => Promise<SatelliteStatus[]>;
    status: () => SatelliteStatus[];
    startSessionIn: (directory: string, startRef?: string, existing?: boolean) => Promise<{
        root: string;
        source: SatelliteStart | null;
    } | null>;
    policyChanged: () => void;
    close: () => void;
    settled: () => Promise<unknown>;
};
export type Satellites = ReturnType<typeof createSatellites>;
export declare const setActiveSatellites: (satellites: Satellites | null) => void;
export interface SatelliteWorktreeInput {
    mode: 'new' | 'existing';
    name: string;
    branchName?: string;
    startRef?: string;
    [RESOLVED_WORKTREE_START_COMMIT]?: string;
    existingBranch?: string;
    setUpstream?: boolean;
}
export declare const satelliteWorktreeInput: <Input extends SatelliteWorktreeInput>(directory: string, input: Input | null, { satellites, now }?: {
    satellites?: Satellites | null;
    now?: () => number;
}) => Promise<Input | SatelliteWorktreeInput | null>;
export type SatelliteWorktreeCreator = (directory: string, input: {
    mode: 'new';
    startRef: string;
    [RESOLVED_WORKTREE_START_COMMIT]: string;
}) => Promise<{
    path: string;
}>;
export declare const shareWorktreeCreation: <Routes extends {
    createWorktree?: SatelliteWorktreeCreator;
} | null | undefined>(routes: Routes) => Routes;
export declare const satelliteSessionDirectory: (directory: string, { satellites, create, waitReady, startIn }: {
    satellites?: Satellites | null;
    create?: SatelliteWorktreeCreator | null;
    waitReady: (worktree: string) => Promise<void>;
    startIn: (directory: string, worktreeRoot: string) => Promise<string>;
}) => Promise<string | null>;
export {};
