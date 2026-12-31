import type { JsonObject } from '../shared/json-values.js';
import type { createPushTags } from './push-tags.js';
import type { TriggerSourceDependencies } from './trigger-source.js';
interface DescendantTagDependencies {
    pushTags: Pick<ReturnType<typeof createPushTags>, 'open' | 'clear'>;
    getSpacesHost: NonNullable<TriggerSourceDependencies['getSpacesHost']>;
    readRecord: (sessionId: string, directory: string | undefined, spaceId: string | null, signal: AbortSignal, onNotFound: () => void) => Promise<JsonObject | null>;
}
export declare const createDescendantTagClearing: ({ pushTags, getSpacesHost, readRecord }: DescendantTagDependencies) => (sessionId: string) => Promise<void>;
export {};
