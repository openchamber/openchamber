import type { MachineWindow, NodeEnrollment, NodeRecord, NodeRoute, WindowSecrets } from './registry.js';
import type { RouteConnection, RouteContext } from './transport.js';
export interface HubIdentity {
    serverId: string;
    label: string;
    version: string;
}
export type EnrollRequest = {
    method: 'pairing';
    link: string;
} | {
    method: 'password';
    url: string;
    password: string | null;
} | {
    method: 'ssh';
    destination: string;
    port: number;
    command: string | null;
    install: boolean;
} | ExternalEnrollRequest;
export interface ObtainedClient {
    clientId: string;
    clientKind: string | null;
    token: string;
}
export interface ExternalEnrollRequest {
    method: 'external';
    source: string;
    serverId: string;
    label: string | null;
    routes: NodeRoute[];
    obtain: (connection: RouteConnection, route: NodeRoute, hub: HubIdentity) => Promise<ObtainedClient>;
}
export declare const assertSafeToSendSecret: (url: string) => Promise<void>;
declare const verifyHealth: (connection: RouteConnection, hub: HubIdentity, expectedServerIds: string[]) => Promise<{
    serverId: string;
    version: string | null;
}>;
declare const enrollOver: (route: NodeRoute, connection: RouteConnection, health: Awaited<ReturnType<typeof verifyHealth>>, obtain: () => Promise<ObtainedClient>, source: string, label?: string | null) => Promise<{
    enrollment: NodeEnrollment;
    route: {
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
    };
    connection: RouteConnection;
    status: {
        [x: string]: unknown;
        v: 1;
        serverId: string;
        name: string;
        version: string;
        platform: string;
        capabilities: string[];
    } | null;
}>;
export declare const readRelayCandidate: (connection: RouteConnection, token: string, serverId: string) => Promise<{
    kind: "relay";
    relayUrl: string;
    serverId: string;
    hostEncPubJwk: {
        kty: "EC";
        crv: "P-256";
        x: string;
        y: string;
    };
}>;
export declare function createNodeEnrollment({ hubIdentity, context, installSpec }: {
    hubIdentity: () => Promise<HubIdentity>;
    context: RouteContext;
    installSpec: () => string;
}): {
    enroll: (request: EnrollRequest) => Promise<{
        enrollment: NodeEnrollment;
        route: {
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
        };
        connection: RouteConnection;
        status: {
            [x: string]: unknown;
            v: 1;
            serverId: string;
            name: string;
            version: string;
            platform: string;
            capabilities: string[];
        } | null;
    }>;
    link: (saved: SavedWindows, joins?: (serverId: string) => boolean) => Promise<Awaited<ReturnType<typeof enrollOver>> | {
        joins: string;
    }>;
};
export interface SavedWindows {
    name: string;
    serverId: string;
    windows: {
        window: MachineWindow;
        secrets: WindowSecrets | undefined;
    }[];
}
export declare const revokeOnNode: (node: NodeRecord, connection: RouteConnection, token: string) => Promise<boolean>;
export {};
