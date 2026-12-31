import React from 'react';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { TrackerItem, TrackerItemSummary } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import { acmeTrackerDescriptor } from '@/lib/trackers/descriptor.fixture';
import { useTrackerRegistry } from '@/lib/trackers/registry';
import { createWebAPIs } from '../../../browser/src/api';
import { ReferencePreview } from './ReferencePreview';
import type { CachedValue } from './referenceCache';

const acme = acmeTrackerDescriptor({ capabilities: { ...acmeTrackerDescriptor().capabilities, fields: true } });
const apis = createWebAPIs();

const points = { id: 'customfield_10016', label: 'Story points', value: '5' };
const due = { id: 'duedate', label: 'Due date', value: '2026-12-01' };
const listed: TrackerItemSummary = {
    provider: acme.id, id: 'ACME-1', identifier: 'ACME-1', title: 'Plan the sprint', url: 'https://tickets.example.com/t/ACME-1',
    state: { id: 's-1', name: 'Open', category: 'todo' }, updatedAt: '2026-12-01T10:00:00Z', fields: [points, due],
};
const detailOf = (overrides: Partial<TrackerItem>): CachedValue<TrackerItem> => ({
    status: 'ready', value: { ...listed, description: '', comments: [], ...overrides },
});

/** The provider-field rows the preview draws, as label/value pairs. */
function fieldRows(item: TrackerItemSummary, detail: CachedValue<TrackerItem>) {
    // Static rendering reads the registry's first state; keep any descriptors another file put there.
    const initial = useTrackerRegistry.getInitialState();
    Object.assign(initial, { ordered: [...initial.ordered.filter((entry) => entry.id !== acme.id), acme], byId: new Map([...initial.byId, [acme.id, acme]]), status: 'ready', holdsList: true });
    const markup = renderToStaticMarkup(
        <RuntimeAPIContext.Provider value={apis}>
            <I18nProvider>
                <ReferencePreview
                    item={{ source: 'tracker', provider: acme.id, item }} directory={null} pinned={false} purpose="attach" now={0}
                    pullStatus={{ status: 'idle' }} repositoryDetail={{ status: 'idle' }} trackerDetail={detail}
                    includeDiff={false} onIncludeDiffChange={() => undefined}
                />
            </I18nProvider>
        </RuntimeAPIContext.Provider>,
    );
    const labels = new Set([points.label, due.label]);
    return [...markup.matchAll(/<dt[^>]*>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd>/g)]
        .map((match) => [match[1], match[2]])
        .filter(([label]) => labels.has(label ?? ''));
}

describe('tracker preview fields from the list to the detail read', () => {
    test('keeps the rows while the detail loads and after the same revision arrives', () => {
        const both = [[points.label, points.value], [due.label, due.value]];
        expect(fieldRows(listed, { status: 'loading' })).toEqual(both);
        expect(fieldRows(listed, detailOf({}))).toEqual(both);
    });

    test('a newer detail read decides the rows: a field it still has stays, one it dropped goes', () => {
        const newer = '2026-12-01T11:00:00Z';
        expect(fieldRows(listed, detailOf({ updatedAt: newer, fields: [{ ...points, value: '8' }] }))).toEqual([[points.label, '8']]);
        expect(fieldRows(listed, detailOf({ updatedAt: newer, fields: undefined }))).toEqual([]);
    });

    test('a newer list read keeps its rows over an older detail', () => {
        const older = detailOf({ updatedAt: '2026-12-01T09:00:00Z', fields: [points] });
        expect(fieldRows(listed, older)).toEqual([[points.label, points.value], [due.label, due.value]]);
    });
});
