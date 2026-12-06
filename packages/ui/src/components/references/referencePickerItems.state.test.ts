import { describe, expect, test } from 'bun:test';
import type { RepositoryChangeRequestReference, RepositoryDiscussionReference, RepositoryIssueReference, RepositoryReferenceDetail } from '@/lib/api/types';
import { canChangeReferenceState } from './referencePickerItems';

const base: Omit<RepositoryIssueReference, 'kind' | 'state'> = {
    number: 5,
    title: 'Fix the footer',
    url: 'https://github.com/acme/app/issues/5',
    body: '',
    bodyTruncated: false,
    createdAt: null,
    updatedAt: null,
    author: null,
    labels: [],
    commentCount: 0,
    sourceRepo: { owner: 'acme', repo: 'app', source: 'origin' },
    provider: 'github',
};

const discussion = (state: RepositoryDiscussionReference['state']): RepositoryDiscussionReference => ({
    ...base,
    kind: 'discussion',
    state,
    answered: null,
    upvotes: 0,
    locked: false,
    category: { name: 'General', emoji: null, answerable: true },
});

const read = (fields: Partial<RepositoryReferenceDetail>): RepositoryReferenceDetail => ({
    number: 5,
    comments: [],
    commentTotal: 0,
    pull: null,
    ...fields,
});

// The issue and change request permission matrix lives in SourceBoardDraftMenu.test.tsx.
describe('who may change the state of a discussion or a merged change request', () => {
    test('answers nothing for a discussion until the item read arrives', () => {
        for (const state of ['open', 'resolved', 'outdated', 'duplicate'] as const) {
            expect(canChangeReferenceState(discussion(state), { status: 'loading' })).toBe(false);
        }
    });

    test('follows the discussion\'s own close and reopen answers', () => {
        const closable = { canComment: true, canClose: true, canReopen: true };
        expect(canChangeReferenceState(discussion('open'), { status: 'ready', value: read({ discussion: closable }) })).toBe(true);
        expect(canChangeReferenceState(discussion('resolved'), { status: 'ready', value: read({ discussion: closable }) })).toBe(true);
        expect(canChangeReferenceState(discussion('open'), { status: 'ready', value: read({ discussion: { ...closable, canClose: false } }) })).toBe(false);
        expect(canChangeReferenceState(discussion('resolved'), { status: 'ready', value: read({ discussion: { ...closable, canReopen: false } }) })).toBe(false);
    });

    test('keeps the change for a discussion whose read failed, as before the read existed', () => {
        expect(canChangeReferenceState(discussion('open'), { status: 'error', error: 'offline' })).toBe(true);
    });

    test('keeps the change for a discussion whose read carries no permissions', () => {
        expect(canChangeReferenceState(discussion('open'), { status: 'ready', value: read({}) })).toBe(true);
    });

    test('keeps a merged change request out of reach even when the read allows writes', () => {
        const merged: RepositoryChangeRequestReference = {
            ...base, kind: 'pull', state: 'merged', draft: false, head: 'feature', base: 'main', headSha: 'abc', headRepo: null,
        };
        expect(canChangeReferenceState(merged, { status: 'ready', value: read({ writeAccess: true }) })).toBe(false);
    });
});
