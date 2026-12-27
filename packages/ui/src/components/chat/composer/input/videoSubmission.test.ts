import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { getChatDraftIdentityKey } from '@/lib/chatDraftPersistence';
import { useAuthSessionStore } from '@/lib/runtime-auth-expiry';
import { getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import * as metadata from '@/lib/video/metadata';
import { useConfigStore } from '@/stores/useConfigStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore, type NewSessionDraftState } from '@/sync/session-ui-store';
import { createComposerText } from '../state/composerText';
import { NEW_CHAT_DRAFT_DIRECTORY } from './composerDraftIdentity';
import { saveAttachmentsHeldForSend, saveComposerAttachments, useAttachmentUploads } from './saveAttachmentsHeldForSend';
import { heldVideoFixture } from './videoSubmission.test-utils';

const session = useSessionUIStore.getState();
const directory = '/chats/488';
const draft = { ...session.newSessionDraft, open: true, draftId: 488, target: 'chat' as const, preparedChatDirectory: directory,
    directoryOverride: null, selectedProjectId: null };
const chat = { directory: NEW_CHAT_DRAFT_DIRECTORY, runtimeKey: getRuntimeKey(), sessionId: null };
const key = getChatDraftIdentityKey(chat);
const files = () => useInputStore.getState().attachedFiles;
const auth = useAuthSessionStore.getState();
let fixture: ReturnType<typeof heldVideoFixture>;
let probe: { mockRestore: () => void };
let text: ReturnType<typeof createComposerText>;

beforeEach(() => {
    fixture = heldVideoFixture(key, ['local.mp4', 'second.mp4']);
    text = createComposerText('[local.mp4] [second.mp4]');
    useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: draft });
    useConfigStore.setState({ getModelMetadata: (providerId, id) => ({ providerId, id, modalities: { input: ['text', 'image'] } }) });
    probe = spyOn(metadata, 'probeVideoMetadata').mockResolvedValue({ sizeBytes: 4, duration: 5 });
});

afterEach(() => {
    probe.mockRestore();
    fixture.restore();
    useAuthSessionStore.setState(auth, true);
    useSessionUIStore.setState(session, true);
});

const submit = (snapshot: NewSessionDraftState = draft, sent = files(), modeSignal?: AbortSignal) => saveComposerAttachments({
    newSessionDraftOpen: true, newSessionDraft: snapshot, currentSessionId: null, isBtwActive: false, btwDirectory: null,
    currentSessionDirectoryForSync: '/previous', currentDirectory: '/previous', chatDraftIdentity: chat,
}, undefined, sent, key => key, ['image'], text, { modeSignal });

test('an unresolved session cannot upload to the previous project', async () => {
    const target = { ...chat, directory: '/previous', sessionId: 'ses_unresolved' };
    const closed = { ...draft, open: false };
    useSessionUIStore.setState({ currentSessionId: target.sessionId, newSessionDraft: closed, currentSessionDirectory: null });
    useInputStore.setState({ attachmentDraftKey: getChatDraftIdentityKey(target) });
    const scope = { newSessionDraftOpen: false, newSessionDraft: closed, currentSessionId: target.sessionId, isBtwActive: false,
        btwDirectory: null, currentSessionDirectoryForSync: null, currentDirectory: '/previous', chatDraftIdentity: target };
    expect(await saveComposerAttachments(scope, target.directory, files(), key => key, ['image'], text)).toBe('stopped');
    expect(fixture.write).not.toHaveBeenCalled();
});

test('two work drafts sharing a project cannot use the same attachment slot', async () => {
    const project = { ...draft, target: 'project' as const, workDraftId: 'a', directoryOverride: '/repo' };
    const other = { ...chat, sessionId: 'draft:b', directory: '/repo' };
    useSessionUIStore.setState({ newSessionDraft: project });
    useInputStore.setState({ attachmentDraftKey: getChatDraftIdentityKey(other) });
    expect(await saveAttachmentsHeldForSend(other, '/repo', files(), key => key, ['image'], 'normal', text,
        { draft: project })).toBe('stopped');
    expect(await saveAttachmentsHeldForSend(null, '/repo', files(), key => key, ['image'], 'normal', text,
        { parallelCurrent: () => true })).toBe('stopped');
    expect(fixture.write).not.toHaveBeenCalled();
});

test('a prepared Windows Chat folder accepts ordinary Send', async () => {
    const windows = { ...draft, preparedChatDirectory: 'C:/chats/488' };
    useSessionUIStore.setState({ newSessionDraft: windows });
    expect(await submit(windows)).toBe('saved');
    expect(fixture.write.mock.calls.map(call => call[0])).toEqual(['C:/chats/488', 'C:/chats/488']);
});

for (const change of ['none', 'missing', 'caption', 'draft', 'folder', 'runtime', 'remove', 'cancel', 'auth restored', 'switch back']) {
    test(`pending No project folder rechecks its destination and input: ${change}`, async () => {
        const pending = { ...draft, preparedChatDirectory: null };
        let resolve!: (path: string | null) => void;
        useSessionUIStore.setState({ newSessionDraft: pending,
            prepareChatDraftDirectory: () => new Promise(done => { resolve = done; }) });
        const controller = new AbortController();
        const saving = submit(pending, files(), controller.signal);
        expect(fixture.write).not.toHaveBeenCalled();
        if (change === 'caption') text.set('A different message');
        if (change === 'remove') useInputStore.getState().removeAttachedFile(files()[0].id);
        if (change === 'cancel') controller.abort();
        if (change === 'auth restored') {
            useAuthSessionStore.getState().markExpired();
            useAuthSessionStore.getState().markAuthenticated();
        }
        if (change === 'switch back') {
            useSessionUIStore.setState({ newSessionDraft: { ...pending, target: 'project', directoryOverride: '/other' } });
            useSessionUIStore.setState({ newSessionDraft: pending });
        }
        if (change === 'runtime') {
            switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'other-fixture' });
            switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: chat.runtimeKey });
        }
        useSessionUIStore.setState({ newSessionDraft: { ...draft, draftId: change === 'draft' ? 700 : draft.draftId,
            preparedChatDirectory: change === 'folder' ? '/chats/other' : directory } });
        resolve(change === 'missing' ? null : directory);
        expect(await saving).toBe(change === 'none' ? 'saved' : 'stopped');
        expect(fixture.write.mock.calls.map(call => call[0])).toEqual(change === 'none' ? [directory, directory] : []);
    });
}

test('a folder change during the first upload blocks the second and retains the local draft', async () => {
    const sent = files();
    fixture.write.mockImplementationOnce(async (_, items) => {
        useSessionUIStore.setState({ newSessionDraft: { ...draft, preparedChatDirectory: '/chats/other' } });
        return items.map(({ filename }) => ({ filename, path: `/saved/${filename}` }));
    });
    expect(await submit()).toBe('stopped');
    expect(fixture.write).toHaveBeenCalledTimes(1);
    expect(files()).toEqual(sent);
    expect(useAttachmentUploads.getState().size).toBe(0);
});

for (const parallel of [false, true]) {
    const mode = parallel ? 'parallel' : 'ordinary';
    const root = '/topic';
    const project = { id: 'demo', path: '/primary/app' };
    const owner = { ...chat, directory: root };
    const start = { worktreeRoot: root, directory: `${root}/app` };
    const worktree: NewSessionDraftState = { ...draft, target: 'project', preparedChatDirectory: null, selectedProjectId: project.id,
        directoryOverride: root, worktreeStartDirectory: start };
    const send = (snapshot: NewSessionDraftState) => parallel
        ? saveAttachmentsHeldForSend(null, project.path, files(), key => key, ['image'], 'normal', text, { draft: snapshot, parallelCurrent: () => true })
        : saveComposerAttachments({ newSessionDraftOpen: true, newSessionDraft: snapshot, currentSessionId: null, isBtwActive: false,
            btwDirectory: null, currentSessionDirectoryForSync: null, currentDirectory: '/previous', chatDraftIdentity: owner },
        undefined, files(), key => key, ['image'], text);

    for (const change of ['request', 'bootstrap', 'traversal', 'stale snapshot', 'lost resolution', 'changed slot', 'between writes',
        ...(parallel ? ['wrong project path'] : [])]) {
        test(`${mode} worktree videos reject ${change}`, async () => {
            const projects = useProjectsStore.getState();
            const snapshot = { ...worktree };
            if (change === 'request') snapshot.pendingWorktreeRequestId = 'creating';
            if (change === 'bootstrap') snapshot.bootstrapPendingDirectory = '/other';
            if (change === 'traversal') snapshot.worktreeStartDirectory = { ...start, directory: `${root}/../previous` };
            const live = { ...snapshot };
            if (change === 'stale snapshot') live.worktreeStartDirectory = { ...start, directory: `${root}/new` };
            if (change === 'lost resolution') live.worktreeStartDirectory = null;
            const sent = files();
            try {
                useProjectsStore.setState({ projects: [change === 'wrong project path' ? { ...project, path: '/other' } : project], activeProjectId: project.id });
                useSessionUIStore.setState({ newSessionDraft: live });
                useInputStore.setState({ attachmentDraftKey: getChatDraftIdentityKey(change === 'changed slot' ? { ...owner, directory: start.directory } : owner) });
                if (change === 'between writes') fixture.write.mockImplementationOnce(async (_, items) => {
                    useSessionUIStore.getState().setDraftWorktreeStartDirectory(snapshot.draftId, root, null);
                    useSessionUIStore.getState().setDraftWorktreeStartDirectory(snapshot.draftId, root, start.directory);
                    return items.map(({ filename }) => ({ filename, path: `/saved/${filename}` }));
                });
                expect(await send(snapshot)).toBe('stopped');
                expect(fixture.write.mock.calls.map(call => call[0])).toEqual(change === 'between writes' ? [parallel ? project.path : start.directory] : []);
                expect(files()).toEqual(sent);
            } finally { useProjectsStore.setState(projects, true); }
        });
    }
}
