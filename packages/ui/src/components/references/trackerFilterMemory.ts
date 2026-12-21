import type { TrackerSavedFilter } from '@/lib/api/types';

import type { TrackerReferenceFilter } from './referencePickerItems';

type TrackerFilterScope = Pick<TrackerReferenceFilter, 'state' | 'people' | 'priority'>;

const rememberedScopes = new Map<string, TrackerFilterScope>();
const rememberedSavedFilters = new Map<string, string>();

/** Status, People and Priority are remembered per tracker only, shared across runtimes and accounts. */
export const trackerFilterProviderKey = (provider: string): string => provider;

export const trackerFilterAccountKey = (runtimeKey: string, provider: string, account: string): string => (
    JSON.stringify([runtimeKey, provider, account])
);

export const rememberedTrackerScope = (key: string): TrackerFilterScope | undefined => rememberedScopes.get(key);

export const rememberTrackerScope = (key: string, filter: TrackerReferenceFilter): void => {
    rememberedScopes.set(key, { state: filter.state, people: filter.people, priority: filter.priority });
};

export const rememberedSavedFilter = (key: string): string | undefined => rememberedSavedFilters.get(key);

export const rememberSavedFilter = (key: string, saved: string): void => {
    rememberedSavedFilters.set(key, saved);
};

/** Drops a saved filter that a settled, connected list no longer offers. */
export const withoutMissingSavedFilter = (
    key: string,
    filters: readonly TrackerSavedFilter[],
    connected: boolean,
): string | undefined => {
    const saved = rememberedSavedFilters.get(key);
    if (!saved || !connected || filters.some((entry) => entry.id === saved)) return saved;
    rememberedSavedFilters.set(key, '');
    return '';
};
