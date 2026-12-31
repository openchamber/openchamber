import { z } from 'zod';
import type { SettingsDocument } from './settings-helpers.js';
declare const sessionWorkSettingsSchema: z.ZodObject<{
    sessionWorkEnabled: z.ZodCatch<z.ZodOptional<z.ZodBoolean>>;
    sessionWorkIncludesPinned: z.ZodCatch<z.ZodOptional<z.ZodBoolean>>;
    sessionDoneHintEnabled: z.ZodCatch<z.ZodOptional<z.ZodBoolean>>;
    sessionWorkAutoDoneDays: z.ZodCatch<z.ZodOptional<z.ZodNumber>>;
}, z.core.$strip>;
type SessionWorkSettings = z.infer<typeof sessionWorkSettingsSchema>;
export declare const sanitizeSessionWorkSettings: (candidate: SettingsDocument) => SessionWorkSettings;
export declare const sessionWorkResponseFields: ({ sessionWorkIncludesPinned, sessionDoneHintEnabled, sessionWorkAutoDoneDays }: SessionWorkSettings) => {
    sessionWorkIncludesPinned: boolean;
    sessionDoneHintEnabled: boolean;
    sessionWorkAutoDoneDays: number;
};
export {};
