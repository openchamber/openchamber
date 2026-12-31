import type { GeminiDecisionModel } from './defaults.js';
import type { EnterprisePolicyOptions } from '../enterprise-mode.js';
import type { CustomEndpoint } from './store.js';
export declare const CLASSIFIER_SOURCES: readonly ['off', 'zen-promo', 'zen-key', 'openrouter', 'vercel', 'gemini', 'typesafe', 'custom'];
export type ClassifierSource = typeof CLASSIFIER_SOURCES[number];
export interface ClassifierKeys {
    typesafeKey?: string | null;
    zenKey?: string | null;
    openrouterKey?: string | null;
    vercelKey?: string | null;
    geminiKey?: string | null;
    geminiModel?: GeminiDecisionModel;
    customEndpoint?: CustomEndpoint | null;
}
export interface Classifier {
    selected: ClassifierSource;
    effective: Exclude<ClassifierSource, 'off'> | null;
    sources: {
        id: ClassifierSource;
        usable: boolean;
    }[];
}
export interface ClassifierEndpoint {
    url: string;
    model: string;
    headers: Record<string, string>;
    format?: 'gemini' | 'decisions';
}
export declare const parseCustomEndpointUrl: (input: string | null | undefined) => string;
export declare const readPinnedCustomEndpoint: (options?: EnterprisePolicyOptions) => CustomEndpoint | null;
export declare const resolveClassifier: ({ selected, typesafeKey, zenKey, openrouterKey, vercelKey, geminiKey, customEndpoint, zenPromotionActive }: ClassifierKeys & {
    selected: ClassifierSource | null;
    zenPromotionActive: boolean;
}) => Classifier;
export declare const legacyClassifier: (classifier: Classifier) => {
    selected: ClassifierSource;
    effective: Exclude<ClassifierSource, 'off'> | null;
    sources: {
        id: ClassifierSource;
        usable: boolean;
    }[];
} | null;
export declare const classifierEndpoint: (...args: [source: 'custom', keys: ClassifierKeys & {
    customEndpoint: CustomEndpoint;
}] | [source: 'gemini', keys: ClassifierKeys & {
    geminiKey: string;
}] | [source: Exclude<ClassifierSource, 'custom' | 'gemini'>, keys: ClassifierKeys]) => ClassifierEndpoint;
