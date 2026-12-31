import * as React from 'react';

import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { SourceControlIdentity } from '@/lib/api/types';
import { getSourceControlAuthKey } from '@/stores/useSourceControlAuthStore';
import { useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';

export function useSourceControlAuthEntry(identity: SourceControlIdentity | null) {
    const { sourceControl } = useRuntimeAPIs();
    const entry = useSourceControlAuthStore((state) => (identity ? state.entries[getSourceControlAuthKey(identity)] : undefined));
    const checked = entry?.hasChecked === true;
    React.useEffect(() => {
        if (identity && !checked) void useSourceControlAuthStore.getState().refreshStatus(sourceControl, identity);
    }, [checked, identity, sourceControl]);
    return entry;
}
