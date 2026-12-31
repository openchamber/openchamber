import { z } from 'zod';
import type { SettingsDocument } from './settings-helpers.js';
declare const chatEnumSettingsSchema: z.ZodObject<{
    largeTextPasteBehavior: z.ZodCatch<z.ZodPipe<z.ZodString, z.ZodEnum<{
        ask: "ask";
        attach: "attach";
        inline: "inline";
        "inline-double-paste": "inline-double-paste";
    }>>>;
    documentAttachBehavior: z.ZodCatch<z.ZodPipe<z.ZodString, z.ZodEnum<{
        ask: "ask";
        convert: "convert";
        save: "save";
    }>>>;
    imageExportTarget: z.ZodCatch<z.ZodPipe<z.ZodString, z.ZodEnum<{
        both: "both";
        clipboard: "clipboard";
        file: "file";
    }>>>;
    fileEditorKeymap: z.ZodCatch<z.ZodPipe<z.ZodString, z.ZodEnum<{
        default: "default";
        vim: "vim";
    }>>>;
}, z.core.$strip>;
export type ChatEnumSettings = Partial<z.infer<typeof chatEnumSettingsSchema>>;
export declare const sanitizeChatEnumSettings: (candidate: SettingsDocument) => ChatEnumSettings;
export {};
