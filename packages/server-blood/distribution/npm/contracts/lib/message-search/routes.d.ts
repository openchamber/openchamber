import { z } from 'zod';
import type { MessageSearchRouteRuntime } from './contracts.js';
import type { Response } from '../shared/http-contracts.js';
type MessageResult = NonNullable<Awaited<ReturnType<MessageSearchRouteRuntime['search']>>>;
type SessionResult = NonNullable<Awaited<ReturnType<MessageSearchRouteRuntime['searchSessions']>>>;
type RouteBody = Awaited<ReturnType<MessageSearchRouteRuntime['status']>> | SessionResult | (Omit<MessageResult, 'next'> & {
    next: string | null;
}) | (Omit<SessionResult, 'next'> & {
    next: string | null;
}) | {
    error: unknown;
};
type RouteResponse = Response<RouteBody>;
type RouteHandler = (req: {
    query: Partial<z.input<typeof querySchema>>;
}, res: RouteResponse) => RouteResponse | Promise<RouteResponse>;
interface MessageSearchApp {
    get: (path: string, handler: RouteHandler) => void;
    delete: (path: string, handler: RouteHandler) => void;
}
declare const querySchema: z.ZodObject<{
    q: z.ZodCatch<z.ZodString>;
    session: z.ZodCatch<z.ZodString>;
    role: z.ZodCatch<z.ZodNullable<z.ZodEnum<{
        assistant: "assistant";
        user: "user";
    }>>>;
    order: z.ZodCatch<z.ZodEnum<{
        asc: "asc";
        desc: "desc";
    }>>;
    before: z.ZodCatch<z.ZodString>;
    limit: z.ZodCatch<z.ZodCoercedNumber<unknown>>;
    directory: z.ZodCatch<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
    lifecycle: z.ZodCatch<z.ZodEnum<{
        active: "active";
        all: "all";
        archived: "archived";
    }>>;
}, z.core.$strip>;
export declare const registerMessageSearchRoutes: (app: MessageSearchApp, { messageSearchRuntime }: {
    messageSearchRuntime: MessageSearchRouteRuntime;
}) => void;
export {};
