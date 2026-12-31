import { sourceControlProviderSchemasV1 } from '@openchamber/sdk/schemas';
export interface OutboundAttempt {
    method: string;
    status: number | null;
}
export interface OutboundCredential {
    token: string;
    header: string;
    scheme: string;
    login?: string | null;
}
export interface OutboundGrantInput {
    guestId: string;
    origin: string | null;
    credential?: OutboundCredential | null;
    deadline: number;
    methods: readonly string[];
}
export declare function createOutboundHandles({ fetch: fetchImpl, now }?: {
    fetch?: typeof fetch;
    now?: () => number;
}): Readonly<{
    mint: ({ guestId, origin, credential, deadline, methods }: OutboundGrantInput) => Readonly<{
        handle: string;
        outbound: OutboundAttempt[];
        revoke: () => void;
    }>;
    revokeGuest: (guestId: string) => void;
    refusal: (bearer: string) => {
        status: number;
        body: {
            error: {
                message: string;
                code: string;
            };
        };
    } | null;
    serve: ({ bearer, body }: {
        bearer: string;
        body: Parameters<typeof sourceControlProviderSchemasV1.outboundRequest.safeParse>[0];
    }) => Promise<{
        status: number;
        body: {
            error: {
                message: string;
                code: string;
            };
        };
    } | {
        status: number;
        body: {
            status: number;
            headers: Record<string, string>;
            body: string;
        };
    }>;
}>;
