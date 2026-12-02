import { describe, expect, test } from 'bun:test';

import { DEFAULT_TRACKER_FILTER } from './referencePickerItems';
import {
    rememberedTrackerFilter,
    rememberTrackerFilter,
    trackerFilterOwnerKey,
    withoutMissingSavedFilter,
} from './trackerFilterMemory';

const SAVED = [{ id: 'f-1', name: 'My queue' }];

describe('remembered tracker filter', () => {
    test('belongs to one runtime, tracker and signed-in account', () => {
        const mine = trackerFilterOwnerKey('url:a', 'ext-jira', 'u-1');
        rememberTrackerFilter(mine, { ...DEFAULT_TRACKER_FILTER, saved: 'f-1' });

        expect(rememberedTrackerFilter(mine)?.saved).toBe('f-1');
        expect(rememberedTrackerFilter(trackerFilterOwnerKey('url:b', 'ext-jira', 'u-1'))).toBeUndefined();
        expect(rememberedTrackerFilter(trackerFilterOwnerKey('url:a', 'linear', 'u-1'))).toBeUndefined();
        expect(rememberedTrackerFilter(trackerFilterOwnerKey('url:a', 'ext-jira', 'u-2'))).toBeUndefined();
    });

    test('drops a saved filter a connected list no longer offers, and a reappearing one stays dropped', () => {
        const key = trackerFilterOwnerKey('url:a', 'ext-jira', 'gone-1');
        rememberTrackerFilter(key, { ...DEFAULT_TRACKER_FILTER, saved: 'f-1' });

        expect(withoutMissingSavedFilter(key, SAVED, true)?.saved).toBe('f-1');
        expect(withoutMissingSavedFilter(key, [], true)?.saved).toBe('');
        expect(rememberedTrackerFilter(key)?.saved).toBe('');
        // The next refresh offers it again; the cleared scope is not restored.
        expect(withoutMissingSavedFilter(key, SAVED, true)?.saved).toBe('');
    });

    test('keeps the scope through a disconnect and restores it when the list reconnects', () => {
        const key = trackerFilterOwnerKey('url:a', 'ext-jira', 'down-1');
        rememberTrackerFilter(key, { ...DEFAULT_TRACKER_FILTER, saved: 'f-1' });

        expect(withoutMissingSavedFilter(key, [], false)?.saved).toBe('f-1');
        expect(rememberedTrackerFilter(key)?.saved).toBe('f-1');
        expect(withoutMissingSavedFilter(key, SAVED, true)?.saved).toBe('f-1');
        expect(rememberedTrackerFilter(key)?.saved).toBe('f-1');
    });
});
