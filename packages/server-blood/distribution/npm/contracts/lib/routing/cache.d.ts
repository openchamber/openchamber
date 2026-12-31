import type { RoutingCategory, RoutingConfig, RoutingModel } from './store.js';
import type { CacheHoldInput, RoutingRuntimeOptions } from './contracts.js';
export interface CacheHoldCategoryInput extends Pick<CacheHoldInput, 'chosen' | 'composerAgent'> {
    categories: RoutingCategory[];
    fallback: NonNullable<RoutingConfig['fallback']>;
    current: RoutingModel | null;
}
type ConfigEntries = Awaited<ReturnType<NonNullable<RoutingRuntimeOptions['readConfigEntries']>>>;
export declare const PROMPT_CACHE_TTL_MS: number;
export declare const cacheHoldCategory: ({ categories, fallback, composerAgent, chosen, current }: CacheHoldCategoryInput) => {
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
} | null;
export declare const warmWindowMs: (configEntries: ConfigEntries) => number;
export {};
