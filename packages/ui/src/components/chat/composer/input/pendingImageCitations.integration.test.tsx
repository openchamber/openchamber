import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { toast } from '@/components/ui';
import { readChatDraft, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { useInputStore, type AddAttachedFileOptions } from '@/sync/input-store';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { ComposerEditor, type ComposerEditorHandle } from '../editor/ComposerEditor';
import type { ComposerLanguageContext } from '../language/tokenize';
import { LargeTextPasteGesture } from '../../composer/largeTextPaste';
import { MentionCompletionState } from '../state/mentionCompletion';
import { createComposerText, useComposerTextValue, type ComposerText } from '../state/composerText';
import { useComposerDraft } from '../state/useComposerDraft';
import { PastedSessionIds } from '../pastedSessionIds';
import { useComposerEditorActions } from './useComposerEditorActions';
import { useComposerFileIntake } from './useComposerFileIntake';
import { useComposerPaste } from './useComposerPaste';

const languageContext: ComposerLanguageContext = {
    inputMode: 'normal', knownAgentNames: new Set(), confirmedMentions: new Set(),
    knownSlashNames: new Set(), knownSnippetTriggers: new Set(), attachmentFilenames: [],
};

type AttachFile = (
    file: File,
    target?: ChatDraftIdentity | null,
    onAttached?: (files: ReadonlyArray<AttachedFile>) => void,
    options?: AddAttachedFileOptions,
) => Promise<boolean>;

type HarnessApi = {
    composerText: ComposerText;
    intake: ReturnType<typeof useComposerFileIntake>;
    setMessage: (value: string, options?: { otherDraft?: boolean }) => void;
    editorRef: React.RefObject<ComposerEditorHandle | null>;
};

const noop = () => undefined;

describe('pending image citations through the composer editor', () => {
    let windowInstance: Window;
    let root: Root;
    let api: HarnessApi;
    let attachFile: AttachFile;
    let errorToasts: unknown[][];
    let spies: Array<{ mockRestore: () => void }>;
    let readerGate: Promise<void> | null = null;
    let descriptors: Map<string, PropertyDescriptor | undefined>;

    class DataUrlReader {
        result: string | null = null;
        error: Error | null = null;
        onload?: () => void;
        onerror?: () => void;
        onabort?: () => void;

        readAsDataURL() {
            const finish = () => {
                this.result = 'data:image/png;base64,cGhvdG8=';
                this.onload?.();
            };
            if (readerGate) void readerGate.then(finish);
            else finish();
        }
    }

    const identity = (sessionId: string): ChatDraftIdentity => ({
        runtimeKey: 'runtime', directory: '/repo', sessionId,
    });

    const Harness = ({ draftIdentity }: { draftIdentity: ChatDraftIdentity }) => {
        const [composerText] = React.useState(() => createComposerText(''));
        const value = useComposerTextValue(composerText, (current) => current);
        const [valueRevision, setValueRevision] = React.useState(0);
        const [historyRevision, setHistoryRevision] = React.useState(0);
        const editorRef = React.useRef<ComposerEditorHandle | null>(null);
        const confirmedMentionsRef = React.useRef(new Set<string>());
        const shellTriggerNormalizationRef = React.useRef(false);
        const dropZoneRef = React.useRef<HTMLDivElement | null>(null);
        const suppressNextFileDropTextInsertRef = React.useRef(false);
        const pendingDroppedAbsolutePathsRef = React.useRef<string[]>([]);
        const suppressNextFileDropTextInsertTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
        const suppressNextFileMentionPasteRef = React.useRef(false);
        const suppressNextFileMentionPasteTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
        const pendingPastedAttachmentFilenamesRef = React.useRef(new Set<string>());
        const pendingAttachWorkRef = React.useRef(new Set<Promise<void>>());
        const largeTextPasteOfferIdRef = React.useRef(0);
        const pastedSessionIds = React.useRef(new PastedSessionIds()).current;
        const mentionCompletion = React.useRef(new MentionCompletionState()).current;
        const largeTextPasteGesture = React.useRef(new LargeTextPasteGesture()).current;
        const setMessage = React.useCallback((next: string, options?: { otherDraft?: boolean }) => {
            if (options?.otherDraft) setHistoryRevision((revision) => revision + 1);
            if (next === composerText.get()) return;
            composerText.set(next);
            setValueRevision((revision) => revision + 1);
        }, [composerText]);

        useComposerDraft({
            text: composerText,
            setMessage,
            confirmedMentionsRef,
            identity: draftIdentity,
            initialDraft: { identity: draftIdentity, text: '' },
        });

        // SAFETY: the hooks read only the members these fakes provide; the rest of each dependency is never touched.
        const editorActions = useComposerEditorActions({
            preferences: { isMobile: false, largeTextPasteBehavior: 'inline' },
            expansion: { isComposerExpanded: false },
            largePasteScope: { getLargeTextPasteScope: () => '' },
            autocompleteState: {
                openAutocomplete: null,
                autocompleteQuery: '',
                mentionCompletion,
                setOpenAutocomplete: noop,
                setAutocompleteQuery: noop,
                completingMentionRef: { current: false },
                closeAutocomplete: noop,
            },
            draftText: {
                composerText,
                setMessage,
                setEditorValueRevision: setValueRevision,
                setInputMode: noop,
            } as never,
            editorState: { composerRef: editorRef, shellTriggerNormalizationRef },
            dropState: {
                dropZoneRef,
                suppressNextFileDropTextInsertRef,
                pendingDroppedAbsolutePathsRef,
                suppressNextFileDropTextInsertTimeoutRef,
                suppressNextFileMentionPasteRef,
                suppressNextFileMentionPasteTimeoutRef,
            },
            column: { columnPinned: false },
            i18n: { t: ((key: string) => key) as never },
            largePasteState: { largeTextPasteGesture },
            sessionScope: {
                clearAbortPrompt: noop,
                isBtwActive: false,
                btwSessionId: null,
                currentSessionId: draftIdentity.sessionId,
                abortCurrentOperation: async () => {},
                pickSessionAgent: noop,
                inputMode: 'normal',
            },
            sessionLifecycle: { handleOpenMobilePanel: noop },
            selection: {
                currentProviderId: '',
                currentModelId: '',
                agents: [],
                currentAgentName: '',
                setAgent: noop,
                pinnedComposerSelection: null,
            },
            language: {
                pastedSessionIds,
                linkPastedSessionId: async () => {},
                setOpenSharedPageKey: noop,
            },
            referenceDrafts: { receivedPageBases: [], updateLinkedReferences: noop },
        });

        // SAFETY: the hook reads only the members these fakes provide; the rest of each dependency is never touched.
        const intake = useComposerFileIntake({
            editorState: { composerRef: editorRef },
            draftText: { composerText, setMessage },
            i18n: { t: ((key: string, vars?: Record<string, string>) => `${key}${vars ? JSON.stringify(vars) : ''}`) as never },
            attachmentWork: { pendingPastedAttachmentFilenamesRef, pendingAttachWorkRef },
            editorActions: {
                insertTextAtSelection: editorActions.insertTextAtSelection,
                pendingImageCitations: editorActions.pendingImageCitations,
            },
            selection: { currentModelMetadata: undefined, btwModelMetadata: undefined } as never,
            sessionScope: {
                addAttachedFile: (...args: Parameters<AttachFile>) => attachFile(...args),
                chatDraftIdentity: draftIdentity,
                attachedFiles: [],
                isBtwActive: false,
                newSessionDraft: { draftId: null },
                newSessionDraftOpen: false,
            } as never,
            largePasteState: {
                largeTextPasteOfferIdRef,
                setLargeTextPasteOffer: noop,
            } as never,
            mobileShell: { mobileShell: { expanded: true, expand: noop } as never },
        });

        // SAFETY: the hook reads only the members these fakes provide; the rest of each dependency is never touched.
        const paste = useComposerPaste({
            sessionScope: {
                inputMode: 'normal',
                isBtwActive: false,
                currentSessionId: draftIdentity.sessionId,
                newSessionDraftOpen: false,
                addAttachedFile: (...args: Parameters<AttachFile>) => attachFile(...args),
            } as never,
            language: {
                sessionLinkOrigins: new Set(),
                resolveSessionLinks: async () => {},
                readPastedReferenceLinks: async () => {},
                pastedSessionIds,
            } as never,
            editorState: { composerRef: editorRef },
            draftText: { composerText, setMessage },
            largePasteState: {
                largeTextPasteGesture,
                largeTextPasteOfferIdRef,
                setLargeTextPasteOffer: noop,
            } as never,
            attachmentWork: { pendingPastedAttachmentFilenamesRef },
            i18n: { t: ((key: string) => key) as never },
            referenceDrafts: { receivedPageBases: [] },
            editorActions: {
                updateAutocompleteState: editorActions.updateAutocompleteState,
                markFileMentionPasteSuppression: editorActions.markFileMentionPasteSuppression,
                insertTextAtSelection: editorActions.insertTextAtSelection,
                attachShareLink: editorActions.attachShareLink,
            },
            preferences: { largeTextPasteBehavior: 'inline' },
            largePasteScope: { readLargeTextPasteSnapshot: () => null } as never,
            fileIntake: { attachFilesWithCitation: intake.attachFilesWithCitation },
            mobileShell: { mobileShell: { focused: false, expanded: true, expand: noop } as never },
        });

        api = { composerText, intake, setMessage, editorRef };

        return (
            <div ref={dropZoneRef}>
                <ComposerEditor
                    ref={editorRef}
                    value={value}
                    valueRevision={valueRevision}
                    historyRevision={historyRevision}
                    languageContext={languageContext}
                    onChange={editorActions.handleComposerChange}
                    onPaste={(event) => { void paste.handlePaste(event); }}
                />
            </div>
        );
    };

    const show = async (draftIdentity: ChatDraftIdentity) => {
        await act(async () => root.render(<Harness draftIdentity={draftIdentity} />));
    };

    const pasteLink = async (url: string) => {
        const content = windowInstance.document.querySelector('.cm-content');
        if (!content) throw new Error('Composer not mounted');
        const clipboardData = new windowInstance.DataTransfer();
        clipboardData.setData('text/plain', url);
        const event = new windowInstance.ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
        await act(async () => {
            content.dispatchEvent(event);
        });
    };

    beforeEach(async () => {
        windowInstance = new Window({ url: 'http://localhost' });
        const globals = {
            window: windowInstance,
            document: windowInstance.document,
            navigator: windowInstance.navigator,
            HTMLElement: windowInstance.HTMLElement,
            Element: windowInstance.Element,
            Node: windowInstance.Node,
            MutationObserver: windowInstance.MutationObserver,
            ResizeObserver: windowInstance.ResizeObserver,
            requestAnimationFrame: windowInstance.requestAnimationFrame.bind(windowInstance),
            cancelAnimationFrame: windowInstance.cancelAnimationFrame.bind(windowInstance),
            getComputedStyle: windowInstance.getComputedStyle.bind(windowInstance),
            FileReader: DataUrlReader,
            IS_REACT_ACT_ENVIRONMENT: true,
        };
        descriptors = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
        for (const [name, value] of Object.entries(globals)) {
            Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
        }
        errorToasts = [];
        readerGate = null;
        attachFile = async () => false;
        useInputStore.setState({ attachmentDraftKey: null, attachedFiles: [], attachmentDrafts: new Map() });
        spies = [
            spyOn(toast, 'loading').mockImplementation(() => 'loading'),
            spyOn(toast, 'dismiss').mockImplementation(() => 'loading'),
            spyOn(toast, 'info').mockImplementation(() => 'info'),
            spyOn(toast, 'error').mockImplementation((message) => { errorToasts.push([message]); return 'error'; }),
        ];
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        await show(identity('initial'));
    });

    afterEach(async () => {
        for (const spy of spies.splice(0)) spy.mockRestore();
        await act(async () => root.unmount());
        windowInstance.close();
        for (const [name, descriptor] of descriptors) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
    });

    test('failure after a paste-link wrap removes the moved citation and keeps an identical typed one', async () => {
        const draft = identity('failure');
        await show(draft);
        await act(async () => api.setMessage('Review [bad.png]   '));
        let release: () => void = () => {};
        const gate = new Promise<void>((resolve) => { release = resolve; });
        attachFile = async () => {
            await gate;
            return false;
        };

        let work = Promise.resolve();
        await act(async () => {
            work = api.intake.attachFilesWithCitation([
                new File(['photo'], 'bad.png', { type: 'image/png' }),
            ]);
            await Promise.resolve();
        });
        expect(api.composerText.get()).toBe('Review [bad.png]   [bad.png]');

        await act(async () => api.editorRef.current?.setSelection(0, 'Review'.length));
        await pasteLink('http://a');
        expect(api.composerText.get()).toBe('[Review](http://a) [bad.png]   [bad.png]');
        // The user's typed citation has shifted into the old pending offset (19),
        // while the pending one moved to 31.

        release();
        await act(async () => { await work; });
        expect(api.composerText.get()).toBe('[Review](http://a) [bad.png]   ');
        expect(errorToasts).toEqual([['chat.chatInput.toast.attachFileFailed']]);
    });

    for (const early of [true, false]) {
        test(`chat switch through the editor cleans a wrapped citation and survives returning ${early ? 'before' : 'after'} the read settles`, async () => {
            const first = identity(`switch-first-${early}`);
            const second = identity(`switch-second-${early}`);
            await show(first);
            await act(async () => api.setMessage('Review [bad.png]   '));
            let release: () => void = () => {};
            readerGate = new Promise<void>((resolve) => { release = resolve; });
            attachFile = (file, target, onAttached, options) => (
                useInputStore.getState().addAttachedFile(file, target, onAttached, options)
            );

            let work = Promise.resolve();
            await act(async () => {
                work = api.intake.attachFilesWithCitation([
                    new File(['photo'], 'bad.png', { type: 'image/png' }),
                ]);
                await Promise.resolve();
            });
            await act(async () => api.editorRef.current?.setSelection(0, 'Review'.length));
            await pasteLink('http://a');
            expect(api.composerText.get()).toBe('[Review](http://a) [bad.png]   [bad.png]');

            await show(second);
            expect(readChatDraft(first).text).toBe('[Review](http://a) [bad.png]   ');
            expect(readChatDraft(second).text).toBe('');
            if (!early) {
                release();
                await act(async () => { await work; });
            }

            await show(first);
            expect(api.composerText.get()).toBe('[Review](http://a) [bad.png]   ');
            if (early) {
                release();
                await act(async () => { await work; });
                expect(api.composerText.get()).toBe('[Review](http://a) [bad.png]   ');
            }
            expect(useInputStore.getState().getAttachedFiles(first)).toEqual([]);
            expect(useInputStore.getState().getAttachedFiles(second)).toEqual([]);
            expect(readChatDraft(first).text).toBe('[Review](http://a) [bad.png]   ');
        });
    }

    test('an explicit other-draft write clears tracking without touching the new draft', async () => {
        const draft = identity('explicit-other');
        await show(draft);
        let release: () => void = () => {};
        const gate = new Promise<void>((resolve) => { release = resolve; });
        attachFile = async () => {
            await gate;
            return false;
        };

        let work = Promise.resolve();
        await act(async () => {
            work = api.intake.attachFilesWithCitation([
                new File(['photo'], 'bad.png', { type: 'image/png' }),
            ]);
            await Promise.resolve();
        });
        expect(api.composerText.get()).toBe('[bad.png]');

        await act(async () => api.setMessage('Other [bad.png]', { otherDraft: true }));
        expect(api.composerText.get()).toBe('Other [bad.png]');
        release();
        await act(async () => { await work; });
        expect(api.composerText.get()).toBe('Other [bad.png]');
    });

    test('a failed multi-image pick removes both moved placeholders and keeps the typed copies', async () => {
        const draft = identity('multi-failure');
        await show(draft);
        await act(async () => api.setMessage('Review [bad.png] [bad-2.png]'));
        let release: () => void = () => {};
        const gate = new Promise<void>((resolve) => { release = resolve; });
        attachFile = async () => {
            await gate;
            return false;
        };

        let work = Promise.resolve();
        await act(async () => {
            work = api.intake.attachFilesWithCitation([
                new File(['one'], 'bad.png', { type: 'image/png' }),
                new File(['two'], 'bad-2.png', { type: 'image/png' }),
            ]);
            await Promise.resolve();
        });
        expect(api.composerText.get()).toBe('Review [bad.png] [bad-2.png] [bad.png] [bad-2.png]');

        await act(async () => api.editorRef.current?.setSelection(0, 'Review'.length));
        await pasteLink('http://a');
        expect(api.composerText.get()).toBe('[Review](http://a) [bad.png] [bad-2.png] [bad.png] [bad-2.png]');

        release();
        await act(async () => { await work; });
        expect(api.composerText.get()).toBe('[Review](http://a) [bad.png] [bad-2.png]');
    });

    test('a successful conversion renames its tracked citation and leaves the same filename typed later', async () => {
        const draft = identity('rename');
        await show(draft);
        let release: () => void = () => {};
        const gate = new Promise<void>((resolve) => { release = resolve; });
        attachFile = async (_file, _target, onAttached) => {
            await gate;
            onAttached?.([{
                id: 'landed', file: new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' }),
                dataUrl: '', mimeType: 'image/jpeg', filename: 'photo.jpg', size: 4, source: 'local',
            }]);
            return true;
        };

        let work = Promise.resolve();
        await act(async () => {
            work = api.intake.attachFilesWithCitation([
                new File(['heic'], 'photo.heic', { type: 'image/heic' }),
            ]);
            await Promise.resolve();
        });
        expect(api.composerText.get()).toBe('[photo.heic]');
        await act(async () => api.editorRef.current?.insertText(' [photo.heic]'));
        expect(api.composerText.get()).toBe('[photo.heic] [photo.heic]');

        release();
        await act(async () => { await work; });
        expect(api.composerText.get()).toBe('[photo.jpg] [photo.heic]');
        expect(errorToasts).toEqual([]);
    });
});
