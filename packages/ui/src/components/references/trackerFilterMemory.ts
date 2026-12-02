import type { TrackerSavedFilter } from '@/lib/api/types';

import type { TrackerReferenceFilter } from './referencePickerItems';

const remembered = new Map<string, TrackerReferenceFilter>();

export const trackerFilterOwnerKey = (runtimeKey: string, provider: string, account: string): string => (
    JSON.stringify([runtimeKey, provider, account])
);

export const rememberedTrackerFilter = (key: string): TrackerReferenceFilter | undefined => remembered.get(key);

export const rememberTrackerFilter = (key: string, filter: TrackerReferenceFilter): void => {
    remembered.set(key, filter);
};

/** Drops a saved filter that a settled, connected list no longer offers. */
export const withoutMissingSavedFilter = (
    key: string,
    filters: readonly TrackerSavedFilter[],
    connected: boolean,
): TrackerReferenceFilter | undefined => {
    const filter = remembered.get(key);
    if (!filter?.saved || !connected || filters.some((entry) => entry.id === filter.saved)) return filter;
    const next = { ...filter, saved: '' };
    remembered.set(key, next);
    return next;
};
