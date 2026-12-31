import { z } from 'zod';
import type { SettingsDocument } from './settings-helpers.js';
export declare const customProviderIcon: z.ZodEnum<{
    ai: "ai";
    cloud: "cloud";
    code: "code";
    database: "database";
    server: "server";
    terminal: "terminal";
}>;
export declare const customProviderIconsSchema: z.ZodRecord<z.ZodString, z.ZodEnum<{
    ai: "ai";
    cloud: "cloud";
    code: "code";
    database: "database";
    server: "server";
    terminal: "terminal";
}>>;
export declare const sanitizeCustomProviderIcons: (value: SettingsDocument[string]) => Record<string, "ai" | "cloud" | "code" | "database" | "server" | "terminal"> | undefined;
export declare const customProviderLogosSchema: z.ZodRecord<z.ZodString, z.ZodObject<{
    mime: z.ZodEnum<{
        [x: string]: string;
    }>;
    updatedAt: z.ZodNumber;
}, z.core.$strip>>;
export declare const sanitizeCustomProviderLogos: (value: SettingsDocument[string]) => Record<string, {
    mime: string;
    updatedAt: number;
}> | undefined;
