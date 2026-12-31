import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { ChangeSet } from '@codemirror/state';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { toast } from '@/components/ui';
import { opencodeClient } from '@/lib/opencode/client';
import { readTempFileSource } from '@/lib/opencode/temp-files';
import { useInputStore, type AddAttachedFileOptions } from '@/sync/input-store';
import { useUIStore } from '@/stores/useUIStore';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { fileCommentKey, fileCommentStore } from '@/lib/unfinishedComments';
import { attachmentsCitedIn } from '@/lib/attachmentIdentity';
import { useConfigStore } from '@/stores/useConfigStore';
import { getChatDraftIdentityKey, readChatDraft, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import type { LargeTextPasteChoiceAction, LargeTextPasteChoiceKind } from '../ui/LargeTextPasteChoice';
import { useComposerFileIntake, useComposerVideoOffer, videoDraftKey } from './useComposerFileIntake';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { I18nProvider } from '@/lib/i18n';
import type { DownscaleReply } from '@/lib/video/downscale';
import { createComposerText } from '../state/composerText';
import { useComposerDraft } from '../state/useComposerDraft';
import { PendingImageCitations } from './pendingImageCitations';
import { AttachmentDownscaleRow } from './AttachmentDownscaleRow';

type Offer = { id: number; kind: LargeTextPasteChoiceKind; resolve: (action: LargeTextPasteChoiceAction, explicitlyChosen: boolean, typedText?: string) => void; onDismiss?: () => void };
type Intake = ReturnType<typeof useComposerFileIntake>;

const DOCX = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);

describe('useComposerFileIntake', () => {
    let windowInstance: Window;
    let root: Root;
    let draft: string;
    let intake: Intake | null;
    let offer: Offer | null;
    let pendingWork: Set<Promise<void>>;
    let attached: string[];
    let writes: Array<{ directory: string | null | undefined; current?: boolean; files: Array<{ filename: string; bytes: number[] }> }>;
    let writeResult: (files: ReadonlyArray<{ filename: string }>) => Array<{ filename: string; path: string } | { filename: string; error: Error }>;
    const spies: Array<{ mockRestore: () => void }> = [];
    let errorToasts: unknown[][];
    let infoToasts: unknown[];
    let pathReferences: Map<string, string>;
    let reservedNames: Set<string>;
    let sharedCalls: Array<{ name: string; target?: ChatDraftIdentity | null; options?: AddAttachedFileOptions }>;
    let gate: Promise<void> | null;
    let modelInput: string[] | undefined;
    let identity: ChatDraftIdentity | null;
    let newDraftId: number | null;
    const heldForSend = () => sharedCalls.filter((call) => call.options?.saveOnSend === 'reference').map((call) => call.name);

    let selection: { start: number; end: number } | null;
    let pendingImageCitations: PendingImageCitations;

    const editor = {
        getValue: () => draft,
        getSelection: () => selection ?? { start: draft.length, end: draft.length },
        setSelection: (start: number, end = start) => { selection = { start, end }; },
        replaceRange: (from: number, to: number, text: string) => {
            const next = draft.slice(0, from) + text + draft.slice(to);
            pendingImageCitations.applyChange({
                changes: ChangeSet.of({ from, to, insert: text }, draft.length),
                value: next,
                fromValueProp: false,
            });
            draft = next;
        },
        focus: () => undefined,
    };

    const Draft = ({ text }: { text: ReturnType<typeof createComposerText> }) => {
        useComposerDraft({
            text, identity, initialDraft: { identity, text: '' },
            confirmedMentionsRef: React.useRef(new Set<string>()),
            setMessage: React.useCallback((value: string) => { draft = value; }, []),
        });
        return null;
    };

    const Harness = ({ withDraft = false, folded = false }: { withDraft?: boolean; folded?: boolean }) => {
        const offerIdRef = React.useRef(0);
        const composerRef = React.useRef(editor);
        const [composerText] = React.useState(() => ({ ...createComposerText(''), get: () => draft }));
        // SAFETY: the hook reads only the members these fakes provide; the rest of each dependency is never touched.
        const dependencies: Parameters<typeof useComposerFileIntake>[0] = {
            editorState: { composerRef: folded ? { current: null } : composerRef } as never,
            draftText: { composerText, setMessage: (value) => { draft = value; } },
            i18n: { t: ((key: string, vars?: Record<string, string>) => `${key}${vars ? JSON.stringify(vars) : ''}`) as never },
            attachmentWork: {
                pendingPastedAttachmentFilenamesRef: { current: reservedNames },
                pendingAttachWorkRef: { current: pendingWork },
            },
            editorActions: {
                pendingImageCitations,
                insertTextAtSelection: (text: string) => {
                    if (folded) {
                        draft += text;
                        return;
                    }
                    const { start, end } = editor.getSelection();
                    editor.replaceRange(start, end, text);
                    selection = selection && { start: start + text.length, end: start + text.length };
                },
            },
            selection: { currentModelMetadata: modelInput ? { id: 'test', providerId: 'google', modalities: { input: modelInput } } : undefined } as never,
            sessionScope: {
                chatDraftIdentity: identity,
                newSessionDraftOpen: newDraftId !== null,
                newSessionDraft: { draftId: newDraftId },
                attachedFiles: [],
                addAttachedFile: async (file: File, target?: ChatDraftIdentity | null, onAttached?: (files: ReadonlyArray<{ filename: string; agentPath?: string }>) => void, options?: AddAttachedFileOptions) => {
                    if (withDraft) return useInputStore.getState().addAttachedFile(file, target, onAttached, options);
                    if (file.type.startsWith('video/')) {
                        if (gate) await gate;
                        return useInputStore.getState().addAttachedFile(file, target, (files) => {
                            attached.push(file.name);
                            onAttached?.(files);
                        }, options);
                    }
                    if (options) sharedCalls.push({ name: file.name, target, options });
                    if (options && gate) await gate;
                    if (options?.shared) {
                        const landed: AttachedFile = { id: file.name, file, dataUrl: '', mimeType: file.type, filename: file.name, size: file.size, source: 'local' };
                        useInputStore.getState().restoreAttachedFiles([landed], target ?? null);
                    }
                    attached.push(file.name);
                    onAttached?.([{ filename: file.name, agentPath: pathReferences.get(file.name) }]);
                    return true;
                },
            } as never,
            largePasteState: {
                largeTextPasteOfferIdRef: offerIdRef,
                // Like the composer's setter: an offer replaced or cleared without an answer is dismissed.
                setLargeTextPasteOffer: ((next: Offer | null) => {
                    const previous = offer;
                    offer = next;
                    if (previous && previous !== next) previous.onDismiss?.();
                }) as never,
            },
            mobileShell: { mobileShell: { expanded: true, expand: () => undefined } as never },
        };
        intake = useComposerFileIntake(dependencies);
        const video = useComposerVideoOffer(dependencies.editorState.composerRef, videoDraftKey(identity, newDraftId));
        return (
            <I18nProvider>
                {withDraft && <Draft text={composerText} />}
                {video && <AttachmentDownscaleRow offer={video} isMobile radius="12px" />}
            </I18nProvider>
        );
    };

    const docx = (name: string) => new File([DOCX], name, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    const text = (name: string) => new File(['notes'], name, { type: 'text/plain' });
    const settle = async () => { await act(async () => { await Promise.allSettled([...pendingWork]); }); };

    beforeEach(async () => {
        windowInstance = new Window({ url: 'http://localhost' });
        Object.assign(globalThis, {
            window: windowInstance, document: windowInstance.document, navigator: windowInstance.navigator,
            Event: windowInstance.Event, CustomEvent: windowInstance.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
        });
        draft = '';
        selection = null;
        intake = null;
        offer = null;
        pendingWork = new Set();
        pendingImageCitations = new PendingImageCitations();
        attached = [];
        errorToasts = [];
        infoToasts = [];
        pathReferences = new Map();
        reservedNames = new Set();
        sharedCalls = [];
        gate = null;
        modelInput = undefined;
        identity = null;
        newDraftId = null;
        writes = [];
        writeResult = (files) => files.map(({ filename }) => ({ filename, path: `/oc-tmp/openchamber/abc/${filename}` }));
        useInputStore.setState({ attachmentDraftKey: 'draft-a', attachedFiles: [], attachmentDrafts: new Map() });
        spies.push(
            spyOn(toast, 'loading').mockImplementation(() => 'saving'),
            spyOn(toast, 'dismiss').mockImplementation(() => 'saving'),
            spyOn(toast, 'info').mockImplementation((message) => { infoToasts.push(message); return 'info'; }),
            spyOn(toast, 'error').mockImplementation((message) => { errorToasts.push([message]); return 'error'; }),
            spyOn(opencodeClient, 'writeOpenCodeTempFiles').mockImplementation(async (directory, files, options) => {
                const read = [];
                for (const { filename, bytes } of files) {
                    const payload = await readTempFileSource(bytes);
                    read.push({ filename, bytes: Array.from(payload instanceof Blob ? new Uint8Array(await payload.arrayBuffer()) : payload) });
                }
                writes.push({ directory, current: options?.isCurrentRuntime?.(), files: read });
                return writeResult(files);
            }),
        );
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        await act(async () => root.render(<Harness />));
    });

    afterEach(async () => {
        for (const spy of spies.splice(0)) spy.mockRestore();
        useUIStore.getState().setDocumentAttachBehavior('ask');
        await act(async () => root.unmount());
        useUIStore.getState().setAttachmentSaveMode('none');
        windowInstance.close();
    });

    // Bun has File but no FileReader.
    class DataUrlReader {
        result = '';
        onload?: () => void;
        onerror?: () => void;
        async readAsDataURL(file: File) {
            if (file.name === 'photo.png' && gate) await gate;
            if (file.name === 'bad.png') return this.onerror?.();
            this.result = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`;
            this.onload?.();
        }
    }

    describe('pending image citations', () => {
        const originalRaf = globalThis.requestAnimationFrame;
        const originalReader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
        beforeEach(() => {
            globalThis.requestAnimationFrame = () => 0;
            Object.defineProperty(globalThis, 'FileReader', { value: DataUrlReader, configurable: true });
        });
        afterEach(() => {
            globalThis.requestAnimationFrame = originalRaf;
            if (originalReader) Object.defineProperty(globalThis, 'FileReader', originalReader);
            else Reflect.deleteProperty(globalThis, 'FileReader');
        });
        const photo = (name = 'photo.png') => new File(['photo'], name, { type: 'image/png' });
        const show = async (target: ChatDraftIdentity, folded = false) => {
            identity = target;
            await act(async () => root.render(<Harness withDraft folded={folded} />));
        };

        for (const early of [true, false]) {
            test(`returning ${early ? 'before' : 'after'} the read finishes leaves no citation for a cancelled photo`, async () => {
                const source = { runtimeKey: 'runtime', directory: '/repo', sessionId: `photo-${early}` };
                const other = { ...source, sessionId: `other-${early}` };
                await show(source, true);
                draft = 'Check this';
                let release = () => {};
                gate = new Promise((resolve) => { release = resolve; });
                const work = intake?.attachFilesWithCitation([photo(), photo()]);
                expect(draft).toBe('Check this [photo.png] [photo-2.png]');
                await show(other, true);
                draft = 'Other [photo.png]';
                if (early) await show(source, true);
                release();
                await work;
                if (!early) {
                    expect(draft).toBe('Other [photo.png]');
                    await show(source, true);
                }
                expect(draft).toBe('Check this');
                expect(readChatDraft(source).text).toBe('Check this');
                expect(useInputStore.getState().getAttachedFiles(source)).toEqual([]);
                expect(useInputStore.getState().getAttachedFiles(other)).toEqual([]);
                expect([...reservedNames]).toEqual([]);
            });
        }

        test('a failed read removes only its own citation between edits and successful photos', async () => {
            await show({ runtimeKey: 'runtime', directory: '/repo', sessionId: 'mixed' });
            draft = 'Typed [bad.png]';
            const work = intake?.attachFilesWithCitation([photo(), photo('bad.png'), photo()], 'pasted');
            editor.replaceRange(0, 0, 'Before ');
            editor.replaceRange(draft.length, draft.length, ' after [bad.png]');
            await work;
            expect(draft).toBe('Before Typed [bad.png] pasted [photo.png] [photo-2.png] after [bad.png]');
            expect(useInputStore.getState().attachedFiles.map((file) => file.filename)).toEqual(['photo.png', 'photo-2.png']);
        });

        test('a thrown size error restores the words on both sides of the insertion', async () => {
            await show({ runtimeKey: 'runtime', directory: '/repo', sessionId: 'oversize' });
            spies.push(spyOn(console, 'error').mockImplementation(() => {}));
            const file = photo();
            Object.defineProperty(file, 'size', { value: 120 * 1024 * 1024 });
            draft = 'unchanged';
            editor.setSelection(2);
            await intake?.attachFilesWithCitation([file]);
            expect(draft).toBe('unchanged');
            expect(errorToasts[0][0]).toContain('photo.png');
            expect([...reservedNames]).toEqual([]);
        });

        test('deleting the pending citation and typing the same text keeps the new text', async () => {
            await show({ runtimeKey: 'runtime', directory: '/repo', sessionId: 'edited' });
            const work = intake?.attachFilesWithCitation([photo('bad.png')]);
            editor.replaceRange(0, draft.length, '');
            editor.replaceRange(0, 0, '[bad.png]');
            await work;
            expect(draft).toBe('[bad.png]');
            expect(errorToasts).toEqual([['chat.chatInput.toast.attachFileFailed']]);
        });
    });

    describe('video compression choices', () => {
        const workers: EncoderWorker[] = [];
        class EncoderWorker {
            terminated = false;
            onmessage?: (event: { data: DownscaleReply }) => void;
            constructor() { workers.push(this); }
            postMessage() {}
            terminate() { this.terminated = true; }
            reply(data: DownscaleReply) { this.onmessage?.({ data }); }
        }
        const capabilities = { Worker: EncoderWorker, VideoEncoder: class {}, VideoDecoder: class {} };
        const globals = { ...capabilities, FileReader: DataUrlReader };
        const previous = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
        const nativePaths = new WeakMap<File, string>();
        const video = (size: number, name = `clip-${size}.mp4`) => {
            const file = new File([new Uint8Array(8)], name, { type: 'video/mp4' });
            Object.defineProperty(file, 'size', { value: size * 1024 * 1024 });
            if (size !== 151) nativePaths.set(file, `/Users/me/${name}`);
            return file;
        };
        const pick = async (...files: File[]) => {
            await act(async () => root.render(<Harness />));
            await act(async () => { await intake?.attachFilesWithCitation(files); });
        };
        const click = async (name: string) => {
            const button = Array.from(document.querySelectorAll('button')).find((entry) => entry.textContent?.startsWith(name));
            expect(button).toBeDefined();
            await act(async () => button?.click());
        };
        const bar = () => document.querySelector<HTMLElement>('[role="progressbar"]');
        const output = new File([new Uint8Array([0, 1, 2, 3])], 'small.webm', { type: 'video/webm' });

        beforeEach(() => {
            workers.length = 0;
            for (const [key, value] of Object.entries(globals)) {
                Object.defineProperty(globalThis, key, { value, configurable: true });
            }
            draft = 'Keep this';
        });
        afterEach(() => {
            for (const [key, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, key, descriptor);
                else Reflect.deleteProperty(globalThis, key);
            }
        });

        for (const missing of Object.keys(capabilities)) {
            test(`without ${missing} the upload limit applies and smaller videos attach unchanged without a choice`, async () => {
                Object.defineProperty(globalThis, missing, { value: undefined, configurable: true });
                spies.push(spyOn(console, 'error').mockImplementation(() => {}));
                modelInput = ['video'];
                const originals = [video(12), video(35), video(100)];
                await pick(video(167), ...originals);
                expect(document.querySelectorAll('button').length).toBe(0);
                expect(workers).toHaveLength(0);
                expect(errorToasts).toEqual([['clip-167.mp4 is too large to attach (over 100.0 MB).']]);
                const files = useInputStore.getState().attachedFiles;
                expect(files).toHaveLength(originals.length);
                originals.forEach((file, index) => expect(files[index].file).toBe(file));
                expect(draft).toBe('Keep this [clip-12.mp4] [clip-35.mp4] [clip-100.mp4]');
                expect(pendingWork.size).toBe(0);
            });
        }

        test('an oversized clip waits for Compress and Cancel stops live progress without attaching or losing text', async () => {
            await pick(video(142));
            expect(document.body.textContent).toContain('142 MB · 100 MB upload limit');
            expect(document.body.textContent).not.toContain('Attach original');
            expect(workers).toHaveLength(0);
            expect(attached).toEqual([]);
            const row = document.querySelector('button')?.closest('div.relative.typography-meta');
            await click('Compress to ~85 MB (1080p)');
            expect(workers).toHaveLength(1);
            expect(bar()?.parentElement).toBe(row);
            expect(bar()?.style.transform).toBe('scaleX(0)');
            await act(async () => workers[0].reply({ progress: { phase: 'encoding', fraction: 0.43, bytes: 1024 } }));
            expect(bar()?.style.transform).toBe('scaleX(0.43)');
            expect(document.body.textContent).toContain('43%');
            await click('Cancel');
            expect(workers[0].terminated).toBe(true);
            await act(async () => workers[0].reply({ file: output }));
            expect(bar()).toBeNull();
            expect(attached).toEqual([]);
            expect(pendingWork.size).toBe(0);
            expect(draft).toBe('Keep this');
            expect(errorToasts).toEqual([]);
        });

        test('only direct video models offer the smaller target, and attaching the original never starts an encoder', async () => {
            modelInput = ['text'];
            await pick(video(35));
            expect(attached).toEqual(['clip-35.mp4']);
            expect(document.querySelector('button')).toBeNull();
            modelInput = ['video'];
            await pick(video(34), video(23));
            expect(document.body.textContent).toContain('34 MB · 20 MB direct model limit');
            await click('Attach original');
            expect(attached).toEqual(['clip-35.mp4', 'clip-34.mp4']);
            expect(workers).toHaveLength(0);
            expect(document.body.textContent).toContain('clip-23.mp4');
            await click('Compress to ~17 MB (720p)');
            await act(async () => workers[0].reply({ file: output }));
            expect(attached).toEqual(['clip-35.mp4', 'clip-34.mp4', 'small.webm']);
            expect(draft).toBe('Keep this [clip-35.mp4] [clip-34.mp4] [small.webm]');
            expect(workers[0].terminated).toBe(true);
            expect(document.querySelector('button')).toBeNull();
        });

        test('attaching the original shows no compression progress and ignores another choice', async () => {
            modelInput = ['video'];
            let release = () => {};
            gate = new Promise((resolve) => { release = resolve; });
            await pick(video(34));
            await click('Attach original');
            expect(bar()).toBeNull();
            expect(document.body.textContent).not.toContain('Compressing');
            await click('Attach original');
            await click('Compress');
            expect(workers).toHaveLength(0);
            await act(async () => { release(); });
            expect(attached).toEqual(['clip-34.mp4']);
            expect(document.querySelector('button')).toBeNull();
        });

        test('a provider route that cannot carry video attaches the clip without a choice', async () => {
            const { providers } = useConfigStore.getState();
            // SAFETY: the route check reads only the provider's id, package and models.
            const route = (pkg: string) => useConfigStore.setState({
                providers: [{ id: 'google', name: 'Google', package: pkg, models: [] }] as never,
            });
            modelInput = ['video'];
            try {
                route('@opencode/ai/providers/google-vertex/chat');
                await pick(video(34));
                expect(document.querySelector('button')).toBeNull();
                expect(attached).toEqual(['clip-34.mp4']);
                route('@opencode/ai/providers/google-vertex/gemini');
                await pick(video(35));
                expect(document.body.textContent).toContain('35 MB · 20 MB direct model limit');
                await click('Cancel');
            } finally {
                useConfigStore.setState({ providers });
            }
        });

        const showLocalDesktop = () => {
            const { origin } = windowInstance.location;
            Object.assign(windowInstance, {
                __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
                __OPENCHAMBER_LOCAL_ORIGIN__: origin,
                __OPENCHAMBER_API_BASE_URL__: origin,
                __OPENCHAMBER_DESKTOP__: { invoke: async () => null, pathForFile: (file: File) => nativePaths.get(file) ?? '' },
            });
        };

        test('on the local desktop a video renamed for its citation still attaches by its original path', async () => {
            showLocalDesktop();
            // The rename copies the clip, and a copy of a fake 150 MB file is 8 bytes, so keep the size.
            const NativeFile = globalThis.File;
            class SizedFile extends NativeFile {
                constructor(parts: BlobPart[], name: string, options?: FilePropertyBag) {
                    super(parts, name, options);
                    const [source] = parts;
                    if (source instanceof NativeFile) Object.defineProperty(this, 'size', { value: source.size });
                }
            }
            globalThis.File = SizedFile;
            try {
                await pick(video(150, 'Talk [1080p].mp4'), video(140, 'same.mp4'), video(130, 'same.mp4'));
            } finally {
                globalThis.File = NativeFile;
            }
            expect(errorToasts).toEqual([]);
            expect(useInputStore.getState().attachedFiles.map(({ filename, agentPath }) => [filename, agentPath])).toEqual([
                ['Talk (1080p).mp4', '/Users/me/Talk [1080p].mp4'],
                ['same.mp4', '/Users/me/same.mp4'],
                ['same-2.mp4', '/Users/me/same.mp4'],
            ]);
            expect(draft).toBe('Keep this [Talk (1080p).mp4] [same.mp4] [same-2.mp4]');
        });

        test('on the local desktop a native path skips the upload limit but still offers to fit the direct model limit', async () => {
            showLocalDesktop();
            modelInput = ['video'];
            const paths = () => useInputStore.getState().attachedFiles.map(({ agentPath }) => agentPath);
            await pick(video(150));
            expect(document.querySelector('button')).toBeNull();
            expect(paths()).toEqual(['/Users/me/clip-150.mp4']);
            await pick(video(34));
            expect(document.body.textContent).toContain('34 MB · 20 MB direct model limit');
            expect(paths()).toEqual(['/Users/me/clip-150.mp4']);
            const landed = new Promise<void>((resolve) => { spies.push({ mockRestore: useInputStore.subscribe(() => resolve()) }); });
            await click('Attach original');
            await act(() => landed);
            expect(paths()).toEqual(['/Users/me/clip-150.mp4', '/Users/me/clip-34.mp4']);
            expect(workers).toHaveLength(0);
            modelInput = ['text'];
            await pick(video(35));
            expect(document.querySelector('button')).toBeNull();
            expect(paths()).toEqual(['/Users/me/clip-150.mp4', '/Users/me/clip-34.mp4', '/Users/me/clip-35.mp4']);
            expect(errorToasts).toEqual([]);
            await pick(video(151));
            expect(document.body.textContent).toContain('151 MB · 100 MB upload limit');
            await click('Cancel');
        });

        test('the finished clip leaves text selected during compression intact', async () => {
            await pick(video(111));
            await click('Compress');
            editor.setSelection(0, 4);
            await act(async () => workers[0].reply({ file: output }));
            expect(draft).toBe('Keep this [small.webm]');
            expect(attached).toEqual(['small.webm']);
            expect(useInputStore.getState().attachedFiles[0]).toMatchObject({
                mimeType: 'video/webm', dataUrl: 'data:video/webm;base64,AAECAw==', saveOnSend: true,
            });
            expect(writes).toEqual([]);
        });

        test('the working dot blinks while a moving bar keeps the last percentage', async () => {
            jest.useFakeTimers();
            try {
                await pick(video(111));
                await click('Compress');
                await act(async () => workers[0].reply({ progress: { phase: 'retry', fraction: 0.12, bytes: 1000 } }));
                const dot = document.querySelector('span[aria-hidden="true"]');
                const dim = dot?.classList.contains('waiting-dim');
                await act(async () => { jest.advanceTimersByTime(1000); });
                expect(dot?.classList.contains('waiting-dim')).toBe(!dim);
                expect(bar()?.style.transform).toBe('scaleX(0.12)');
                expect(bar()?.classList.contains('waiting-dim')).toBe(false);
                await click('Cancel');
            } finally {
                jest.useRealTimers();
            }
        });

        test('a server change drops both the active job and unchosen clips', async () => {
            await pick(video(111), video(121));
            await click('Compress');
            await act(async () => {
                windowInstance.dispatchEvent(new windowInstance.CustomEvent('openchamber:runtime-endpoint-will-change', {
                    detail: { previousRuntimeKey: 'local', runtimeKey: 'remote' },
                }));
            });
            expect(workers).toHaveLength(1);
            expect(workers[0].terminated).toBe(true);
            expect(document.querySelector('button')).toBeNull();
            expect(draft).toBe('Keep this');
            expect(attached).toEqual([]);
        });

        test('moving a new-session draft to another folder keeps the job and the unchosen clip, and another draft drops them', async () => {
            const show = async (directory: string, id: number) => {
                const from = identity;
                identity = { runtimeKey: 'runtime', sessionId: null, directory };
                newDraftId = id;
                await act(async () => {
                    root.render(<Harness />);
                    useInputStore.getState().selectAttachmentDraft(identity);
                    useInputStore.getState().moveAttachedFiles(from, identity);
                });
            };
            const names = () => useInputStore.getState().attachedFiles.map(({ filename }) => filename);
            await show('/repo', 1);
            await pick(video(111), video(121));
            await click('Compress');
            await show('/worktree', 1);
            expect(workers[0].terminated).toBe(false);
            await act(async () => workers[0].reply({ file: output }));
            expect(names()).toEqual(['small.webm']);
            expect(draft).toBe('Keep this [small.webm]');

            await click('Compress');
            const read = spyOn(DataUrlReader.prototype, 'readAsDataURL').mockImplementation(async function (this: DataUrlReader) {
                await show('/third', 1);
                this.result = 'data:video/webm;base64,AAECAw==';
                this.onload?.();
            });
            await act(async () => workers[1].reply({ file: output }));
            await act(async () => { await Promise.resolve(); });
            read.mockRestore();
            expect(names()).toEqual(['small.webm', 'small-2.webm']);
            expect(draft).toBe('Keep this [small.webm] [small-2.webm]');

            await pick(video(131));
            await click('Compress');
            await show('/third', 2);
            expect(workers[2].terminated).toBe(true);
            expect(document.querySelector('button')).toBeNull();
        });

        test('text that the browser labels as video attaches without a choice', async () => {
            modelInput = ['video'];
            const source = (size: number) => {
                const file = new File(['export const value = 1;'], `module-${size}.ts`, { type: 'video/mp2t' });
                Object.defineProperty(file, 'size', { value: size * 1024 * 1024 });
                return file;
            };
            spies.push(spyOn(console, 'error').mockImplementation(() => {}));
            await pick(source(30), source(120));
            expect(document.querySelector('button')).toBeNull();
            expect(attached).toEqual(['module-30.ts']);
            expect(errorToasts).toEqual([['module-120.ts is too large to attach (over 100.0 MB).']]);
        });

        test('VS Code, whose webview cannot start the worker, keeps the normal limit instead of an offer', async () => {
            Object.assign(windowInstance, { __VSCODE_CONFIG__: {} });
            spies.push(spyOn(console, 'error').mockImplementation(() => {}));
            await pick(video(120));
            expect(document.querySelector('button')).toBeNull();
            expect(errorToasts).toEqual([['clip-120.mp4 is too large to attach (over 100.0 MB).']]);
        });

        test('missing worker support and oversized results release the draft without attaching anything', async () => {
            await pick(video(110), video(111));
            await click('Compress');
            await act(async () => workers[0].reply({ file: video(101) }));
            expect(workers[0].terminated).toBe(true);
            Object.defineProperty(globalThis, 'Worker', { value: undefined, configurable: true });
            await click('Compress');
            expect(errorToasts).toEqual([['chat.downscale.tooLarge'], ['chat.downscale.unsupported']]);
            expect(document.querySelector('button')).toBeNull();
            expect(draft).toBe('Keep this');
            expect(attached).toEqual([]);
        });

        test('unsupported inputs leave other picks intact and switching drafts cancels the remaining job', async () => {
            await pick(video(101), text('notes.txt'), video(102));
            await click('Compress');
            await act(async () => workers[0].reply({ error: 'decode' }));
            expect(workers[0].terminated).toBe(true);
            expect(errorToasts).toEqual([['chat.downscale.decode']]);
            await click('Compress');
            identity = { runtimeKey: 'runtime', sessionId: 'other', directory: '/repo' };
            await act(async () => root.render(<Harness />));
            expect(workers[1].terminated).toBe(true);
            expect(document.querySelector('button')).toBeNull();
            expect(attached).toEqual(['notes.txt']);
            expect(draft).toBe('Keep this [notes.txt]');
        });
    });

    test('Save holds the documents in the draft until Send, writing nothing; other files attach as before', async () => {
        useUIStore.getState().setDocumentAttachBehavior('save');
        pathReferences.set('report.docx', '/Users/me/report.docx');
        await act(async () => { await intake?.attachFilesWithCitation([docx('report.docx'), docx('report.docx'), text('notes.txt')]); });
        expect(attached).toEqual(['report.docx', 'report-2.docx', 'notes.txt']);
        expect(heldForSend()).toEqual(['report.docx', 'report-2.docx']);
        expect(writes).toEqual([]);
        expect(draft).toBe('[report.docx] [report-2.docx] [notes.txt]');
        // A document held as is never claims it could not be converted.
        expect(infoToasts).toEqual([]);
    });

    test('attaching to a draft whose text is all selected keeps its text and chips', async () => {
        const restore = () => { draft = '[one.txt] first note'; selection = { start: 0, end: draft.length }; };
        restore();
        await act(async () => { await intake?.attachFilesWithCitation([text('two.txt')]); });
        expect(draft).toBe('[one.txt] first note [two.txt]');

        restore();
        await act(async () => { await intake?.attachFilesWithCitation([new File(['x'], 'image.png', { type: 'image/png' })], 'pasted words'); });
        expect(draft).toBe('[one.txt] first note pasted words [image-1.png]');

        restore();
        await act(async () => { await intake?.attachFilesWithCitation([docx('a.docx')]); });
        await act(async () => offer?.resolve('attach', true, 'q'));
        await settle();
        expect(draft).toBe('[one.txt] first noteq [a.docx]');
    });

    test('Ask attaches the other files at once and holds the documents until answered', async () => {
        await act(async () => { await intake?.attachFilesWithCitation([docx('a.docx'), text('notes.txt')]); });
        expect(attached).toEqual(['notes.txt']);
        expect(writes).toEqual([]);
        expect(offer?.kind).toBe('documents');

        // A send started now waits for the document to land in the draft.
        offer?.resolve('attach', true);
        expect(pendingWork.size).toBe(1);
        await settle();
        expect(offer).toBeNull();
        expect(heldForSend()).toEqual(['a.docx']);
        expect(writes).toEqual([]);
        expect(draft).toBe('[notes.txt] [a.docx]');
    });

    test('Ask answered by typing converts the documents and keeps the typed key', async () => {
        await act(async () => { await intake?.attachFilesWithCitation([docx('a.docx')]); });
        await act(async () => offer?.resolve('inline', true, 'q'));
        await settle();
        expect(writes).toEqual([]);
        expect(attached).toEqual(['a.docx']);
        expect(draft).toBe('q [a.docx]');
    });

    test('a converted document never takes the name of a saved one, so removing its chip cannot leave it cited', async () => {
        useUIStore.getState().setDocumentAttachBehavior('convert');
        draft = '[report.docx](/oc-tmp/openchamber/abc/report.docx) ';
        await act(async () => { await intake?.attachFilesWithCitation([docx('report.docx')]); });
        expect(attached).toEqual(['report-2.docx']);
        expect(attachmentsCitedIn('[report.docx](/oc-tmp/openchamber/abc/report.docx) ', [{ filename: 'report-2.docx' }])).toEqual([]);
    });

    test('Convert keeps the documents on the attachment path', async () => {
        useUIStore.getState().setDocumentAttachBehavior('convert');
        await act(async () => { await intake?.attachFilesWithCitation([docx('a.docx')]); });
        expect(offer).toBeNull();
        expect(writes).toEqual([]);
        expect(attached).toEqual(['a.docx']);
        expect(infoToasts).toEqual([]);
    });

    test('Convert says so when a document reaches the agent as its path instead of text', async () => {
        useUIStore.getState().setDocumentAttachBehavior('convert');
        pathReferences.set('huge.docx', '/Users/me/huge.docx');
        pathReferences.set('notes.txt', '/Users/me/notes.txt');
        await act(async () => { await intake?.attachFilesWithCitation([docx('huge.docx'), text('notes.txt')]); });
        expect(attached).toEqual(['huge.docx', 'notes.txt']);
        expect(infoToasts).toEqual(['chat.fileAttachment.toast.documentAttachedAsPath{"name":"huge.docx"}']);
    });

    describe('with "Only pasted images" selected', () => {
        const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'image.png', { type: 'image/png' });
        const paste = async () => {
            await act(async () => { useUIStore.getState().setAttachmentSaveMode('pasted-images'); });
            await act(async () => { await intake?.attachFilesWithCitation([png()], 'look'); });
        };

        test('a pasted image skips the name of an image in an unfinished file comment', async () => {
            const place = { runtimeKey: getRuntimeKey(), path: '/repo/a.ts', kind: 'whole-file' as const };
            const fresh = { selection: { start: 0, end: 0 }, text: 'see [image-1.png]', images: new Map([['image-1.png', png()]]) };
            fileCommentStore.setState({ fields: { [fileCommentKey(place)]: { place, fresh, edits: {} } } });
            try {
                await paste();
                expect(attached).toEqual(['image-2.png']);
            } finally {
                fileCommentStore.setState({ fields: {} });
            }
        });

        test('a model that reads images gets the image held with a copy to save at Send; nothing is written now', async () => {
            modelInput = ['text', 'image'];
            await paste();
            expect(sharedCalls).toEqual([{ name: 'image-1.png', target: undefined, options: { saveOnSend: 'copy' } }]);
            expect(writes).toEqual([]);
            expect(draft).toBe('look [image-1.png]');
        });

        test('a model that cannot read images gets the image held to send as its saved path', async () => {
            modelInput = ['text'];
            await paste();
            expect(sharedCalls).toEqual([{ name: 'image-1.png', target: undefined, options: { saveOnSend: 'reference' } }]);
            expect(writes).toEqual([]);
            expect(draft).toBe('look [image-1.png]');
        });

        test('with the setting off the image attaches as an image', async () => {
            await act(async () => { await intake?.attachFilesWithCitation([png()], 'look'); });
            expect(sharedCalls).toEqual([]);
            expect(attached).toEqual(['image-1.png']);
            expect(writes).toEqual([]);
        });
    });

    describe('a share from another app', () => {
        const target = { runtimeKey: 'runtime', directory: '/repo', sessionId: 'draft:share' };
        const targetKey = getChatDraftIdentityKey(target);
        let away: string[];
        let awayTargets: ChatDraftIdentity[];
        const share = (files: File[], leadingText = '') => intake!.attachSharedFiles(files, {
            leadingText, target, writeAway: (to, value) => { away.push(value); awayTargets.push(to); },
        });

        beforeEach(() => {
            away = [];
            awayTargets = [];
            useInputStore.setState({ attachmentDraftKey: targetKey, attachmentDrafts: new Map() });
        });

        test('attaches into its own draft without writing anything on a server', async () => {
            let refused: unknown;
            await act(async () => { refused = await share([text('notes.txt')], 'Look at this'); });
            expect(refused).toEqual([]);
            expect(sharedCalls).toEqual([{ name: 'notes.txt', target, options: { shared: true } }]);
            expect(writes).toEqual([]);
            expect(draft).toBe('Look at this [notes.txt]');
            expect(away).toEqual([]);
            expect([...reservedNames]).toEqual([]);
        });

        test('left mid-read, its text and citations go to its own draft, never the one on screen', async () => {
            gate = Promise.resolve().then(() => { useInputStore.setState({ attachmentDraftKey: 'other-draft' }); });
            draft = 'my other draft';
            await act(async () => { await share([text('notes.txt')], 'Look at this'); });
            expect(attached).toEqual(['notes.txt']);
            expect(draft).toBe('my other draft');
            expect(away).toEqual(['Look at this [notes.txt]']);
        });

        test('a paste while the share is reading cannot take one of its names', async () => {
            let release = () => {};
            gate = new Promise((resolve) => { release = resolve; });
            let sharing: Promise<unknown> = Promise.resolve();
            await act(async () => { sharing = share([text('notes.txt')]); });
            await act(async () => { await intake?.attachFilesWithCitation([text('notes.txt')]); });
            release();
            await act(async () => { await sharing; });
            expect(attached.sort()).toEqual(['notes-2.txt', 'notes.txt']);
        });

        test('Office documents get the same choice, and "as is" keeps the original until Send', async () => {
            let sharing: Promise<unknown> = Promise.resolve();
            await act(async () => { sharing = share([docx('plan.docx'), text('notes.txt')]); });
            expect(offer?.kind).toBe('documents');
            await act(async () => offer?.resolve('attach', true));
            await act(async () => { await sharing; });
            expect(heldForSend()).toEqual(['plan.docx']);
            expect(attached).toEqual(['notes.txt', 'plan.docx']);
            expect(writes).toEqual([]);
            expect(draft).toBe('[notes.txt] [plan.docx]');
        });

        test('converting an Office document stays local too', async () => {
            let sharing: Promise<unknown> = Promise.resolve();
            await act(async () => { sharing = share([docx('plan.docx')]); });
            await act(async () => offer?.resolve('inline', true));
            await act(async () => { await sharing; });
            expect(sharedCalls.map((call) => call.name)).toEqual(['plan.docx']);
            expect(heldForSend()).toEqual([]);
            expect(writes).toEqual([]);
        });

        test('leaving the draft before choosing keeps the originals there, uploaded at Send at the earliest', async () => {
            let sharing: Promise<unknown> = Promise.resolve();
            await act(async () => { sharing = share([docx('plan.docx')]); });
            expect(offer?.kind).toBe('documents');
            await act(async () => { useInputStore.setState({ attachmentDraftKey: 'other-draft' }); });
            await act(async () => { await sharing; });
            expect(heldForSend()).toEqual(['plan.docx']);
            expect(writes).toEqual([]);
            expect(away).toEqual(['[plan.docx]']);
        });

        test('a newer offer that replaces the Office choice settles it, so Send waits for nothing it cannot finish', async () => {
            let sharing: Promise<unknown> = Promise.resolve();
            await act(async () => { sharing = share([docx('plan.docx')]); });
            const choice = offer;
            await act(async () => { void intake?.attachFilesWithCitation([docx('other.docx')]); });
            expect(offer).not.toBe(choice);
            await act(async () => { await sharing; });
            await settle();
            expect(heldForSend()).toEqual(['plan.docx']);
            expect(writes).toEqual([]);
            expect(pendingWork.size).toBe(0);
        });

        test('a destination changed mid-read takes the late file and its citation along', async () => {
            const ui = useSessionUIStore.getState();
            const before = ui.newSessionDraft;
            const moved = { runtimeKey: 'runtime', directory: '/elsewhere', sessionId: 'draft:share' };
            useSessionUIStore.setState({ newSessionDraft: { ...before, open: true, target: 'project', workDraftId: 'share', directoryOverride: '/repo', bootstrapPendingDirectory: null } });
            gate = Promise.resolve().then(() => {
                useSessionUIStore.setState({ newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, directoryOverride: '/elsewhere' } });
                useInputStore.setState({ attachmentDraftKey: 'other-draft' });
            });
            try {
                await act(async () => { await share([text('notes.txt')], 'Look at this'); });
                expect(useInputStore.getState().getAttachedFiles(moved).map((file) => file.filename)).toEqual(['notes.txt']);
                expect(useInputStore.getState().getAttachedFiles(target)).toEqual([]);
                expect(away).toEqual(['Look at this [notes.txt]']);
                expect(awayTargets).toEqual([moved]);
            } finally {
                useSessionUIStore.setState({ newSessionDraft: before });
            }
        });

        test('the "Save" setting keeps the original until Send without asking', async () => {
            useUIStore.getState().setDocumentAttachBehavior('save');
            await act(async () => { await share([docx('plan.docx')]); });
            expect(offer).toBeNull();
            expect(heldForSend()).toEqual(['plan.docx']);
            expect(writes).toEqual([]);
        });
    });
});
