import { z } from 'zod';
export declare const providerLabelEdit: z.ZodObject<{
    providerID: z.ZodString;
    version: z.ZodString;
    name: z.ZodOptional<z.ZodString>;
    models: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        name: z.ZodString;
    }, z.core.$strict>>;
    add: z.ZodOptional<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        id: z.ZodString;
    }, z.core.$strict>>>;
    remove: z.ZodOptional<z.ZodArray<z.ZodString>>;
    limits: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        context: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        output: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    }, z.core.$strict>>>;
    metadata: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        fields: z.ZodObject<{
            type: z.ZodOptional<z.ZodEnum<{
                chat: "chat";
                image: "image";
            }>>;
            tools: z.ZodOptional<z.ZodBoolean>;
            input: z.ZodOptional<z.ZodArray<z.ZodEnum<{
                audio: "audio";
                image: "image";
                pdf: "pdf";
                text: "text";
                video: "video";
            }>>>;
            output: z.ZodOptional<z.ZodArray<z.ZodEnum<{
                audio: "audio";
                image: "image";
                pdf: "pdf";
                text: "text";
                video: "video";
            }>>>;
            inputPrice: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            outputPrice: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            cacheRead: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            cacheWrite: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            variants: z.ZodOptional<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>;
    }, z.core.$strict>>>;
    header: z.ZodOptional<z.ZodObject<{
        name: z.ZodString;
        value: z.ZodString;
    }, z.core.$strict>>;
}, z.core.$strict>;
export declare function machineProviderLabels(id: string, checkout: string | null, edit?: z.infer<typeof providerLabelEdit>): {
    name: string;
    models: {
        id: string;
        name: string;
        removable: boolean;
        enabled: boolean;
    }[];
    version: string;
    metadata: {
        [k: string]: {
            type?: "chat" | "image" | undefined;
            tools?: boolean | undefined;
            input?: ("audio" | "image" | "pdf" | "text" | "video")[] | undefined;
            output?: ("audio" | "image" | "pdf" | "text" | "video")[] | undefined;
            inputPrice?: number | null | undefined;
            outputPrice?: number | null | undefined;
            cacheRead?: number | null | undefined;
            cacheWrite?: number | null | undefined;
            variants?: string[] | undefined;
        };
    } | undefined;
    limits: {
        [k: string]: {
            context?: number | undefined;
            output?: number | undefined;
        };
    };
    path: string;
    writable: boolean;
    supportsEndpoint: boolean;
    supportsHeader: boolean;
} | null;
