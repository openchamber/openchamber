import { z } from 'zod';
import { proxyGuestServiceRequest } from './service.js';
import type { GuestServiceRequest } from './service.js';
import type { GuestRecord, JsonValue } from './contracts.js';
declare const installationSchema: z.ZodObject<{
    storageId: z.ZodOptional<z.ZodString>;
    version: z.ZodOptional<z.ZodString>;
    revision: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export declare const inlineWidgetContentRequestSchema: z.ZodObject<{
    name: z.ZodString;
    args: z.ZodRecord<z.ZodString, z.ZodString>;
    installation: z.ZodObject<{
        storageId: z.ZodOptional<z.ZodString>;
        version: z.ZodOptional<z.ZodString>;
        revision: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>;
}, z.core.$strict>;
export declare const inlineWidgetActionRequestSchema: z.ZodObject<{
    name: z.ZodString;
    args: z.ZodRecord<z.ZodString, z.ZodString>;
    installation: z.ZodObject<{
        storageId: z.ZodOptional<z.ZodString>;
        version: z.ZodOptional<z.ZodString>;
        revision: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>;
    path: any;
    body: z.ZodOptional<z.ZodJSONSchema>;
}, z.core.$strict>;
export declare const mayGuestDrawInlineWidgets: (guest: GuestRecord) => any;
export declare const isInlineWidgetInstallation: (guest: GuestRecord, expected: z.infer<typeof installationSchema>) => boolean;
type WidgetGuest = GuestRecord & {
    service: NonNullable<GuestRecord['service']>;
};
export declare const declaredInlineWidget: (guest: GuestRecord | null | undefined, name: string, args: Record<string, string>) => {
    guest: WidgetGuest;
    widget: any;
} | null;
type ServiceCall = Pick<GuestServiceRequest, 'path' | 'body' | 'timeoutMs' | 'headers'> & {
    responseMax: number;
};
export declare const callInlineWidgetService: (guest: WidgetGuest, persistPath: string, idleStopMs: number, call: ServiceCall, callService?: typeof proxyGuestServiceRequest) => Promise<{
    status: number;
    body: string;
}>;
export declare const readInlineWidgetContent: (guest: WidgetGuest, path: string, request: {
    name: string;
    args: Record<string, string>;
}, persistPath: string, idleStopMs: number, headers?: Record<string, string>, callService?: typeof proxyGuestServiceRequest) => Promise<any>;
export declare const runInlineWidgetAction: (guest: WidgetGuest, path: string, body: JsonValue | undefined, persistPath: string, idleStopMs: number, headers?: Record<string, string>, callService?: typeof proxyGuestServiceRequest) => Promise<boolean>;
export {};
