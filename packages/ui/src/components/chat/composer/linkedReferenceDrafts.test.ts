import { beforeEach, describe, expect, test } from 'bun:test';

import { clearChatDraft, createChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { useTrackerAuthStore } from '@/stores/useTrackerAuthStore';

import type { ComposerReference } from './composerReferences';
import { readLinkedReferences, useLinkedReferenceDrafts } from './linkedReferenceDrafts';

const identity = (sessionId: string | null, directory = '/repo') => createChatDraftIdentity('runtime', directory, sessionId);

const issue = (number: number): ComposerReference => ({
    kind: 'repository-issue',
    provider: 'github',
    number,
    title: `Issue ${number}`,
    url: `https://github.com/acme/app/issues/${number}`,
    contextText: `Source control issue context: ${number}`,
});

const trackerChip = (provider: string, identifier: string, instance?: string): ComposerReference => {
    const chip: Extract<ComposerReference, { kind: 'tracker-item' }> = {
        kind: 'tracker-item',
        provider,
        identifier,
        title: `Ticket ${identifier}`,
        url: `${instance ?? 'https://linear.app/acme/issue'}/${identifier}`,
        contextText: `Tracker item context: ${identifier}`,
    };
    if (instance) chip.instance = instance;
    return chip;
};

const numbers = (references: readonly ComposerReference[]) => references.map((reference) => (
    reference.kind === 'repository-issue' ? reference.number : -1
));

describe('composer reference chips', () => {
    beforeEach(() => {
        useTrackerAuthStore.getState().resetForRuntimeSwitch();
        useLinkedReferenceDrafts.setState({ drafts: new Map() });
    });

    test('a chip attached in one session stays out of every other session', () => {
        const a = identity('session-a')!;
        const b = identity('session-b')!;

        useLinkedReferenceDrafts.getState().set([issue(221)], a);

        expect(numbers(readLinkedReferences(a))).toEqual([221]);
        expect(readLinkedReferences(b)).toEqual([]);

        useLinkedReferenceDrafts.getState().set([issue(222)], b);
        expect(numbers(readLinkedReferences(a))).toEqual([221]);
        expect(numbers(readLinkedReferences(b))).toEqual([222]);
    });

    test('clearing the draft that sent leaves another draft untouched', () => {
        const a = identity('session-a')!;
        const b = identity('session-b')!;
        useLinkedReferenceDrafts.getState().set([issue(221)], a);
        useLinkedReferenceDrafts.getState().set([issue(222)], b);

        useLinkedReferenceDrafts.getState().set([], a);

        expect(readLinkedReferences(a)).toEqual([]);
        expect(numbers(readLinkedReferences(b))).toEqual([222]);
    });

    test('the same session in another directory is another composer', () => {
        const repo = identity('session-a', '/repo')!;
        const worktree = identity('session-a', '/repo/.worktrees/one')!;
        useLinkedReferenceDrafts.getState().set([issue(221)], repo);

        expect(readLinkedReferences(worktree)).toEqual([]);
    });

    test('deleting a draft drops its chips and keeps its neighbour', () => {
        const a = identity('session-a')!;
        const b = identity('session-b')!;
        useLinkedReferenceDrafts.getState().set([issue(221)], a);
        useLinkedReferenceDrafts.getState().set([issue(222)], b);

        clearChatDraft(a, true);

        expect(readLinkedReferences(a)).toEqual([]);
        expect(numbers(readLinkedReferences(b))).toEqual([222]);
    });

    test('a composer without a draft identity holds no chips', () => {
        useLinkedReferenceDrafts.getState().set([issue(221)], null);
        expect(readLinkedReferences(null)).toEqual([]);
    });

    test('moving chips merges additions at both identities and keeps the destination snapshot', () => {
        const from = identity('draft:work-a')!;
        const to = identity('session-a')!;
        useLinkedReferenceDrafts.getState().set([issue(221), issue(222)], from);
        useLinkedReferenceDrafts.getState().set([{ ...issue(221), contextText: 'Updated' }, issue(223)], to);

        useLinkedReferenceDrafts.getState().move(from, to);

        expect(readLinkedReferences(from)).toEqual([]);
        expect(numbers(readLinkedReferences(to))).toEqual([221, 222, 223]);
        expect(readLinkedReferences(to)[0].contextText).toBe('Updated');
        useLinkedReferenceDrafts.getState().move(from, to);
        useLinkedReferenceDrafts.getState().move(to, to);
        expect(numbers(readLinkedReferences(to))).toEqual([221, 222, 223]);
    });

    test('disconnecting Site A prunes Site A tracker chips across active, neighbour, and new-chat drafts while preserving Site B and repository chips', () => {
        const siteA = 'https://a.example.com';
        const siteB = 'https://b.example.com';
        const accountA = { id: `${siteA}:u-a`, name: 'Alice', instance: siteA, current: false, status: 'valid' as const };
        const accountB = { id: `${siteB}:u-b`, name: 'Bob', instance: siteB, current: true, status: 'valid' as const };
        useTrackerAuthStore.getState().setStatus('ext-jira', {
            connected: true,
            account: accountB,
            accounts: [accountA, accountB],
        });

        const chipA = trackerChip('ext-jira', 'PROJ-1', siteA);
        const chipB = trackerChip('ext-jira', 'OPS-2', siteB);
        const ghIssue = issue(221);

        const sessionA = identity('session-a')!;
        const sessionB = identity('session-b')!;
        const newChat = identity(null)!;

        useLinkedReferenceDrafts.getState().set([chipA, chipB, ghIssue], sessionA);
        useLinkedReferenceDrafts.getState().set([chipA], sessionB);
        useLinkedReferenceDrafts.getState().set([chipA, chipB], newChat);

        useTrackerAuthStore.getState().setStatus('ext-jira', {
            connected: true,
            account: accountB,
            accounts: [accountB],
        });

        expect(readLinkedReferences(sessionA)).toEqual([chipB, ghIssue]);
        expect(readLinkedReferences(sessionB)).toEqual([]);
        expect(readLinkedReferences(newChat)).toEqual([chipB]);

        useLinkedReferenceDrafts.getState().set([chipA, chipB], newChat);
        expect(readLinkedReferences(newChat)).toEqual([chipB]);

        useTrackerAuthStore.getState().setStatus('ext-jira', { connected: false });

        expect(readLinkedReferences(sessionA)).toEqual([ghIssue]);
        expect(readLinkedReferences(newChat)).toEqual([]);
    });

    test('switching active workspace on a site-less tracker keeps chips, while disconnecting a workspace prunes them', () => {
        const ws1 = { id: 'ws-1', name: 'Workspace One', current: true, status: 'valid' as const };
        const ws2 = { id: 'ws-2', name: 'Workspace Two', current: false, status: 'valid' as const };
        useTrackerAuthStore.getState().setStatus('linear', {
            connected: true,
            account: ws1,
            accounts: [ws1, ws2],
        });

        const linearChip = trackerChip('linear', 'ENG-10');
        const ghIssue = issue(99);
        const draft = identity('session-linear')!;
        useLinkedReferenceDrafts.getState().set([linearChip, ghIssue], draft);

        const switchedWs2 = { ...ws2, current: true };
        const inactiveWs1 = { ...ws1, current: false };
        useTrackerAuthStore.getState().setStatus('linear', {
            connected: true,
            account: switchedWs2,
            accounts: [inactiveWs1, switchedWs2],
        });
        expect(readLinkedReferences(draft)).toEqual([linearChip, ghIssue]);

        useTrackerAuthStore.getState().setStatus('linear', {
            connected: true,
            account: switchedWs2,
            accounts: [switchedWs2],
        });
        expect(readLinkedReferences(draft)).toEqual([ghIssue]);
    });
});
