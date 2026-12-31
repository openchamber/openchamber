import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { toast } from '@/components/ui';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { getDeferredSafeStorage } from '@/stores/utils/safeStorage';
import { PATH_NOTE_MEDIA_TYPE, SAVED_COPY_DETAIL, savedCopyNoteId, savedFileNoteText } from '@/sync/attachment-files';
import { useDraftAttachedFiles, useInputStore } from '@/sync/input-store';
import { MAX_DIRECT_VIDEO_BYTES } from '@/sync/model-attachment-paths';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useShownSessionSelection } from '../../useShownSessionSelection';
import { createComposerText } from '../state/composerText';
import { useComposerDraft } from '../state/useComposerDraft';
import { useComposerAttachmentCompatibility } from './useComposerAttachmentCompatibility';
import { useComposerInlineContext } from './useComposerInlineContext';

const a = { runtimeKey: getRuntimeKey(), directory: '/project', sessionId: 'a' };
const b = { ...a, sessionId: 'b' };
const c = { ...a, directory: '/other', sessionId: 'c' };
const clip = '[clip.mp4]';
const composerText = createComposerText('');
const warnings: string[] = [];
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let restoreToast: () => void;
const originalRaf = globalThis.requestAnimationFrame;

type Props = { target: typeof a; model: string; pinned?: boolean; btwModel?: string };

const metadata = (id: string) => {
    const providerId = id === 'video' ? 'google' : id;
    const video = ['google', 'github-copilot', 'openrouter', 'opencode-go'].includes(providerId);
    return { id: video ? 'video' : id, providerId, name: id, modalities: { input: ['text', video ? 'video' : id] } };
};

function Probe({ target, model, pinned = false, btwModel }: Props) {
    const btw = Boolean(btwModel);
    const identity = useShownSessionSelection(target);
    const column = { columnPinned: pinned };
    const sessionScope = {
        currentSessionId: btw ? 'parent' : identity.sessionId,
        isBtwActive: btw, btwComposerSessionId: btw ? identity.sessionId : null,
        activeRuntimeKey: identity.runtimeKey, chatDraftIdentity: identity,
        currentDirectory: identity.directory, currentSessionDirectoryForSync: identity.directory,
        snippetDirectory: identity.directory, newSessionDraftOpen: false,
        attachedFiles: useDraftAttachedFiles(identity),
    };
    const inlineContext = useComposerInlineContext({ sessionScope, column, preferences: { isMobile: true } });
    useComposerDraft({
        identity, initialDraft: { identity: a, text: '' }, text: composerText,
        setMessage: composerText.set, confirmedMentionsRef: React.useRef(new Set<string>()),
    });
    const selection = {
        currentModelMetadata: metadata(model),
        btwModelMetadata: btwModel ? metadata(btwModel) : undefined,
    };
    const dependencies = { selection, sessionScope, i18n: useI18n(), column, inlineContext, draftText: { composerText } };
    useComposerAttachmentCompatibility(dependencies);
    return null;
}

const show = (target: typeof a, model: string, live = target, options?: Pick<Props, 'pinned' | 'btwModel'>) => act(() => {
    useSessionUIStore.setState({ currentSessionId: live.sessionId, currentSessionDirectory: live.directory });
    root.render(<I18nProvider><Probe target={target} model={model} {...options} /></I18nProvider>);
});

const attach = (identity = a, text = clip) => act(() => {
    useInputStore.getState().addRestoredAttachment({ filename: 'clip.mp4', mimeType: 'video/mp4', url: 'data:video/mp4;base64,eA==' });
    composerText.set(text);
    expect(useInputStore.getState().getAttachedFiles(identity).length).toBe(1);
});

beforeEach(() => {
    getDeferredSafeStorage().removeItem('openchamber.chatDrafts.v2');
    useInputStore.setState({ attachedFiles: [], attachmentDraftKey: null, attachmentDrafts: new Map() });
    useInlineCommentDraftStore.setState({ drafts: {} });
    dom = installHookTestDom();
    globalThis.requestAnimationFrame = () => 0;
    root = createRoot(dom.container);
    composerText.set('');
    warnings.length = 0;
    const info = spyOn(toast, 'info').mockImplementation((message) => { warnings.push(String(message)); return 'info'; });
    restoreToast = () => info.mockRestore();
});

afterEach(() => {
    act(() => root.unmount());
    restoreToast();
    globalThis.requestAnimationFrame = originalRaf;
    dom.restore();
});

for (const destination of [b, c]) {
    test(`a loaded session in ${destination.directory} never checks the outgoing draft against its model`, () => {
        show(a, 'video');
        attach();
        show(destination, 'notes');
        expect(composerText.get()).toBe('');
        expect(warnings).toEqual([]);
        show(a, 'video');
        expect(composerText.get()).toBe(clip);
        show(a, 'notes');
        expect(warnings.length).toBe(1);
    });
}

test('a cold switch superseded by another project waits for the shown draft', () => {
    show(a, 'video');
    attach();
    show(a, 'notes', b);
    show(a, 'other', c);
    expect(warnings).toEqual([]);
    show(c, 'other');
    attach(c);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('other');
});

test('returning on the same model remembers each draft, even with identical filenames', () => {
    show(a, 'notes');
    attach();
    expect(warnings.length).toBe(1);
    show(b, 'notes');
    show(a, 'notes');
    expect(warnings.length).toBe(1);
    show(b, 'notes');
    attach(b);
    expect(warnings.length).toBe(2);
    show(a, 'notes');
    expect(warnings.length).toBe(2);
    act(() => composerText.set(''));
    show(b, 'notes');
    expect(composerText.get()).toBe(clip);
    show(a, 'notes');
    expect(composerText.get()).toBe('');
    expect(warnings.length).toBe(2);
});

test('deleting a chip keeps its file quiet across model and session changes until Undo', () => {
    show(a, 'video');
    attach();
    act(() => composerText.set(''));
    show(a, 'notes');
    expect(warnings).toEqual([]);
    show(b, 'notes');
    show(a, 'notes');
    expect(warnings).toEqual([]);
    expect(useInputStore.getState().attachedFiles.length).toBe(1);
    act(() => composerText.set(clip));
    act(() => composerText.set(`${clip} more`));
    expect(warnings.length).toBe(1);
    act(() => composerText.set('more'));
    act(() => composerText.set(`${clip} more`));
    expect(warnings.length).toBe(2);
});

test('inline comment edits and annotation screenshots can make retained files sendable', () => {
    show(a, 'notes');
    attach(a, '');
    const comments = useInlineCommentDraftStore.getState();
    const target = { directory: a.directory, sessionKey: a.sessionId };
    act(() => {
        useInputStore.getState().addRestoredAttachment({ filename: 'page.png', mimeType: 'image/png', url: 'data:image/png;base64,eA==' });
        comments.addDraft(target, {
            id: 'note', source: 'preview-annotation', fileLabel: 'page', language: 'text',
            startLine: 1, endLine: 1, code: 'page', text: 'review', screenshot: 'page.png',
        });
    });
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('page.png');
    act(() => { comments.updateDraft(target, 'note', { text: clip }); });
    expect(warnings.length).toBe(2);
    expect(warnings[1]).toContain('clip.mp4');
});

test('a pinned composer checks its own attachments independently of the main selection', () => {
    show(a, 'notes', b, { pinned: true });
    attach();
    expect(warnings.length).toBe(1);
});

test('a cited clip is rechecked when its size or the provider changes', () => {
    show(a, 'video');
    attach();
    const resize = (size: number) => act(() => {
        useInputStore.setState(({ attachedFiles }) => ({ attachedFiles: attachedFiles.map((file) => ({ ...file, size })) }));
    });
    resize(MAX_DIRECT_VIDEO_BYTES);
    expect(warnings).toEqual([]);
    resize(MAX_DIRECT_VIDEO_BYTES + 1);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toBe("Video over 20 MB can't go to video directly. The message will give the agent a file path for clip.mp4.");
    show(a, 'notes');
    expect(warnings[1]).toBe("notes can't read Video input in clip.mp4. When you send, the agent will receive paths to the saved files.");
    show(a, 'video');
    warnings.length = 1;
    resize(MAX_DIRECT_VIDEO_BYTES);
    show(a, 'github-copilot');
    show(a, 'github-copilot');
    show(a, 'openrouter');
    show(a, 'opencode-go');
    expect(warnings.length).toBe(3);
});

test('BTW checks attachment changes and Undo against the model selected for the question', () => {
    show(a, 'notes', b, { btwModel: 'video' });
    attach();
    act(() => composerText.set(''));
    act(() => composerText.set(clip));
    expect(warnings).toEqual([]);
    show(a, 'video', b, { btwModel: 'question' });
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('question');
    act(() => composerText.set(''));
    act(() => composerText.set(clip));
    expect(warnings.length).toBe(2);
    expect(warnings[1]).toContain('question');
});

test('a side question uses its own provider when both models list video', () => {
    show(a, 'github-copilot', b, { btwModel: 'video' });
    attach();
    expect(warnings).toEqual([]);
    show(a, 'video', b, { btwModel: 'openrouter' });
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('openrouter');
});

test('a clip restored with its saved copy after a failed send appears once in the warning', () => {
    show(a, 'video');
    attach();
    const [file] = useInputStore.getState().attachedFiles;
    const note = { ...file, id: savedCopyNoteId(file.id), mimeType: 'text/plain', dataUrl: `data:${PATH_NOTE_MEDIA_TYPE};base64,eA==` };
    act(() => useInputStore.setState({ attachedFiles: [file, note] }));
    show(a, 'notes');
    expect(warnings.length).toBe(1);
    expect(warnings[0].match(/clip\.mp4/g)).toHaveLength(1);
});

test('Edit and Fork restore independent IDs for the clip and its saved copy but warn once', () => {
    show(a, 'video');
    attach();
    const note = savedFileNoteText('clip.mp4', '/tmp/clip.mp4', SAVED_COPY_DETAIL, { sizeBytes: 1 });
    act(() => useInputStore.getState().addRestoredAttachment({
        filename: 'clip.mp4', mimeType: 'text/plain', url: `data:text/plain;base64,${btoa(note)}`,
    }));
    show(a, 'notes');
    expect(warnings.length).toBe(1);
    expect(warnings[0].match(/clip\.mp4/g)).toHaveLength(1);
});
