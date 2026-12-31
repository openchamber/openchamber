import { z } from 'zod';
import { type MachineIcon } from '../node-self/machine-icon.js';
import type { EnrollRequest, HubIdentity } from './enroll.js';
import { type NodeProjectEntry, type NodeSidebarEntry } from './project-report.js';
import type { NodeRecord, NodeRegistry, NodeRoute } from './registry.js';
import type { SatelliteView } from './satellites.js';
import type { RelayTunnels } from './routes/relay.js';
import type { SocketTarget } from './upstream-socket.js';
import type { DesktopForward, StreamRequest } from './transport.js';
import type { activityOf, Resources } from '../node-self/resources.js';
export declare const NODE_SESSION_READ_TIMEOUT_MS = 30000;
export type NodeReach = 'checking' | 'online' | 'unreachable' | 'needs_update' | 'refused';
declare const statusSchema: z.ZodObject<{
    icon: z.ZodCatch<z.ZodOptional<z.ZodEnum<{
        apple: "apple";
        cloud: "cloud";
        container: "container";
        cpu: "cpu";
        docker: "docker";
        globe: "globe";
        laptop: "laptop";
        linux: "linux";
        mini: "mini";
        monitor: "monitor";
        "raspberry-pi": "raspberry-pi";
        server: "server";
        terminal: "terminal";
        tower: "tower";
        windows: "windows";
    }>>>;
    v: z.ZodLiteral<1>;
    serverId: z.ZodString;
    name: z.ZodString;
    version: z.ZodString;
    platform: z.ZodString;
    capabilities: z.ZodArray<z.ZodString>;
    slots: z.ZodObject<{
        total: z.ZodNumber;
        busy: z.ZodNumber;
        free: z.ZodNumber;
    }, z.core.$strip>;
    models: z.ZodCatch<z.ZodOptional<z.ZodArray<z.ZodString>>>;
    satellite: z.ZodCatch<z.ZodOptional<z.ZodArray<z.ZodObject<{
        identity: z.ZodString;
        directory: z.ZodNullable<z.ZodString>;
        state: z.ZodEnum<{
            cloning: "cloning";
            failed: "failed";
            needs_sign_in: "needs_sign_in";
            ready: "ready";
        }>;
        fetchedAt: z.ZodNullable<z.ZodString>;
        error: z.ZodCatch<z.ZodOptional<z.ZodNullable<z.ZodString>>>;
        prefix: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>>;
    agentsOff: z.ZodCatch<z.ZodOptional<z.ZodArray<z.ZodString>>>;
}, z.core.$strip>;
export type NodeLiveStatus = z.infer<typeof statusSchema> & { running?: number | undefined; resources?: Resources | undefined };
export type { NodeProjectEntry, NodeSidebarEntry };
export interface NodeView {
    icon?: MachineIcon;
    id: string;
    linked: boolean;
    removal: 'pending' | null;
    name: string;
    serverId: string;
    source: string;
    routes: {
        kind: NodeRoute['kind'];
        label: string;
        url: string | null;
    }[];
    auto: boolean;
    agents: boolean;
    addedAt: string;
    lastSeenAt: string | null;
    last: NodeRecord['last'];
    reach: NodeReach;
    route: NodeRoute['kind'] | null;
    error: string | null;
    errorCode: string | null;
    running: number | null;
    activity: ReturnType<typeof activityOf>;
    slots: NodeLiveStatus['slots'] | null;
    models: string[] | null;
    projects: NodeProjectEntry[] | null;
    satellite: SatelliteView[];
    checkedAt: string | null;
}
export declare const publicKind: (kind: NodeRoute['kind']) => "direct" | "relay" | "ssh";
export declare function createNodesHost({ registry, hubIdentity, controlDirectory, installSpec, relayClient, relay: givenRelay, forward, headstart, now, logger, isBlocked, satelliteView }: {
    installSpec: () => string;
    forward?: DesktopForward | null;
    registry: NodeRegistry;
    hubIdentity: () => Promise<HubIdentity>;
    controlDirectory: string | null;
    relayClient: {
        appVersion: string;
        platform: string;
    };
    relay?: RelayTunnels;
    headstart?: (() => Promise<void>) | undefined;
    now?: () => number;
    logger?: Pick<Console, 'warn'>;
    isBlocked: () => boolean;
    satelliteView?: (node: NodeRecord, status: NodeLiveStatus['satellite'] | null | undefined) => SatelliteView[];
}): {
    start: () => Promise<void>;
    list: (draft?: boolean) => Promise<NodeView[]>;
    checkReach: (nodeId: string) => Promise<boolean>;
    confirmDraft: (node: NodeRecord, signal: AbortSignal) => Promise<{
        reach: 'online';
        route: NodeRoute['kind'];
        status: NodeLiveStatus;
        projects: NodeProjectEntry[];
        checkedAt: number;
    } | null>;
    add: (request: EnrollRequest) => Promise<{
        node: NodeView;
        updated: boolean;
    }>;
    link: (nodeId?: string | null) => Promise<NodeView | null>;
    retry: (nodeId: string) => Promise<NodeView | null>;
    rename: (nodeId: string, name: string) => Promise<{
        id: string;
        name: string;
        serverId: string;
        fileKey?: {
            kty: "EC";
            crv: "P-256";
            x: string;
            y: string;
        } | undefined;
        source: string;
        routes: ({
            kind: "direct";
            url: string;
            headers?: Record<string, string> | undefined;
        } | {
            kind: "ssh";
            destination: string;
            port: number;
            command?: string | undefined;
        } | {
            kind: "forward";
            hostId: string;
        } | {
            kind: "relay";
            relayUrl: string;
            serverId: string;
            hostEncPubJwk: {
                kty: "EC";
                crv: "P-256";
                x: string;
                y: string;
            };
        })[];
        clientId: string;
        auto: boolean;
        agents: boolean;
        satellite: unknown[];
        addedAt: string;
        lastSeenAt: string | null;
        last: {
            version: string;
            platform: string;
            capabilities: string[];
            icon?: "apple" | "cloud" | "container" | "cpu" | "docker" | "globe" | "laptop" | "linux" | "mini" | "monitor" | "raspberry-pi" | "server" | "terminal" | "tower" | "windows" | undefined;
        } | null;
        windows?: {
            hostId: string;
            url: string;
            apiUrl?: string | undefined;
            relay?: Record<string, z.JSONType> | undefined;
            ssh?: Record<string, z.JSONType> | undefined;
        }[] | undefined;
        hubLink?: "needs_update" | undefined;
        extensionChatPermissions?: Record<string, {
            storageId: string;
            allowed: boolean;
        }> | undefined;
        removal?: "pending" | undefined;
    } | null>;
    setAuto: (nodeId: string, auto: boolean) => Promise<{
        id: string;
        name: string;
        serverId: string;
        fileKey?: {
            kty: "EC";
            crv: "P-256";
            x: string;
            y: string;
        } | undefined;
        source: string;
        routes: ({
            kind: "direct";
            url: string;
            headers?: Record<string, string> | undefined;
        } | {
            kind: "ssh";
            destination: string;
            port: number;
            command?: string | undefined;
        } | {
            kind: "forward";
            hostId: string;
        } | {
            kind: "relay";
            relayUrl: string;
            serverId: string;
            hostEncPubJwk: {
                kty: "EC";
                crv: "P-256";
                x: string;
                y: string;
            };
        })[];
        clientId: string;
        auto: boolean;
        agents: boolean;
        satellite: unknown[];
        addedAt: string;
        lastSeenAt: string | null;
        last: {
            version: string;
            platform: string;
            capabilities: string[];
            icon?: "apple" | "cloud" | "container" | "cpu" | "docker" | "globe" | "laptop" | "linux" | "mini" | "monitor" | "raspberry-pi" | "server" | "terminal" | "tower" | "windows" | undefined;
        } | null;
        windows?: {
            hostId: string;
            url: string;
            apiUrl?: string | undefined;
            relay?: Record<string, z.JSONType> | undefined;
            ssh?: Record<string, z.JSONType> | undefined;
        }[] | undefined;
        hubLink?: "needs_update" | undefined;
        extensionChatPermissions?: Record<string, {
            storageId: string;
            allowed: boolean;
        }> | undefined;
        removal?: "pending" | undefined;
    } | null>;
    setAgents: (nodeId: string, agents: boolean) => Promise<{
        id: string;
        name: string;
        serverId: string;
        fileKey?: {
            kty: "EC";
            crv: "P-256";
            x: string;
            y: string;
        } | undefined;
        source: string;
        routes: ({
            kind: "direct";
            url: string;
            headers?: Record<string, string> | undefined;
        } | {
            kind: "ssh";
            destination: string;
            port: number;
            command?: string | undefined;
        } | {
            kind: "forward";
            hostId: string;
        } | {
            kind: "relay";
            relayUrl: string;
            serverId: string;
            hostEncPubJwk: {
                kty: "EC";
                crv: "P-256";
                x: string;
                y: string;
            };
        })[];
        clientId: string;
        auto: boolean;
        agents: boolean;
        satellite: unknown[];
        addedAt: string;
        lastSeenAt: string | null;
        last: {
            version: string;
            platform: string;
            capabilities: string[];
            icon?: "apple" | "cloud" | "container" | "cpu" | "docker" | "globe" | "laptop" | "linux" | "mini" | "monitor" | "raspberry-pi" | "server" | "terminal" | "tower" | "windows" | undefined;
        } | null;
        windows?: {
            hostId: string;
            url: string;
            apiUrl?: string | undefined;
            relay?: Record<string, z.JSONType> | undefined;
            ssh?: Record<string, z.JSONType> | undefined;
        }[] | undefined;
        hubLink?: "needs_update" | undefined;
        extensionChatPermissions?: Record<string, {
            storageId: string;
            allowed: boolean;
        }> | undefined;
        removal?: "pending" | undefined;
    } | null>;
    remove: (nodeId: string, { pendingOnly }?: {
        pendingOnly?: boolean;
    }) => Promise<{
        removed: boolean;
        revoked: boolean;
    } | null>;
    close: () => void;
    extensionChatPermissions: (nodeId: string) => Promise<Record<string, {
        storageId: string;
        allowed: boolean;
    }>>;
    setExtensionChatPermission: (nodeId: string, guestId: string, decision: {
        storageId: string;
        allowed: boolean;
    } | null) => Promise<{
        id: string;
        name: string;
        serverId: string;
        fileKey?: {
            kty: "EC";
            crv: "P-256";
            x: string;
            y: string;
        } | undefined;
        source: string;
        routes: ({
            kind: "direct";
            url: string;
            headers?: Record<string, string> | undefined;
        } | {
            kind: "ssh";
            destination: string;
            port: number;
            command?: string | undefined;
        } | {
            kind: "forward";
            hostId: string;
        } | {
            kind: "relay";
            relayUrl: string;
            serverId: string;
            hostEncPubJwk: {
                kty: "EC";
                crv: "P-256";
                x: string;
                y: string;
            };
        })[];
        clientId: string;
        auto: boolean;
        agents: boolean;
        satellite: unknown[];
        addedAt: string;
        lastSeenAt: string | null;
        last: {
            version: string;
            platform: string;
            capabilities: string[];
            icon?: "apple" | "cloud" | "container" | "cpu" | "docker" | "globe" | "laptop" | "linux" | "mini" | "monitor" | "raspberry-pi" | "server" | "terminal" | "tower" | "windows" | undefined;
        } | null;
        windows?: {
            hostId: string;
            url: string;
            apiUrl?: string | undefined;
            relay?: Record<string, z.JSONType> | undefined;
            ssh?: Record<string, z.JSONType> | undefined;
        }[] | undefined;
        hubLink?: "needs_update" | undefined;
        extensionChatPermissions?: Record<string, {
            storageId: string;
            allowed: boolean;
        }> | undefined;
        removal?: "pending" | undefined;
    } | null>;
    known: () => Promise<NodeRecord[]>;
    isKnown: (nodeId: string) => Promise<boolean>;
    reachOf: (nodeId: string) => NodeReach | null;
    request: (nodeId: string, { headers, timeoutMs, signal: parentSignal, ...rest }: StreamRequest, { requireSecureRoute }?: {
        requireSecureRoute?: boolean;
    }) => Promise<import("./transport.js").StreamAnswer>;
    openSocket: (nodeId: string, target: Omit<SocketTarget, 'headers'>) => Promise<import("./upstream-socket.js").UpstreamSocket>;
    hostOf: (nodeId: string) => string;
    want: (nodeId: string) => void;
    open: (nodeId: string) => Promise<void>;
    isWanted: (nodeId: string) => boolean;
    setControlConnected: (nodeId: string, connected: boolean) => void;
    acceptStatus: <Status>(nodeId: string, value: Status) => boolean;
    acceptIcon: (nodeId: string, icon: MachineIcon) => void;
    rereadProjects: (nodeId: string) => void;
    keepRelayProjectsFresh: (nodeId: string) => void;
    liveOf: (nodeId: string) => {
        reach: NodeReach;
        route: "direct" | "forward" | "relay" | "ssh" | null;
        status: {
            icon?: "apple" | "cloud" | "container" | "cpu" | "docker" | "globe" | "laptop" | "linux" | "mini" | "monitor" | "raspberry-pi" | "server" | "terminal" | "tower" | "windows" | undefined;
            v: 1;
            serverId: string;
            name: string;
            version: string;
            platform: string;
            capabilities: string[];
            slots: {
                total: number;
                busy: number;
                free: number;
            };
            models?: string[] | undefined;
            satellite?: {
                identity: string;
                directory: string | null;
                state: "cloning" | "failed" | "needs_sign_in" | "ready";
                fetchedAt: string | null;
                error?: string | null | undefined;
                prefix?: string | undefined;
            }[] | undefined;
            agentsOff?: string[] | undefined;
        } | null;
        projects: {
            projectId?: string | undefined;
            directory: string;
            name: string;
            icon?: string | undefined;
            color?: string | undefined;
            identity: string | null;
            identityUnread?: boolean | undefined;
            prefix?: string | undefined;
            worktreesUnread?: boolean | undefined;
            defaultBranch: string | null;
            worktrees: {
                directory: string;
                branch: string | null;
                title?: string | undefined;
                pinnedAt?: number | undefined;
                pinList?: string | undefined;
            }[];
        }[] | null;
        sidebar: {
            sections: unknown[];
            hiddenSections: string[];
        } | null;
        chatsRoots: string[] | null;
        checkedAt: number | null;
    };
    demandStatus: (nodeId: string, timeoutMs: number) => Promise<{
        icon?: "apple" | "cloud" | "container" | "cpu" | "docker" | "globe" | "laptop" | "linux" | "mini" | "monitor" | "raspberry-pi" | "server" | "terminal" | "tower" | "windows" | undefined;
        v: 1;
        serverId: string;
        name: string;
        version: string;
        platform: string;
        capabilities: string[];
        slots: {
            total: number;
            busy: number;
            free: number;
        };
        models?: string[] | undefined;
        satellite?: {
            identity: string;
            directory: string | null;
            state: "cloning" | "failed" | "needs_sign_in" | "ready";
            fetchedAt: string | null;
            error?: string | null | undefined;
            prefix?: string | undefined;
        }[] | undefined;
        agentsOff?: string[] | undefined;
    } | null>;
    onChange: (listener: (nodeId: string, reread: boolean) => void) => () => void;
    tokenOf: (nodeId: string) => Promise<string | null>;
    nameOf: (nodeId: string) => Promise<string>;
    isBlocked: () => boolean;
};
export type NodesHost = ReturnType<typeof createNodesHost>;
