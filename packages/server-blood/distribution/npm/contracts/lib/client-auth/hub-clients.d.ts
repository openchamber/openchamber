export declare const HUB_CLIENT_KIND = "hub";
export declare const isPersonAccountDeviceKind: (kind: string | null) => kind is "browser" | "desktop" | "mobile";
export declare const isClientKindAllowed: (clientKind: string | null, dedupeKey: string | null, refusesClientKind: (kind: string) => boolean) => boolean;
export declare const hubServerIdOf: ({ clientKind, dedupeKey }: {
    clientKind: string | null;
    dedupeKey: string | null;
}) => string | null;
export type HubStanding = 'allowed' | 'agents_off' | 'revoked';
export declare const hubStandingOf: (authenticated: {
    client?: {
        clientKind: string | null;
        agentsOff?: boolean;
    };
    hubServerId?: string | null;
} | null) => HubStanding;
export type DedupeKeyResolution = {
    ok: true;
    dedupeKey: string | null;
} | {
    ok: false;
    error: string;
};
export declare const resolveClientDedupeKey: ({ clientKind, dedupeKey, hubServerId }: {
    clientKind: string | null;
    dedupeKey: string | null;
    hubServerId: string | null;
}) => DedupeKeyResolution;
export type ClientCreation = {
    ok: true;
    clientKind: string | null;
    dedupeKey: string | null;
} | {
    ok: false;
    status: number;
    answer: {
        error: string;
        code?: string;
    };
};
export declare const resolveClientCreation: <Body extends {
    clientKind?: unknown;
    dedupeKey?: unknown;
    hubServerId?: unknown;
}>(body: Body | undefined, refusesClientKind: (kind: string) => boolean) => ClientCreation;
