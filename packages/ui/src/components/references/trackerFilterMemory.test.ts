import { describe, expect, test } from 'bun:test';

import { DEFAULT_TRACKER_FILTER } from './referencePickerItems';
import {
    rememberedSavedFilter,
    rememberedTrackerScope,
    rememberSavedFilter,
    rememberTrackerScope,
    trackerFilterAccountKey,
    trackerFilterProviderKey,
    withoutMissingSavedFilter,
} from './trackerFilterMemory';

const SAVED = [{ id: 'f-1', name: 'My queue' }];

describe('remembered tracker filter', () => {
    test('keeps Status, People and Priority per runtime and tracker, not per account', () => {
        const mine = trackerFilterProviderKey('url:a', 'ext-jira');
        rememberTrackerScope(mine, { ...DEFAULT_TRACKER_FILTER, state: 'done', people: 'created', priority: 'high' });

        expect(rememberedTrackerScope(mine)).toEqual({ state: 'done', people: 'created', priority: 'high' });
        expect(rememberedTrackerScope(trackerFilterProviderKey('url:b', 'ext-jira'))).toBeUndefined();
        expect(rememberedTrackerScope(trackerFilterProviderKey('url:a', 'linear'))).toBeUndefined();
    });

    test('belongs the saved-filter choice to one runtime, tracker and signed-in account', () => {
        const mine = trackerFilterAccountKey('url:a', 'ext-jira', 'u-1');
        rememberSavedFilter(mine, 'f-1');

        expect(rememberedSavedFilter(mine)).toBe('f-1');
        expect(rememberedSavedFilter(trackerFilterAccountKey('url:b', 'ext-jira', 'u-1'))).toBeUndefined();
        expect(rememberedSavedFilter(trackerFilterAccountKey('url:a', 'linear', 'u-1'))).toBeUndefined();
        expect(rememberedSavedFilter(trackerFilterAccountKey('url:a', 'ext-jira', 'u-2'))).toBeUndefined();
    });

    test('drops a saved filter a connected list no longer offers, and a reappearing one stays dropped', () => {
        const key = trackerFilterAccountKey('url:a', 'ext-jira', 'gone-1');
        rememberSavedFilter(key, 'f-1');

        expect(withoutMissingSavedFilter(key, SAVED, true)).toBe('f-1');
        expect(withoutMissingSavedFilter(key, [], true)).toBe('');
        expect(rememberedSavedFilter(key)).toBe('');
        // The next refresh offers it again; the cleared scope is not restored.
        expect(withoutMissingSavedFilter(key, SAVED, true)).toBe('');
    });

    test('keeps the scope through a disconnect and restores it when the list reconnects', () => {
        const key = trackerFilterAccountKey('url:a', 'ext-jira', 'down-1');
        rememberSavedFilter(key, 'f-1');

        expect(withoutMissingSavedFilter(key, [], false)).toBe('f-1');
        expect(rememberedSavedFilter(key)).toBe('f-1');
        expect(withoutMissingSavedFilter(key, SAVED, true)).toBe('f-1');
        expect(rememberedSavedFilter(key)).toBe('f-1');
    });
});
