import { z } from 'zod';
import type { Request } from '../shared/http-contracts.js';
import type { ShareStoreOptions } from './contracts.js';
import { type createShareRelayClient } from './relay-client.js';
declare const request: z.ZodDiscriminatedUnion<[z.ZodObject<{
    action: z.ZodLiteral<"read">;
}, z.core.$strip>, z.ZodObject<{
    title: z.ZodString;
    html: z.ZodString;
    action: z.ZodLiteral<"create">;
    access: z.ZodEnum<{
        pin: "pin";
        public: "public";
    }>;
    hours: z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<24>, z.ZodLiteral<168>]>;
}, z.core.$strip>, z.ZodObject<{
    title: z.ZodString;
    html: z.ZodString;
    action: z.ZodLiteral<"update">;
    id: z.ZodString;
}, z.core.$strip>, z.ZodObject<{
    action: z.ZodLiteral<"revoke">;
    id: z.ZodString;
}, z.core.$strip>], "action">;
type PublicationRequest = {
    scope: string;
    input: z.infer<typeof request>;
};
export declare function parsePublicationRequest(body: Request['body']): PublicationRequest;
type Options = ShareStoreOptions & {
    relay: Pick<ReturnType<typeof createShareRelayClient>, 'publish' | 'update' | 'close' | 'states'>;
    resolveRelayBase: () => Promise<string>;
};
export declare function createWalkthroughPublications(options: Options): ({ scope: target, input }: PublicationRequest) => Promise<{
    id: string;
    title: string;
    access: "pin" | "public";
    expiresAt: number;
    url: string;
    pin: string | null;
    locked: boolean;
} | null>;
export {};
