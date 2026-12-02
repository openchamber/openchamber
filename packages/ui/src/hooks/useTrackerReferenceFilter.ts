import * as React from 'react';

import {
    DEFAULT_TRACKER_FILTER,
    normalizedTrackerFilter,
    type TrackerReferenceFilter,
} from '@/components/references/referencePickerItems';
import {
    rememberedTrackerFilter,
    rememberTrackerFilter,
    withoutMissingSavedFilter,
} from '@/components/references/trackerFilterMemory';
import type { TrackerSavedFilter, TrackerDescriptor } from '@/lib/trackers/types';

type TrackerReferenceFilterScope = {
    ownerKey: string | null;
    descriptor: TrackerDescriptor;
    savedFilters: readonly TrackerSavedFilter[];
    savedFiltersSettled: boolean;
    savedFiltersConnected: boolean;
};

type TrackerReferenceFilterSelection = {
    filter: TrackerReferenceFilter;
    select: (patch: Partial<TrackerReferenceFilter>) => void;
};

export function useTrackerReferenceFilter({
    ownerKey,
    descriptor,
    savedFilters,
    savedFiltersSettled,
    savedFiltersConnected,
}: TrackerReferenceFilterScope): TrackerReferenceFilterSelection {
    const [chosen, setChosen] = React.useState<{ key: string; filter: TrackerReferenceFilter } | null>(null);
    const remembered = (chosen && chosen.key === ownerKey ? chosen.filter : undefined)
        ?? (ownerKey ? rememberedTrackerFilter(ownerKey) : undefined)
        ?? DEFAULT_TRACKER_FILTER;
    const filter = React.useMemo(
        () => normalizedTrackerFilter(remembered, descriptor, savedFilters, savedFiltersSettled, savedFiltersConnected),
        [remembered, descriptor, savedFilters, savedFiltersConnected, savedFiltersSettled],
    );
    React.useEffect(() => {
        if (!ownerKey || !savedFiltersSettled) return;
        const kept = withoutMissingSavedFilter(ownerKey, savedFilters, savedFiltersConnected);
        if (!kept) return;
        setChosen((state) => (state && state.key === ownerKey && state.filter.saved !== kept.saved
            ? { key: ownerKey, filter: { ...state.filter, saved: kept.saved } }
            : state));
    }, [ownerKey, savedFilters, savedFiltersConnected, savedFiltersSettled]);
    const select = React.useCallback((patch: Partial<TrackerReferenceFilter>) => {
        if (!ownerKey) return;
        const next = { ...filter, ...patch };
        rememberTrackerFilter(ownerKey, next);
        setChosen({ key: ownerKey, filter: next });
    }, [filter, ownerKey]);
    return { filter, select };
}
