import { type GuestCapability } from '@openchamber/sdk';
import { z } from 'zod';
import { type CapabilityScope } from './persist.js';
type GrantResult = {
    ok: true;
    scope: CapabilityScope;
    previousScope: CapabilityScope | undefined;
} | {
    ok: false;
    status: number;
    body: {
        error: string;
        capabilities?: GuestCapability[];
    };
};
export declare const capabilityGrantSchema: z.ZodObject<{
    granted: z.ZodArray<z.ZodEnum<{
        [x: string]: any;
    }>>;
    urlSchemes: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strip>;
type ShownGrantScope = {
    urlSchemes?: string[] | undefined;
};
export declare const recordGuestCapabilityGrants: (persistPath: string, id: string, granted: GuestCapability[], shown?: ShownGrantScope) => Promise<GrantResult>;
export {};
