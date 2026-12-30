import * as React from 'react';

import {
    DEFAULT_TRACKER_FILTER,
    normalizedTrackerFilter,
    type TrackerReferenceFilter,
} from '@/components/references/referencePickerItems';
import {
    rememberedSavedFilter,
    rememberedTrackerScope,
    rememberSavedFilter,
    rememberTrackerScope,
    trackerFilterAccountKey,
    withoutMissingSavedFilter,
} from '@/components/references/trackerFilterMemory';
import type { TrackerSavedFilter, TrackerDescriptor } from '@/lib/trackers/types';

type TrackerReferenceFilterScope = {
    runtimeKey: string;
    provider: string;
    account: string | null;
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
    runtimeKey,
    provider,
    account,
    descriptor,
    savedFilters,
    savedFiltersSettled,
    savedFiltersConnected,
}: TrackerReferenceFilterScope): TrackerReferenceFilterSelection {
    const accountKey = account ? trackerFilterAccountKey(runtimeKey, provider, account) : null;
    const [chosen, setChosen] = React.useState<{ key: string; filter: TrackerReferenceFilter } | null>(null);
    const scope = (chosen && chosen.key === provider ? chosen.filter : undefined)
        ?? rememberedTrackerScope(provider)
        ?? DEFAULT_TRACKER_FILTER;
    const remembered = {
        ...scope,
        saved: accountKey ? rememberedSavedFilter(accountKey) ?? '' : '',
    };
    const filter = React.useMemo(
        () => normalizedTrackerFilter(remembered, descriptor, savedFilters, savedFiltersSettled, savedFiltersConnected),
        [remembered, descriptor, savedFilters, savedFiltersConnected, savedFiltersSettled],
    );
    React.useEffect(() => {
        if (!accountKey || !savedFiltersSettled) return;
        const kept = withoutMissingSavedFilter(accountKey, savedFilters, savedFiltersConnected);
        if (kept === undefined) return;
        setChosen((state) => (state && state.key === provider && state.filter.saved !== kept
            ? { key: provider, filter: { ...state.filter, saved: kept } }
            : state));
    }, [accountKey, provider, savedFilters, savedFiltersConnected, savedFiltersSettled]);
    const select = React.useCallback((patch: Partial<TrackerReferenceFilter>) => {
        const next = { ...filter, ...patch };
        rememberTrackerScope(provider, next);
        if (accountKey) rememberSavedFilter(accountKey, next.saved);
        setChosen({ key: provider, filter: next });
    }, [filter, provider, accountKey]);
    return { filter, select };
}
