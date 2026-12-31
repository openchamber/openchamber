import { z } from 'zod';
import type { JsonObject } from '../shared/json-values.js';
export declare const machineModelFields: z.ZodObject<{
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
type Fields = z.infer<typeof machineModelFields>;
export declare function projectMachineModelFields(row: JsonObject): Fields;
export declare function patchMachineModelFields(row: JsonObject, fields: Fields, providerPackage?: string): boolean;
export {};
