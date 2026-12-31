import { createSpaceWebSocketForwarder } from './websocket.js';
import { createDockerPlace } from './places/docker.js';
import { openCommandStream as openCommandStreamProcess } from './run-command.js';
import type { RunCommand } from './command-contracts.js';
import type { InsideRequest, InsideResponse } from '../upstreams/forwarder.js';
import type { SpaceJourneyOptions } from './journey.js';
import type { LoginKeeperOptions } from './login-keeper.js';
import type { HostCatalogOptions } from './host-catalog.js';
import type { createSpaceArchive } from './space-archive.js';
import type { SpaceEventSourcesOptions } from './space-events.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { RequestOriginChecker } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
type RequestInside = (spaceId: string, request: InsideRequest) => Promise<InsideResponse>;
type GlobalEventHub = ReturnType<typeof createGlobalMessageStreamHub>;
type SpaceSockets = ReturnType<typeof createSpaceWebSocketForwarder>;
export interface SpacesHostOptions {
    dataDir: string;
    dockerPath?: string;
    colimaPath?: string | null;
    findProgram?: (name: string) => string | null;
    sshDockerHost?: string | null;
    gitPath?: string;
    hostEnvironment?: NodeJS.ProcessEnv;
    listProjectDirectories?: () => Promise<string[]>;
    readIdleStop?: SpaceJourneyOptions<string, unknown>['readIdleStop'];
    saveIdleStop?: SpaceJourneyOptions<string, unknown>['saveIdleStop'];
    readPermissionDefault?: SpaceJourneyOptions<string, unknown>['readPermissionDefault'];
    archive?: Pick<ReturnType<typeof createSpaceArchive>, 'saveChats'> | null;
    readHostLogin?: LoginKeeperOptions['readLogin'];
    renewHostLogin?: LoginKeeperOptions['renewLogin'];
    loginWindowOf?: SpaceJourneyOptions<string, unknown>['loginWindowOf'];
    hostProviders?: SpaceJourneyOptions<string, unknown>['hostProviders'] | null;
    readHostCatalog?: HostCatalogOptions['readCatalog'];
    userAgent?: string;
    runCommand?: RunCommand;
    openCommandStream?: typeof openCommandStreamProcess;
    place?: ReturnType<typeof createDockerPlace> | null;
    logger?: Pick<Console, 'warn'> & Partial<Pick<Console, 'info'>>;
    now?: () => number;
    setTimer?: (callback: () => void, milliseconds: number) => ReturnType<typeof setInterval>;
    clearTimer?: (timer: ReturnType<typeof setInterval>) => void;
}
export declare const restartOpenCodeInside: (requestInside: RequestInside, spaceId: string) => Promise<void>;
export declare function readOrCreateOwner(dataDir: string): string;
export declare function createSpacesHost({ dataDir, dockerPath, colimaPath, findProgram, sshDockerHost, gitPath, hostEnvironment, listProjectDirectories, readIdleStop, saveIdleStop, readPermissionDefault, archive, readHostLogin, renewHostLogin, loginWindowOf, hostProviders, readHostCatalog, userAgent, runCommand, openCommandStream, place, logger, now, setTimer, clearTimer, }: SpacesHostOptions): {
    manager: {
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
        stopSpace: ({ placeId, spaceId }: import("./manager.js").SpaceTarget) => Promise<void>;
        startSpace: ({ placeId, spaceId }: import("./manager.js").SpaceTarget) => Promise<void>;
        removeSpace: ({ placeId, spaceId }: import("./manager.js").SpaceTarget) => Promise<{
            removed: {
                kind: import("./places/docker-wire.js").DockerResourceKind;
                name: string;
            }[];
            failed: import("./places/docker-engine.js").DockerRemovalFailure[];
        }>;
        placeOf: (spaceId: string) => Promise<import("./manager.js").SpacePlace>;
        exec: (spaceId: string, argv: string[], options?: import("./command-contracts.js").CommandOptions & {
            target?: string;
        }) => Promise<import("./command-contracts.js").CommandResult>;
        execArgv: (spaceId: string) => Promise<string[]>;
        connect: (spaceId: string) => Promise<import("./run-command.js").CommandStream>;
        verify: (spaceId: string) => Promise<{
            check: string;
            message: string;
        }[]>;
    };
    dispatcher: {
        middleware: import("../shared/http-contracts.js").RequestHandler;
        validateDirectoryHeaders: import("../shared/http-contracts.js").RequestHandler;
        close: () => void;
        isSpaceDirectory: typeof import("./dispatcher.js").isSpaceDirectory;
        isSpaceRequest: typeof import("./dispatcher.js").isSpaceRequest;
        requestInside: (id: string, { method, path: requestPath, headers, body, timeoutMs }: InsideRequest) => Promise<InsideResponse>;
        spaceSessions: {
            isKnownSpace: (spaceId: string) => Promise<boolean>;
            cookieFor: (spaceId: string) => Promise<string>;
            renew: (spaceId: string) => Promise<string>;
        };
    };
    index: {
        isHostSessionId: <Id>(id: Id) => boolean;
        claimedBy: <Id>(id: Id) => string | null;
        observeHostRecords: <Record>(records: Record[]) => void;
        observeHostEvent: <Payload>(payload: Payload) => void;
        acceptSpaceList<Record>(spaceId: string, records: Record[], { complete }: {
            complete: boolean;
        }): import("./space-sessions.js").SpaceSessionList;
        markUnreachable: (spaceId: string) => import("./space-sessions.js").SpaceSessionList;
        forget: (key: string) => void;
        acceptSpaceEvent: <Payload>(key: string, payload: Payload) => boolean;
        spaceSessionDropCode: <Id, Directory = null>(key: string, sessionId: Id, directory?: Directory | null) => string | null;
        snapshot: () => import("./space-sessions.js").SpaceSessionList[];
    };
    journey: {
        createSpace: <Request>(request: Request) => Promise<{
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string | undefined;
            machine: string | null;
            projectDirectory: string;
            directory: string;
            projectFolder: {
                path: string;
                found: null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            };
            history: string;
            setup: {
                state: string;
                total: number;
            } | null;
            grants: never[];
            accessFailures: never[];
            access: null;
            needsAccess: never[];
            damaged: boolean;
            damage: null;
            missing: never[];
            orphans: never[];
        }>;
        listSpaces: ({ access }?: {
            access?: boolean | undefined;
        }) => Promise<({
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string | undefined;
            machine: string | null;
            projectDirectory: string;
            directory: string;
            projectFolder: {
                path: string;
                found: null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            };
            history: string;
            setup: {
                state: string;
                total: number;
            } | null;
            grants: never[];
            accessFailures: never[];
            access: null;
            needsAccess: never[];
            damaged: boolean;
            damage: null;
            missing: never[];
            orphans: never[];
        } | {
            access: null;
            needsAccess: never[];
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
        } | {
            access: string;
            needsAccess: string[];
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
        })[]>;
        setTaskTitle: <Title>(spaceId: string, title: Title) => Promise<{
            applied: boolean;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
        }>;
        startSpace: (spaceId: string) => Promise<{
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string | undefined;
            machine: string | null;
            projectDirectory: string;
            directory: string;
            projectFolder: {
                path: string;
                found: null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            };
            history: string;
            setup: {
                state: string;
                total: number;
            } | null;
            grants: never[];
            accessFailures: never[];
            access: null;
            damaged: boolean;
            damage: null;
            missing: never[];
            orphans: never[];
            networkRestored: boolean;
            grantsRestored: string[];
            needsAccess: string[];
        } | {
            access: null;
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
            networkRestored: boolean;
            grantsRestored: string[];
            needsAccess: string[];
        } | {
            access: string;
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
            networkRestored: boolean;
            grantsRestored: string[];
            needsAccess: string[];
        }>;
        stopSpace: (spaceId: string) => Promise<{
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string | undefined;
            machine: string | null;
            projectDirectory: string;
            directory: string;
            projectFolder: {
                path: string;
                found: null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            };
            history: string;
            setup: {
                state: string;
                total: number;
            } | null;
            grants: never[];
            accessFailures: never[];
            access: null;
            needsAccess: never[];
            damaged: boolean;
            damage: null;
            missing: never[];
            orphans: never[];
        } | {
            access: null;
            needsAccess: never[];
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
        } | {
            access: string;
            needsAccess: string[];
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
        }>;
        restartSpace: (spaceId: string) => Promise<{
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string | undefined;
            machine: string | null;
            projectDirectory: string;
            directory: string;
            projectFolder: {
                path: string;
                found: null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            };
            history: string;
            setup: {
                state: string;
                total: number;
            } | null;
            grants: never[];
            accessFailures: never[];
            access: null;
            damaged: boolean;
            damage: null;
            missing: never[];
            orphans: never[];
            networkRestored: boolean;
            grantsRestored: string[];
            needsAccess: string[];
        } | {
            access: null;
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
            networkRestored: boolean;
            grantsRestored: string[];
            needsAccess: string[];
        } | {
            access: string;
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
            networkRestored: boolean;
            grantsRestored: string[];
            needsAccess: string[];
        }>;
        restartOpenCode: (spaceId: string) => Promise<{
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string | undefined;
            machine: string | null;
            projectDirectory: string;
            directory: string;
            projectFolder: {
                path: string;
                found: null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            };
            history: string;
            setup: {
                state: string;
                total: number;
            } | null;
            grants: never[];
            accessFailures: never[];
            access: null;
            needsAccess: never[];
            damaged: boolean;
            damage: null;
            missing: never[];
            orphans: never[];
        } | {
            access: null;
            needsAccess: never[];
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
        } | {
            access: string;
            needsAccess: string[];
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
        }>;
        removeSpace: (spaceId: string, options?: {
            allowUnsaved?: boolean;
        } | undefined) => Promise<{
            removed: boolean;
            refsRemoved: boolean | null;
            failures: import("./journey.js").JourneyFailure[];
            id: string;
            chats: {
                saved: number;
                tooLarge: string[];
                failed: number;
                listed: boolean;
            } | null;
        }>;
        stopAllSpaces: () => Promise<{
            stopped: {
                id: string;
                name: string;
            }[];
            stillRunning: {
                code: unknown;
                message: unknown;
                details: unknown;
                cleanup?: import("./journey.js").JourneyFailure[];
                id: string;
                name: string;
            }[];
            unknown?: undefined;
        } | {
            stopped: {
                id: string;
                name: string;
            }[];
            stillRunning: {
                code: unknown;
                message: unknown;
                details: unknown;
                cleanup?: import("./journey.js").JourneyFailure[];
                id: string;
                name: string;
            }[];
            unknown: import("./journey.js").JourneyFailure;
        }>;
        reopen: () => void;
        isIdle: () => boolean;
        grantAccess: <Request>(spaceId: string, request: Request) => Promise<{
            grant: {
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            };
        }>;
        sayLogin: (spaceId: string, grant: {
            kind: "login";
            id: string;
            provider: string;
            method: string;
        }, login: import("../opencode/auth.js").StoredLogin) => Promise<boolean | null>;
        readHostLogins: () => Promise<{
            logins: {
                provider: string;
                method: string;
                expires: string | null;
                state: string;
            }[];
        }>;
        readHostCustomProviders: (directory: string | null) => Promise<{
            providers: {
                id: string;
                name: string;
                package: string | undefined;
                baseURL: {} | null;
                loopback: boolean;
                models: string[];
                hasKey: boolean;
                supported: boolean;
            }[];
        }>;
        readHostCatalogProviders: (directory: string | null) => Promise<{
            providers: {
                id: string;
                name: string;
                supported: boolean;
                storedKey: boolean;
                storedLogin: boolean;
            }[];
        }>;
        openDomain: <Request>(spaceId: string, request: Request) => Promise<{
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            };
        }>;
        restoreLostGrants: () => Promise<void>;
        readJournal: (spaceId: string) => Promise<{
            records: {
                at: string;
                listener: string;
                host: string;
                port: number;
                decision: string;
            }[];
            dropped: number;
            since: string;
        }>;
        previewApply: (spaceId: string) => Promise<{
            changedPaths: number;
            changedBytes: number;
            nestedRepositories: import("./code-out-contracts.js").ReportedPaths;
            newBytes: number;
            unmerged: import("./code-out-contracts.js").ReportedPaths;
            changesRoute: 'closed' | 'open';
            result: string | null;
            lastApplied: string | null;
            newPaths: number | null;
            newPathsOverLimit: boolean;
            newPathsUndecided: boolean;
            interruptedApply: boolean;
        }>;
        applySpace: <Request>(spaceId: string, request: Request) => Promise<{
            brought: import("./code-out-contracts.js").CodeOutSummary;
            applied: {
                status: 'nothing_to_apply';
            } | {
                status: 'applied';
                appliedPaths: number;
                remembered: boolean;
                nestedRepositories: import("./code-out-contracts.js").ReportedPaths;
                conflicted: import("./code-out-contracts.js").ReportedPaths;
            } | {
                branch: string;
                commit: string;
                status: string;
            };
            removal: {
                removed: boolean;
                refsRemoved: boolean | null;
                failures: import("./journey.js").JourneyFailure[];
                id: string;
                chats: {
                    saved: number;
                    tooLarge: string[];
                    failed: number;
                    listed: boolean;
                } | null;
            } | null;
            kept: import("./journey.js").JourneyFailure | null;
        }>;
        readIdleStopSetting: () => Promise<{
            enabled: boolean;
            hours: number;
        }>;
        changeIdleStop: <Request>(request: Request) => Promise<{
            enabled: boolean;
            hours: number;
        }>;
        changePermissionDefault: (value: Parameters<typeof import("./space-permission-default.js").permissionDefaultOf>[0]) => Promise<void>;
        runSetup: <Request>(spaceId: string, request: Request) => Promise<{
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string | undefined;
            machine: string | null;
            projectDirectory: string;
            directory: string;
            projectFolder: {
                path: string;
                found: null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            };
            history: string;
            setup: {
                state: string;
                total: number;
            } | null;
            grants: never[];
            accessFailures: never[];
            access: null;
            needsAccess: never[];
            damaged: boolean;
            damage: null;
            missing: never[];
            orphans: never[];
        } | {
            access: null;
            needsAccess: never[];
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
        } | {
            access: string;
            needsAccess: string[];
            id: string;
            name: string;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            placeId: string;
            machine: string | null;
            projectDirectory: string | null;
            directory: string | null;
            projectFolder: {
                path: string | null;
                found: boolean | null;
            };
            created: string;
            state: string;
            stoppedIdle: boolean;
            step: string | null;
            failure: import("./journey.js").JourneyFailure | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            } | null;
            history: string;
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | null;
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
                url: string;
            } | {
                kind: "domain";
                id: string;
                upstream: string;
                url: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
                url: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
                url: string;
            })[];
            accessFailures: (import("./journey.js").JourneyFailure & {
                provider: string;
            })[];
            damaged: boolean;
            damage: string | null;
            missing: string[] | never[];
            orphans: never[] | {
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
        }>;
        readSetup: (spaceId: string) => Promise<{
            setup: {
                state: string;
                index: number;
                total: number;
                command: string | undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                total: number;
                index?: undefined;
                command?: undefined;
                exitCode?: undefined;
                timedOut?: undefined;
                startedAt?: undefined;
                finishedAt?: undefined;
            } | {
                state: string;
                index: number;
                total: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                startedAt: string | null;
                finishedAt: string;
            } | {
                state: string;
                total: number;
            } | null;
            output: string | null;
        }>;
        readDisk: (placeId: string) => Promise<{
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
        cleanUpDisk: (placeId: string) => Promise<{
            freedBytes: number;
            kept: {
                kind: string;
                reason: "failed" | "in_use";
            }[];
            disk: {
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
            };
        }>;
        pullImage: (placeId: string) => Promise<{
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
    };
    openCodeFetchFor: (spaceId: string) => (url: string | URL, { method, signal }?: {
        method?: string;
        signal?: AbortSignal | null;
    }) => Promise<Response>;
    places: () => {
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
        create: ({ id, name, project, created, memoryBytes }: import("./places/docker.js").SpaceSpec, { onStep, startConfig }?: {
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
                kind: keyof import("./places/docker-wire.js").DockerInspectEntries;
                name: string;
            }[];
            damaged: boolean;
            missing: string[];
        }[]>;
        exec: (spaceId: string, argv: string[], options?: import("./places/docker.js").ExecOptions) => Promise<import("./command-contracts.js").CommandResult>;
        execArgv: (spaceId: string) => Promise<[string, ...string[]]>;
        connect: (spaceId: string) => Promise<import("./run-command.js").CommandStream>;
        stop: (spaceId: string) => Promise<void>;
        start: (spaceId: string) => Promise<void>;
        remove: (spaceId: string) => Promise<{
            removed: {
                kind: import("./places/docker-wire.js").DockerResourceKind;
                name: string;
            }[];
            failed: import("./places/docker-engine.js").DockerRemovalFailure[];
        }>;
        verify: (spaceId: string) => Promise<import("./hardening.js").HardeningViolation[]>;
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
            kept: import("./places/docker-disk.js").KeptResource[];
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
    }[];
    dockerSetup: {
        describe: (checked: import("./places/docker-setup.js").DockerCheck) => Promise<{
            remedy: string | null;
            job: import("./places/docker-setup.js").DockerSetupJob | null;
            memory: {
                bytes: number;
                engine: string;
                low: boolean;
            } | null;
        }>;
        start: (action: string) => Promise<import("./places/docker-setup.js").DockerSetupJob>;
        readJob: () => import("./places/docker-setup.js").DockerSetupJob | null;
    };
    localPlaceId: string;
    middleware: import("../shared/http-contracts.js").RequestHandler;
    prepareUpgrades: ({ uiAuthController, isRequestOriginAllowed }: {
        uiAuthController: ReturnType<typeof createUiAuth> | null;
        isRequestOriginAllowed: RequestOriginChecker;
    }) => void;
    upgradeHandler: (...args: Parameters<SpaceSockets['upgradeHandler']>) => void | undefined;
    startEvents: (globalEventHub: GlobalEventHub, { broadcastUiEvent }?: Pick<SpaceEventSourcesOptions, 'broadcastUiEvent'>) => Promise<void>;
    keepLoginsFresh: () => Promise<void>;
    mergeSessionList: <Payload>(hostPayload: Payload) => Promise<Payload | unknown[]>;
    skipsBodyParsing: (req: Parameters<typeof import("./dispatcher.js").isSpaceRequest>[0]) => boolean;
    refuseDirectory: (candidate: Parameters<typeof import("./dispatcher.js").isSpaceDirectory>[0]) => "A directory under /spaces/ belongs to an isolated space and is named in the query or the directory header of a request to it" | null;
    close: () => void;
};
export {};
