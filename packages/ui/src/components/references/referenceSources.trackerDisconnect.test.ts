import { beforeEach, describe, expect, test } from 'bun:test';

import type { TrackerAPI, TrackerItem } from '@/lib/api/types';
import { useTrackerAuthStore } from '@/stores/useTrackerAuthStore';

import { readTrackerItemDetail } from './referenceSources';

const SITE_A = 'https://a.example.com';
const SITE_B = 'https://b.example.com';

const buildTrackerItem = (provider: string, identifier: string, url: string, instance?: string): TrackerItem => {
    const item: TrackerItem = {
        provider,
        id: identifier,
        identifier,
        title: `Title for ${identifier}`,
        url,
        state: { id: 'open', name: 'Open', category: 'todo' },
        assignee: null,
        container: { id: 'proj', key: 'PROJ', name: 'Project' },
        priority: 'none',
        labels: [],
        description: `Secret body for ${identifier}`,
        comments: [],
    };
    if (instance) item.instance = instance;
    return item;
};

const unreachable = () => Promise.reject(new Error('not used in this test'));

const createTrackersStub = (getImpl: TrackerAPI['get']): TrackerAPI => ({
    providers: unreachable,
    authStatus: unreachable,
    authStart: unreachable,
    authCancel: unreachable,
    authConnectToken: unreachable,
    authSaveOAuthClient: unreachable,
    authDisconnect: unreachable,
    authActivate: unreachable,
    list: unreachable,
    refreshListReads: unreachable,
    refreshItemReads: unreachable,
    get: getImpl,
    states: unreachable,
    savedFilters: unreachable,
    updateState: unreachable,
    commentCreate: unreachable,
    mappingGet: unreachable,
    mappingSet: unreachable,
    sessionStatusPost: unreachable,
    preferencesGet: unreachable,
    preferencesSet: unreachable,
});

describe('tracker detail cache invalidation on account disconnect', () => {
    beforeEach(() => {
        useTrackerAuthStore.getState().resetForRuntimeSwitch();
    });

    test('disconnecting non-current Site A evicts Site A item detail while keeping current Site B cached', async () => {
        const accountA = { id: `${SITE_A}:u-a`, name: 'Alice A', instance: SITE_A, current: false, status: 'valid' as const };
        const accountB = { id: `${SITE_B}:u-b`, name: 'Bob B', instance: SITE_B, current: true, status: 'valid' as const };
        useTrackerAuthStore.getState().setStatus('ext-jira', {
            connected: true,
            account: accountB,
            accounts: [accountA, accountB],
        });

        let siteAConnected = true;
        let siteAGetCalls = 0;
        let siteBGetCalls = 0;

        const trackers = createTrackersStub(async (_provider, itemId, instance) => {
            if (instance === SITE_A) {
                siteAGetCalls += 1;
                if (!siteAConnected) {
                    throw new Error(`Jira has no usable account on ${SITE_A}; connect one on that server first.`);
                }
                return { connected: true, item: buildTrackerItem('ext-jira', itemId, `${SITE_A}/browse/${itemId}`, SITE_A) };
            }
            if (instance === SITE_B) {
                siteBGetCalls += 1;
                return { connected: true, item: buildTrackerItem('ext-jira', itemId, `${SITE_B}/browse/${itemId}`, SITE_B) };
            }
            throw new Error(`Unexpected site ${String(instance)}`);
        });

        const firstA = await readTrackerItemDetail(trackers, 'ext-jira', 'PROJ-1', SITE_A);
        const firstB = await readTrackerItemDetail(trackers, 'ext-jira', 'OPS-2', SITE_B);
        expect(firstA.identifier).toBe('PROJ-1');
        expect(firstB.identifier).toBe('OPS-2');
        expect(siteAGetCalls).toBe(1);
        expect(siteBGetCalls).toBe(1);

        siteAConnected = false;
        useTrackerAuthStore.getState().setStatus('ext-jira', {
            connected: true,
            account: accountB,
            accounts: [accountB],
        });

        await expect(readTrackerItemDetail(trackers, 'ext-jira', 'PROJ-1', SITE_A)).rejects.toThrow(
            `Jira has no usable account on ${SITE_A}`,
        );
        expect(siteAGetCalls).toBe(2);

        const cachedB = await readTrackerItemDetail(trackers, 'ext-jira', 'OPS-2', SITE_B);
        expect(cachedB.identifier).toBe('OPS-2');
        expect(siteBGetCalls).toBe(1);
    });

    test('disconnecting a single-account tracker evicts cached detail even when status carries no account id', async () => {
        useTrackerAuthStore.getState().setStatus('linear', { connected: true });
        let connected = true;
        let calls = 0;
        const trackers = createTrackersStub(async (_provider, itemId) => {
            calls += 1;
            if (!connected) return { connected: false };
            return { connected: true, item: buildTrackerItem('linear', itemId, `https://linear.app/acme/issue/${itemId}`) };
        });

        const resolved = await readTrackerItemDetail(trackers, 'linear', 'ENG-42', 'https://linear.app');
        expect(resolved.identifier).toBe('ENG-42');
        expect(calls).toBe(1);

        connected = false;
        useTrackerAuthStore.getState().setStatus('linear', { connected: false });

        await expect(readTrackerItemDetail(trackers, 'linear', 'ENG-42', 'https://linear.app')).rejects.toThrow(
            'linear is not connected',
        );
        expect(calls).toBe(2);
    });

    test('removing one workspace keeps the details read through the workspace still connected', async () => {
        const kept = { id: 'ws-kept', name: 'Kept', current: true };
        const removed = { id: 'ws-removed', name: 'Removed', current: false };
        useTrackerAuthStore.getState().setStatus('linear', { connected: true, account: kept, accounts: [kept, removed] });
        let calls = 0;
        const trackers = createTrackersStub(async (_provider, itemId) => {
            calls += 1;
            return { connected: true, item: buildTrackerItem('linear', itemId, `https://linear.app/acme/issue/${itemId}`) };
        });
        await readTrackerItemDetail(trackers, 'linear', 'ENG-7');
        useTrackerAuthStore.getState().setStatus('linear', { connected: true, account: kept, accounts: [kept] });
        await readTrackerItemDetail(trackers, 'linear', 'ENG-7');
        expect(calls).toBe(1);
    });
});
