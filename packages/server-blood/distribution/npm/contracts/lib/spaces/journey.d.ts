import path from 'node:path';
import type { z } from 'zod';
import { idleStopSchema } from './idle-stop.js';
import { permissionDefaultOf } from './space-permission-default.js';
import { loginGrantOf } from './space-opencode.js';
import type { StoredLogin } from '../opencode/auth.js';
import type { createSpaceManager } from './manager.js';
import type { createDockerPlace } from './places/docker.js';
import type { createPlaceRegistry } from './places/registry.js';
import type { createGatekeeperChannel } from './gatekeeper-channel.js';
import type { createCodeIn } from './code-in.js';
import type { createCodeOut } from './code-out.js';
import type { createSpaceRecords } from './space-records.js';
import type { createSpaceOpenCode } from './space-opencode.js';
import type { createSpaceServerChannel } from './space-server.js';
import type { createHostProviders } from './host-providers.js';
import type { createHostCatalog } from './host-catalog.js';
import type { SpaceGrant as Grant } from './space-records.js';
type LoginGrant = Extract<Grant, {
    kind: 'login';
}>;
type IdleStop = z.infer<typeof idleStopSchema>;
type PermissionDefault = ReturnType<typeof permissionDefaultOf>;
type SpaceManager = ReturnType<typeof createSpaceManager>;
type ListedSpace = Awaited<ReturnType<SpaceManager['listAllSpaces']>>['spaces'][number];
export interface JourneyFailure {
    code: unknown;
    message: unknown;
    details: unknown;
    cleanup?: JourneyFailure[];
}
export interface SpaceJourneyOptions<HostSecret, ArchivedChats> {
    manager: SpaceManager;
    places: ReturnType<typeof createPlaceRegistry<ReturnType<typeof createDockerPlace>>>;
    gatekeeper: ReturnType<typeof createGatekeeperChannel>;
    codeIn: ReturnType<typeof createCodeIn>;
    codeOut: ReturnType<typeof createCodeOut>;
    records: ReturnType<typeof createSpaceRecords>;
    spaceOpenCode: ReturnType<typeof createSpaceOpenCode>;
    serverInside: ReturnType<typeof createSpaceServerChannel>;
    restartOpenCodeInside: (spaceId: string) => Promise<void>;
    listProjectDirectories: () => Promise<string[]>;
    archiveChats?: ((request: {
        spaceId: string;
        name: ListedSpace['name'];
        projectDirectory: string | null;
        running: boolean;
        allowUnsaved: boolean;
    }) => Promise<ArchivedChats>) | null;
    readHostSecret?: (name: string) => HostSecret | undefined;
    readHostLogin?: (provider: string) => Promise<StoredLogin | null>;
    loginWindowOf?: typeof loginGrantOf | undefined;
    hostProviders?: ReturnType<typeof createHostProviders>;
    hostCatalog?: ReturnType<typeof createHostCatalog>;
    readIdleStop?: (() => Promise<IdleStop>) | undefined;
    saveIdleStop?: ((setting: IdleStop) => Promise<void | object>) | undefined;
    readPermissionDefault?: (() => Promise<PermissionDefault>) | undefined;
    folderExists?: (directory: string) => Promise<boolean>;
    resolveDirectory?: typeof path.resolve;
    announce?: (spaceId: string, payload: {
        type: string;
        properties: object;
    }) => void;
    onSpacesChanged?: () => void;
    logger?: Pick<Console, 'warn'> & Partial<Pick<Console, 'info'>>;
    now?: () => Date;
}
export declare function createSpaceJourney<HostSecret, ArchivedChats>({ manager, places, gatekeeper, codeIn, codeOut, records, spaceOpenCode, serverInside, restartOpenCodeInside, listProjectDirectories, archiveChats, readHostSecret, readHostLogin, loginWindowOf, hostProviders, hostCatalog, readIdleStop, saveIdleStop, readPermissionDefault, folderExists, resolveDirectory, announce, onSpacesChanged, logger, now, }: SpaceJourneyOptions<HostSecret, ArchivedChats>): {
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
        failure: JourneyFailure | null;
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
        failure: JourneyFailure | null;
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
    }) => Promise<{
        removed: boolean;
        refsRemoved: boolean | null;
        failures: JourneyFailure[];
        id: string;
        chats: Awaited<ArchivedChats> | null;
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
            cleanup?: JourneyFailure[];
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
            cleanup?: JourneyFailure[];
            id: string;
            name: string;
        }[];
        unknown: JourneyFailure;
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
    sayLogin: (spaceId: string, grant: LoginGrant, login: StoredLogin) => Promise<boolean | null>;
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
            failures: JourneyFailure[];
            id: string;
            chats: Awaited<ArchivedChats> | null;
        } | null;
        kept: JourneyFailure | null;
    }>;
    readIdleStopSetting: () => Promise<IdleStop>;
    changeIdleStop: <Request>(request: Request) => Promise<{
        enabled: boolean;
        hours: number;
    }>;
    changePermissionDefault: (value: Parameters<typeof permissionDefaultOf>[0]) => Promise<void>;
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
        failure: JourneyFailure | null;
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
        failure: JourneyFailure | null;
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
        accessFailures: (JourneyFailure & {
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
export {};
