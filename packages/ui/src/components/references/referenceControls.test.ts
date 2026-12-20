import { describe, expect, test } from 'bun:test';
import type { RepositoryReferenceDetail } from '@/lib/api/types';
import { branchWriteAllowed } from './referenceControls';

const read = (fields: Partial<RepositoryReferenceDetail> = {}): RepositoryReferenceDetail => ({
    number: 5,
    comments: [],
    commentTotal: 0,
    pull: null,
    ...fields,
});

describe('branch writes on a change request', () => {
    test('wait for the item read', () => {
        expect(branchWriteAllowed({ status: 'idle' })).toBe(false);
        expect(branchWriteAllowed({ status: 'loading' })).toBe(false);
        expect(branchWriteAllowed({ status: 'ready', value: null })).toBe(false);
    });

    test('stay offered when the read fails, as before the read existed', () => {
        expect(branchWriteAllowed({ status: 'error', error: 'offline' })).toBe(true);
    });

    test('stay hidden when the read denies branch writes', () => {
        expect(branchWriteAllowed({ status: 'ready', value: read({ branchWriteAccess: false }) })).toBe(false);
    });

    test('are offered when the read allows them or says nothing about them', () => {
        expect(branchWriteAllowed({ status: 'ready', value: read({ branchWriteAccess: true }) })).toBe(true);
        // A fork author GitHub does not grade, or an extension's detail without the flag.
        expect(branchWriteAllowed({ status: 'ready', value: read() })).toBe(true);
    });
});
