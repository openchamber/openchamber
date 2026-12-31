import { parseSource } from './sources.js';
import type { ModelLimits } from '../small-model/index.js';
import type { ReadContext, WalkthroughSource } from './contracts.js';
import type { ModelJson, ModelJsonObject } from './schema.js';
import type { WalkthroughRouteService } from './routes.js';
export interface WalkthroughInput {
    directory: string;
    source: Parameters<typeof parseSource>[0];
    model?: string | undefined;
    providerID?: string | undefined;
    modelID?: string | undefined;
    language?: string | undefined;
    readContext?: ReadContext | undefined;
    force?: boolean;
}
export interface WalkthroughDependencies {
    getPullRequestDiff?: WalkthroughRouteService['getPullRequestDiff'] | undefined;
    readWalkthroughInstructions?: WalkthroughRouteService['readWalkthroughInstructions'] | undefined;
}
type Stage = 'collecting' | 'asking' | 'retrying' | 'assembling';
declare const generationTimeoutMs: (hunkCount: number) => number;
declare const walkthroughOutputTokens: ({ contextTokens, outputTokenLimit }: ModelLimits) => number;
export declare function getGenerationStage(repoRoot: string, sourceKeyValue: string, readContext?: ReadContext): Stage | null;
export declare function isGenerating(repoRoot: string, sourceKeyValue: string, readContext?: ReadContext): boolean;
export declare function getRepositoryRootFor(directory: string, rawSource: WalkthroughInput['source'], rawReadContext?: ReadContext): Promise<{
    repoRoot: string;
    sourceKey: string;
    readContext: Readonly<Omit<ReadContext, "linked">> | undefined;
}>;
export declare function cancelWalkthroughGeneration({ directory, source: rawSource, readContext: rawReadContext }: WalkthroughInput): Promise<{
    cancelled: boolean;
} & {
    readContext?: ReadContext;
}>;
export declare const __testing: {
    generationTimeoutMs: typeof generationTimeoutMs;
    walkthroughOutputTokens: typeof walkthroughOutputTokens;
};
export declare function getWalkthrough({ directory, source: rawSource, model: explicitModel, providerID, modelID, language: rawLanguage, readContext: rawReadContext }: WalkthroughInput, deps?: WalkthroughDependencies): Promise<{
    readContext?: ReadContext;
    source: WalkthroughSource;
    hunks: {
        id: string;
        path: string;
        fileKey: string;
        legacyPath: string | undefined;
        oldPath: string | null;
        status: "added" | "deleted" | "modified" | "renamed";
        scope: string;
        header: string;
        newStart: number;
        added: number;
        deleted: number;
        patch: string;
    }[];
    hunkCount: number;
    readiness: {
        ready: boolean;
        reason: string;
        directory: string;
        generatedFileCount?: undefined;
        model?: undefined;
        requiredChars?: undefined;
        availableChars?: undefined;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        ready: boolean;
        reason: string;
        generatedFileCount?: undefined;
        model?: undefined;
        requiredChars?: undefined;
        availableChars?: undefined;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        ready: boolean;
        reason: string;
        model: {
            providerID: unknown;
            modelID: unknown;
            source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
            variant: string | undefined;
            hasLogin: boolean;
            localEndpoint: boolean;
            inputCharBudget: number;
            inputTokenCap: number | null;
            contextTokens: number;
            contextKnown: boolean;
            outputTokens: number | null;
            structuredOutput: null;
            outputTokenLimit: number | null;
        };
        generatedFileCount: number;
        requiredChars?: undefined;
        availableChars?: undefined;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        generatedFileCount?: undefined;
        ready: boolean;
        reason: string;
        model: {
            providerID: unknown;
            modelID: unknown;
            source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
            variant: string | undefined;
            hasLogin: boolean;
            localEndpoint: boolean;
            inputCharBudget: number;
            inputTokenCap: number | null;
            contextTokens: number;
            contextKnown: boolean;
            outputTokens: number | null;
            structuredOutput: null;
            outputTokenLimit: number | null;
        };
        requiredChars: number;
        availableChars?: undefined;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        generatedFileCount?: undefined;
        ready: boolean;
        reason: string;
        model: {
            providerID: unknown;
            modelID: unknown;
            source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
            variant: string | undefined;
            hasLogin: boolean;
            localEndpoint: boolean;
            inputCharBudget: number;
            inputTokenCap: number | null;
            contextTokens: number;
            contextKnown: boolean;
            outputTokens: number | null;
            structuredOutput: null;
            outputTokenLimit: number | null;
        };
        requiredChars: number;
        availableChars: number;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        generatedFileCount?: undefined;
        reason?: undefined;
        ready: boolean;
        model: {
            providerID: unknown;
            modelID: unknown;
            source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
            variant: string | undefined;
            hasLogin: boolean;
            localEndpoint: boolean;
            inputCharBudget: number;
            inputTokenCap: number | null;
            contextTokens: number;
            contextKnown: boolean;
            outputTokens: number | null;
            structuredOutput: null;
            outputTokenLimit: number | null;
        };
        requiredChars: number;
        availableChars: number;
        hunkCount: number;
        fileCount: number;
    };
    generating: boolean;
    walkthrough: null;
} | {
    readContext?: ReadContext;
    isStale: boolean;
    missingHunkIds: ModelJson[];
    staleStopIds: (ModelJson | undefined)[];
    uncoveredHunkIds: string[];
    source: WalkthroughSource;
    hunks: {
        id: string;
        path: string;
        fileKey: string;
        legacyPath: string | undefined;
        oldPath: string | null;
        status: "added" | "deleted" | "modified" | "renamed";
        scope: string;
        header: string;
        newStart: number;
        added: number;
        deleted: number;
        patch: string;
    }[];
    hunkCount: number;
    readiness: {
        ready: boolean;
        reason: string;
        directory: string;
        generatedFileCount?: undefined;
        model?: undefined;
        requiredChars?: undefined;
        availableChars?: undefined;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        ready: boolean;
        reason: string;
        generatedFileCount?: undefined;
        model?: undefined;
        requiredChars?: undefined;
        availableChars?: undefined;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        ready: boolean;
        reason: string;
        model: {
            providerID: unknown;
            modelID: unknown;
            source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
            variant: string | undefined;
            hasLogin: boolean;
            localEndpoint: boolean;
            inputCharBudget: number;
            inputTokenCap: number | null;
            contextTokens: number;
            contextKnown: boolean;
            outputTokens: number | null;
            structuredOutput: null;
            outputTokenLimit: number | null;
        };
        generatedFileCount: number;
        requiredChars?: undefined;
        availableChars?: undefined;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        generatedFileCount?: undefined;
        ready: boolean;
        reason: string;
        model: {
            providerID: unknown;
            modelID: unknown;
            source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
            variant: string | undefined;
            hasLogin: boolean;
            localEndpoint: boolean;
            inputCharBudget: number;
            inputTokenCap: number | null;
            contextTokens: number;
            contextKnown: boolean;
            outputTokens: number | null;
            structuredOutput: null;
            outputTokenLimit: number | null;
        };
        requiredChars: number;
        availableChars?: undefined;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        generatedFileCount?: undefined;
        ready: boolean;
        reason: string;
        model: {
            providerID: unknown;
            modelID: unknown;
            source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
            variant: string | undefined;
            hasLogin: boolean;
            localEndpoint: boolean;
            inputCharBudget: number;
            inputTokenCap: number | null;
            contextTokens: number;
            contextKnown: boolean;
            outputTokens: number | null;
            structuredOutput: null;
            outputTokenLimit: number | null;
        };
        requiredChars: number;
        availableChars: number;
        hunkCount?: undefined;
        fileCount?: undefined;
    } | {
        directory?: undefined;
        generatedFileCount?: undefined;
        reason?: undefined;
        ready: boolean;
        model: {
            providerID: unknown;
            modelID: unknown;
            source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
            variant: string | undefined;
            hasLogin: boolean;
            localEndpoint: boolean;
            inputCharBudget: number;
            inputTokenCap: number | null;
            contextTokens: number;
            contextKnown: boolean;
            outputTokens: number | null;
            structuredOutput: null;
            outputTokenLimit: number | null;
        };
        requiredChars: number;
        availableChars: number;
        hunkCount: number;
        fileCount: number;
    };
    generating: boolean;
    walkthrough: ModelJson & {
        chapters: ModelJson[];
    };
    model: ModelJson | undefined;
    language: string | number | boolean | ModelJson[] | ModelJsonObject | null;
    generatedAt: ModelJson | undefined;
}>;
export declare function generateWalkthrough({ directory, source: rawSource, force, model: explicitModel, providerID, modelID, language: rawLanguage, readContext: rawReadContext }: WalkthroughInput, deps?: WalkthroughDependencies): Promise<({
    isStale: boolean;
    missingHunkIds: ModelJson[];
    staleStopIds: (ModelJson | undefined)[];
    uncoveredHunkIds: string[];
    source: WalkthroughSource;
    walkthrough: ModelJson & {
        chapters: ModelJson[];
    };
    model: ModelJson | undefined;
    language: string | number | boolean | ModelJson[] | ModelJsonObject | null;
    generatedAt: ModelJson | undefined;
    fromCache: boolean;
    hunks: {
        id: string;
        path: string;
        fileKey: string;
        legacyPath: string | undefined;
        oldPath: string | null;
        status: "added" | "deleted" | "modified" | "renamed";
        scope: string;
        header: string;
        newStart: number;
        added: number;
        deleted: number;
        patch: string;
    }[];
    hunkCount: number;
} & {
    readContext?: ReadContext;
}) | ({
    isStale: boolean;
    missingHunkIds: ModelJson[];
    staleStopIds: (ModelJson | undefined)[];
    uncoveredHunkIds: string[];
    source: WalkthroughSource;
    walkthrough: import("./schema.js").Walkthrough;
    model: {
        providerID: unknown;
        modelID: unknown;
        source: "config" | "default" | "request" | "session-model" | "session-provider-small" | "settings";
    };
    language: "ar" | "de" | "en" | "es" | "fr" | "gl" | "he" | "it" | "ja" | "ko" | "nl" | "pl" | "pt-BR" | "tr" | "uk" | "zh-CN" | "zh-TW";
    generatedAt: string;
    fromCache: boolean;
    hunks: {
        id: string;
        path: string;
        fileKey: string;
        legacyPath: string | undefined;
        oldPath: string | null;
        status: "added" | "deleted" | "modified" | "renamed";
        scope: string;
        header: string;
        newStart: number;
        added: number;
        deleted: number;
        patch: string;
    }[];
    hunkCount: number;
} & {
    readContext?: ReadContext;
})>;
export {};
