import { z } from 'zod';
import type { GeminiDecisionModel } from './defaults.js';
import type { JsonValue } from '../shared/json-values.js';
declare const modelSchema: z.ZodObject<{
    providerID: z.ZodString;
    modelID: z.ZodString;
}, z.core.$strict>;
declare const fileSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    enabled: z.ZodOptional<z.ZodBoolean>;
    fallback: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        model: z.ZodObject<{
            providerID: z.ZodString;
            modelID: z.ZodString;
        }, z.core.$strict>;
        variant: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strict>>>;
    minConfidence: z.ZodOptional<z.ZodNumber>;
    preserveCache: z.ZodOptional<z.ZodBoolean>;
    safetyNet: z.ZodOptional<z.ZodObject<{
        enabled: z.ZodBoolean;
        threshold: z.ZodNumber;
    }, z.core.$strict>>;
    categories: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodDiscriminatedUnion<[z.ZodObject<{
        builtin: z.ZodLiteral<true>;
        disabled: z.ZodOptional<z.ZodBoolean>;
        deleted: z.ZodOptional<z.ZodBoolean>;
        name: z.ZodOptional<z.ZodString>;
        description: z.ZodOptional<z.ZodString>;
        model: z.ZodOptional<z.ZodNullable<z.ZodObject<{
            providerID: z.ZodString;
            modelID: z.ZodString;
        }, z.core.$strict>>>;
        variant: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        agent: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strict>, z.ZodObject<{
        builtin: z.ZodLiteral<false>;
        disabled: z.ZodOptional<z.ZodBoolean>;
        name: z.ZodString;
        description: z.ZodString;
        model: z.ZodOptional<z.ZodNullable<z.ZodObject<{
            providerID: z.ZodString;
            modelID: z.ZodString;
        }, z.core.$strict>>>;
        variant: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        agent: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strict>], "builtin">>>;
}, z.core.$strict>;
declare const effectiveCategorySchema: z.ZodObject<{
    id: z.ZodString;
    builtin: z.ZodBoolean;
    enabled: z.ZodBoolean;
    name: z.ZodString;
    description: z.ZodString;
    model: z.ZodNullable<z.ZodObject<{
        providerID: z.ZodString;
        modelID: z.ZodString;
    }, z.core.$strict>>;
    variant: z.ZodNullable<z.ZodString>;
    agent: z.ZodNullable<z.ZodString>;
}, z.core.$strict>;
declare const effectiveConfigSchema: z.ZodObject<{
    enabled: z.ZodBoolean;
    fallback: z.ZodNullable<z.ZodObject<{
        model: z.ZodObject<{
            providerID: z.ZodString;
            modelID: z.ZodString;
        }, z.core.$strict>;
        variant: z.ZodNullable<z.ZodString>;
    }, z.core.$strict>>;
    minConfidence: z.ZodNumber;
    preserveCache: z.ZodDefault<z.ZodBoolean>;
    safetyNet: z.ZodObject<{
        enabled: z.ZodBoolean;
        threshold: z.ZodNumber;
    }, z.core.$strict>;
    categories: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        builtin: z.ZodBoolean;
        enabled: z.ZodBoolean;
        name: z.ZodString;
        description: z.ZodString;
        model: z.ZodNullable<z.ZodObject<{
            providerID: z.ZodString;
            modelID: z.ZodString;
        }, z.core.$strict>>;
        variant: z.ZodNullable<z.ZodString>;
        agent: z.ZodNullable<z.ZodString>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type RoutingModel = z.infer<typeof modelSchema>;
export type RoutingCategory = z.infer<typeof effectiveCategorySchema>;
export type RoutingConfig = z.infer<typeof effectiveConfigSchema>;
type StoredConfig = z.infer<typeof fileSchema>;
export declare const geminiModelSchema: z.ZodEnum<{
    "gemini-decision-1": "gemini-decision-1";
    "gemini-decision-2": "gemini-decision-2";
}>;
declare const classifierSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    source: z.ZodEnum<{
        custom: "custom";
        gemini: "gemini";
        off: "off";
        openrouter: "openrouter";
        typesafe: "typesafe";
        vercel: "vercel";
        "zen-key": "zen-key";
        "zen-promo": "zen-promo";
    }>;
}, z.core.$strict>;
declare const customEndpointSchema: z.ZodObject<{
    url: z.ZodString;
    model: z.ZodString;
    key: z.ZodOptional<z.ZodString>;
    format: z.ZodOptional<z.ZodLiteral<"decisions">>;
}, z.core.$strict>;
export type CustomEndpoint = z.infer<typeof customEndpointSchema>;
export declare const resolveEffectiveConfig: (stored: StoredConfig | null) => RoutingConfig;
export declare const toStoredConfig: (config: RoutingConfig) => {
    version: 1;
    enabled?: boolean | undefined;
    fallback?: {
        model: {
            providerID: string;
            modelID: string;
        };
        variant?: string | null | undefined;
    } | null | undefined;
    minConfidence?: number | undefined;
    preserveCache?: boolean | undefined;
    safetyNet?: {
        enabled: boolean;
        threshold: number;
    } | undefined;
    categories?: Record<string, {
        builtin: true;
        disabled?: boolean | undefined;
        deleted?: boolean | undefined;
        name?: string | undefined;
        description?: string | undefined;
        model?: {
            providerID: string;
            modelID: string;
        } | null | undefined;
        variant?: string | null | undefined;
        agent?: string | null | undefined;
    } | {
        builtin: false;
        disabled?: boolean | undefined;
        name: string;
        description: string;
        model?: {
            providerID: string;
            modelID: string;
        } | null | undefined;
        variant?: string | null | undefined;
        agent?: string | null | undefined;
    }> | undefined;
};
export declare const parseEffectiveConfig: (input: JsonValue | undefined) => {
    enabled: boolean;
    fallback: {
        model: {
            providerID: string;
            modelID: string;
        };
        variant: string | null;
    } | null;
    minConfidence: number;
    preserveCache: boolean;
    safetyNet: {
        enabled: boolean;
        threshold: number;
    };
    categories: {
        id: string;
        builtin: boolean;
        enabled: boolean;
        name: string;
        description: string;
        model: {
            providerID: string;
            modelID: string;
        } | null;
        variant: string | null;
        agent: string | null;
    }[];
};
export declare const createRoutingStore: ({ dataDir }: {
    dataDir: string;
}) => {
    readConfig: () => Promise<{
        enabled: boolean;
        fallback: {
            model: {
                providerID: string;
                modelID: string;
            };
            variant: string | null;
        } | null;
        minConfidence: number;
        preserveCache: boolean;
        safetyNet: {
            enabled: boolean;
            threshold: number;
        };
        categories: {
            id: string;
            builtin: boolean;
            enabled: boolean;
            name: string;
            description: string;
            model: {
                providerID: string;
                modelID: string;
            } | null;
            variant: string | null;
            agent: string | null;
        }[];
    }>;
    writeConfig: (config: RoutingConfig) => Promise<{
        enabled: boolean;
        fallback: {
            model: {
                providerID: string;
                modelID: string;
            };
            variant: string | null;
        } | null;
        minConfidence: number;
        preserveCache: boolean;
        safetyNet: {
            enabled: boolean;
            threshold: number;
        };
        categories: {
            id: string;
            builtin: boolean;
            enabled: boolean;
            name: string;
            description: string;
            model: {
                providerID: string;
                modelID: string;
            } | null;
            variant: string | null;
            agent: string | null;
        }[];
    }>;
    readToken: () => Promise<string | null>;
    writeToken: (token: string) => Promise<void>;
    clearToken: () => Promise<void>;
    readClassifierSource: () => Promise<"custom" | "gemini" | "off" | "openrouter" | "typesafe" | "vercel" | "zen-key" | "zen-promo" | null>;
    writeClassifierSource: (source: z.infer<typeof classifierSchema>['source']) => Promise<void>;
    readCustomEndpoint: () => Promise<{
        url: string;
        model: string;
        key?: string | undefined;
        format?: "decisions" | undefined;
    } | null>;
    writeCustomEndpoint: (endpoint: CustomEndpoint) => Promise<void>;
    clearCustomEndpoint: () => Promise<void>;
    readGeminiModel: () => Promise<"gemini-decision-1" | "gemini-decision-2">;
    writeGeminiModel: (model: GeminiDecisionModel) => Promise<void>;
    readGeminiKey: () => Promise<string | null>;
    writeGeminiKey: (key: string) => Promise<void>;
    clearGeminiKey: () => Promise<void>;
};
export {};
