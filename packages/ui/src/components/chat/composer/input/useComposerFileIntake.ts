import type { useI18n } from '@/lib/i18n';
import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerSelection } from './useComposerSelection';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerEditorActions } from './useComposerEditorActions';
import type { useComposerDraftText } from './useComposerDraftText';
import type { useComposerAttachmentWork } from './useComposerAttachmentWork';
import type { useComposerLargePasteState } from './useComposerLargePasteState';
import type { useComposerMobileShell } from './useComposerMobileShell';
import React from 'react';
import { ChangeSet } from '@codemirror/state';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useUIStore } from '@/stores/useUIStore';
import { pathForDroppedFile } from '@/lib/desktop';
import { captureRuntimeInstance, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { canDownscaleVideo, downscaleVideo } from '@/lib/video/downscale';
import { DownscaleError, downscaleTarget, type DownscaleTarget } from '@/lib/video/downscalePolicy';
import { isDirectVideoModel, MAX_DIRECT_VIDEO_BYTES } from '@/sync/model-attachment-paths';
import { MAX_SAVED_ATTACHMENT_BYTES, MAX_INLINE_ATTACHMENT_BYTES, useInputStore, type AddAttachedFileOptions } from '@/sync/input-store';
import { getChatDraftIdentityKey, isNewSessionDraftIdentity, workDraftIdOfComposerKey, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { resolveOpenWorkDraftIdentity } from './composerDraftIdentity';
import { toast } from '@/components/ui';
import { assignImageAttachmentFilenames, buildAttachmentCitationText, findImagePathCitationNames, imageSaveModeForModel, renameFileForAttachmentCitation } from '../../attachmentCitations';
import { assignFileAttachmentFilenames, attachmentsCitedIn } from '@/lib/attachmentIdentity';
import { buildImagePasteInsertion, withInlineInsertionBoundaries } from '../../composer/text';
import { getFileMentionInputSourceForInsertedText } from './composerMentionTokens';
import { inspectTextContent, isDocumentAttachmentFilename } from '@/sync/attachment-files';
import { isCapacitorApp } from '@/lib/platform';
import { heldCommentImageNames } from '@/lib/unfinishedComments';
import { beginLargeTextPasteOffer, resolveLargeTextPasteOffer } from '../../composer/largeTextPasteOffer';
import type { LargeTextPasteChoiceAction } from '../../composer/ui/LargeTextPasteChoice';
import type { RejectedSharedFile } from '@/lib/nativeSharedFiles';

export type SharedAttachOptions = {
    leadingText: string;
    target: ChatDraftIdentity;
    writeAway: (target: ChatDraftIdentity, text: string) => void;
};

type Dependencies = {
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'composerText' | 'setMessage'>;
    i18n: Pick<ReturnType<typeof useI18n>, 't'>;
    attachmentWork: Pick<ReturnType<typeof useComposerAttachmentWork>, 'pendingPastedAttachmentFilenamesRef' | 'pendingAttachWorkRef'>;
    editorActions: Pick<ReturnType<typeof useComposerEditorActions>, 'insertTextAtSelection' | 'pendingImageCitations'>;
    selection: Pick<ReturnType<typeof useComposerSelection>, 'currentModelMetadata' | 'btwModelMetadata'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'addAttachedFile' | 'chatDraftIdentity' | 'attachedFiles' | 'isBtwActive' | 'newSessionDraft' | 'newSessionDraftOpen'>;
    largePasteState: Pick<ReturnType<typeof useComposerLargePasteState>, 'largeTextPasteOfferIdRef' | 'setLargeTextPasteOffer'>;
    mobileShell: Pick<ReturnType<typeof useComposerMobileShell>, 'mobileShell'>;
};

export type VideoOffer = {
    file: File;
    target: DownscaleTarget;
    progress: StoreApi<number | null>;
    compress: () => void;
    attachOriginal?: () => void;
    cancel: () => void;
};

type ComposerRef = Dependencies['editorState']['composerRef'];

type VideoQueue = {
    draftKey: string;
    offers: VideoOffer[];
    changed: () => void;
};

const videoQueues = new WeakMap<ComposerRef, VideoQueue>();

export function videoDraftKey(identity: ChatDraftIdentity | null, newDraftId: number | null): string {
    if (!identity) return JSON.stringify([newDraftId]);
    if (!isNewSessionDraftIdentity(identity)) return JSON.stringify([identity.runtimeKey, identity.sessionId]);
    return newDraftId === null ? getChatDraftIdentityKey(identity) : JSON.stringify([identity.runtimeKey, newDraftId]);
}

export function pendingVideoOffer(composerRef: ComposerRef, draftKey: string) {
    const queue = videoQueues.get(composerRef);
    return queue?.draftKey === draftKey ? queue.offers[0] : undefined;
}

export function useComposerVideoOffer(composerRef: ComposerRef, draftKey: string) {
    const subscribe = React.useCallback((notify: () => void) => {
        const offers: VideoOffer[] = [];
        videoQueues.set(composerRef, { draftKey, offers, changed: notify });
        const clear = () => {
            for (const offer of [...offers]) offer.cancel();
        };
        const unsubscribe = subscribeRuntimeEndpointWillChange(({ previousRuntimeKey, runtimeKey }) => {
            if (previousRuntimeKey !== runtimeKey) clear();
        });
        return () => {
            unsubscribe();
            videoQueues.delete(composerRef);
            clear();
        };
    }, [composerRef, draftKey]);
    return React.useSyncExternalStore(subscribe, () => pendingVideoOffer(composerRef, draftKey));
}

const withNativePath = (original: File, renamed: File, options?: AddAttachedFileOptions): AddAttachedFileOptions | undefined => {
    const nativePath = renamed === original ? null : pathForDroppedFile(original);
    return nativePath ? { ...options, nativePath } : options;
};

type VideoPick = {
    draftKey: string;
    file: File;
    target: DownscaleTarget;
    t: Dependencies['i18n']['t'];
    attach: (file: File, signal: AbortSignal) => Promise<void>;
};

export function offerComposerVideo(composerRef: ComposerRef, { draftKey, file, target, t, attach }: VideoPick) {
    const queue = videoQueues.get(composerRef);
    if (queue?.draftKey !== draftKey) return;
    const controller = new AbortController();
    const { signal } = controller;
    const isCurrent = captureRuntimeInstance();
    const progress = createStore<number | null>(() => null);
    const cancel = () => {
        if (signal.aborted) return;
        controller.abort();
        queue.offers.splice(queue.offers.indexOf(offer), 1);
        queue.changed();
    };
    let chosen = false;
    const choose = async (compress: boolean) => {
        if (queue.offers[0] !== offer || chosen) return;
        chosen = true;
        if (compress) progress.setState(0);
        try {
            const result = compress ? await downscaleVideo({
                file, target, signal, onProgress: ({ fraction }) => progress.setState(fraction),
            }) : file;
            if (!signal.aborted && isCurrent()) await attach(result, signal);
        } catch (error) {
            if (!signal.aborted && isCurrent()) {
                const reason = error instanceof DownscaleError ? error.reason : 'failed';
                toast.error(t(`chat.downscale.${reason}`));
            }
        } finally {
            cancel();
        }
    };
    const offer: VideoOffer = {
        file, target, progress, cancel, compress: () => void choose(true),
        attachOriginal: file.size <= MAX_SAVED_ATTACHMENT_BYTES ? () => void choose(false) : undefined,
    };
    queue.offers.push(offer);
    queue.changed();
    return offer;
}

export function useComposerFileIntake({
    editorState, draftText, i18n, attachmentWork, editorActions, selection, sessionScope, largePasteState, mobileShell: mobileShellState,
}: Dependencies) {
    const { composerRef } = editorState;
    const { composerText, setMessage } = draftText;
    const { t } = i18n;
    const { pendingPastedAttachmentFilenamesRef, pendingAttachWorkRef } = attachmentWork;
    const { insertTextAtSelection, pendingImageCitations } = editorActions;
    const { currentModelMetadata } = selection;
    const { addAttachedFile, chatDraftIdentity, attachedFiles } = sessionScope;
    const { largeTextPasteOfferIdRef, setLargeTextPasteOffer } = largePasteState;
    const { mobileShell } = mobileShellState;
    const videoModel = sessionScope.isBtwActive ? selection.btwModelMetadata : currentModelMetadata;
    const videoKey = videoDraftKey(chatDraftIdentity, sessionScope.newSessionDraftOpen ? sessionScope.newSessionDraft.draftId : null);
    const shownIdentityRef = React.useRef(chatDraftIdentity);
    shownIdentityRef.current = chatDraftIdentity;

    const keepSelectedText = React.useCallback(() => {
        const editor = composerRef.current;
        if (!editor) return;
        const { start, end } = editor.getSelection();
        if (start !== end) editor.setSelection(end);
    }, [composerRef]);

    const insertCitationAtSelection = React.useCallback((
        citationText: string,
        leadingText: string,
        options?: { spaceAtEnd?: boolean; pendingImages?: string[] },
    ) => {
        if (!citationText && !leadingText) return;
        keepSelectedText();
        const editor = composerRef.current;
        const currentMessage = editor?.getValue() ?? composerText.get();
        const caret = editor?.getSelection().end ?? currentMessage.length;
        const after = currentMessage.slice(caret);
        const insertionText = withInlineInsertionBoundaries(
            buildImagePasteInsertion(leadingText, citationText),
            currentMessage.slice(0, caret),
            after,
            options,
        );
        const linkEnd = options?.spaceAtEnd && after ? insertionText.trimEnd().length : undefined;
        insertTextAtSelection(insertionText, getFileMentionInputSourceForInsertedText(insertionText), linkEnd);
        if (options?.pendingImages) {
            const inserted = editor ? insertionText.replace(/\r\n?/g, '\n') : insertionText;
            const offset = inserted.lastIndexOf(citationText);
            const leadingSpace = leadingText ? !/\s$/.test(leadingText) : offset > 0;
            pendingImageCitations.track(
                options.pendingImages,
                caret + offset,
                leadingSpace,
                inserted.endsWith(' '),
                editor?.getValue() ?? composerText.get(),
            );
        }
    }, [insertTextAtSelection, keepSelectedText, composerText, composerRef, pendingImageCitations]);

    const saveImageCopies = useUIStore((state) => state.attachmentSaveMode !== 'none');

    const imageSaveMode = imageSaveModeForModel(saveImageCopies, currentModelMetadata?.modalities?.input);

    const renameCitation = React.useCallback((from: string, to: string) => {
        const editor = composerRef.current;
        if (!editor) return;
        const range = pendingImageCitations.take(from, editor.getValue());
        if (range) editor.replaceRange(range.from, range.to, `[${to}]`);
    }, [composerRef, pendingImageCitations]);

    const attachFilesWithCitationNow = React.useCallback(async (
        files: File[],
        leadingText: string = '',
        documentsAsIs: boolean = false,
        videoSignal?: AbortSignal,
    ): Promise<void> => {
        const attachmentDraftKey = useInputStore.getState().attachmentDraftKey;
        const imageFiles = files.filter((file) => file.type.startsWith('image/'));
        const otherFiles = files.filter((file) => !file.type.startsWith('image/'));

        const insertCitation = (filenames: string[], text: string) => {
            const citation = filenames.length > 0 ? buildAttachmentCitationText(filenames) : '';
            const editor = composerRef.current;
            if (videoSignal && editor && citation) {
                const message = editor.getValue();
                const { start, end } = editor.getSelection();
                if (start !== message.length || end !== start) {
                    editor.replaceRange(message.length, message.length, withInlineInsertionBoundaries(citation, message, ''), start, end);
                    return;
                }
            }
            insertCitationAtSelection(citation, text);
        };

        const usedNames = () => [
            ...useInputStore.getState().getAttachedFiles(videoSignal ? chatDraftIdentity : null).map((file) => file.filename),
            ...pendingPastedAttachmentFilenamesRef.current,
            ...findImagePathCitationNames(composerRef.current?.getValue() ?? composerText.get()),
            ...heldCommentImageNames(),
        ];

        let attached = false;
        const imageOptions: AddAttachedFileOptions | undefined = imageSaveMode === 'attach'
            ? undefined
            : { saveOnSend: imageSaveMode === 'instead' ? 'reference' : 'copy' };
        const assignedImageNames = assignImageAttachmentFilenames(imageFiles, usedNames());
        for (const filename of assignedImageNames) pendingPastedAttachmentFilenamesRef.current.add(filename);
        insertCitationAtSelection(buildAttachmentCitationText(assignedImageNames), leadingText, { pendingImages: assignedImageNames });

        const settleImage = (name: string, accepted: boolean) => {
            pendingPastedAttachmentFilenamesRef.current.delete(name);
            const editor = composerRef.current;
            const text = editor?.getValue() ?? composerText.get();
            const range = pendingImageCitations.settle(name, text);
            if (accepted || !range) return;
            const { from, to } = range;
            const changes = ChangeSet.of({ from, to }, text.length);
            if (editor) {
                const { start, end } = editor.getSelection();
                editor.replaceRange(from, to, '', changes.mapPos(start), changes.mapPos(end));
            } else {
                const next = text.slice(0, from) + text.slice(to);
                pendingImageCitations.applyChange({ changes, value: next, fromValueProp: false });
                setMessage(next);
            }
        };

        let cancelled = false;
        const pending = new Set(assignedImageNames);
        const unsubscribe = imageFiles.length ? useInputStore.subscribe((state) => {
            if (state.attachmentDraftKey === attachmentDraftKey || cancelled) return;
            cancelled = true;
            for (const name of [...pending].reverse()) settleImage(name, false);
        }) : undefined;

        try {
            for (const [index, image] of imageFiles.entries()) {
                const filename = assignedImageNames[index];
                let accepted = false;
                try {
                    const file = renameFileForAttachmentCitation(image, filename);
                    accepted = await addAttachedFile(file, undefined, ([landed]) => {
                        if (landed && landed.filename.toLowerCase() !== filename.toLowerCase()) renameCitation(filename, landed.filename);
                    }, withNativePath(image, file, imageOptions));
                } catch (error) {
                    console.error('Clipboard image attach failed', error);
                    toast.error(error instanceof Error ? error.message : t('chat.chatInput.toast.clipboardAttachFailed'));
                }
                if (cancelled) return;
                attached ||= accepted;
                pending.delete(filename);
                settleImage(filename, accepted);
            }
        } finally {
            unsubscribe?.();
        }

        const attachedOtherNames: string[] = [];
        let reported = false;
        const otherNames = assignFileAttachmentFilenames(otherFiles, usedNames());
        for (let index = 0; index < otherFiles.length; index += 1) {
            const file = otherNames[index] === otherFiles[index].name
                ? otherFiles[index]
                : renameFileForAttachmentCitation(otherFiles[index], otherNames[index]);
            const asIs = documentsAsIs && isDocumentAttachmentFilename(file.name);
            try {
                let landedName = file.name;
                let landedAsPath = false;
                if (await addAttachedFile(file, videoSignal ? chatDraftIdentity : undefined, ([landed]) => {
                    if (!landed) return;
                    landedName = landed.filename;
                    landedAsPath = Boolean(landed.agentPath);
                }, withNativePath(otherFiles[index], file, videoSignal ? { shared: true, signal: videoSignal } : asIs ? { saveOnSend: 'reference' } : undefined))) {
                    attached = true;
                    if (videoSignal) useInputStore.getState().moveAttachedFiles(chatDraftIdentity, shownIdentityRef.current);
                    attachedOtherNames.push(landedName);
                    if (landedAsPath && !asIs && isDocumentAttachmentFilename(file.name)) toast.info(t('chat.fileAttachment.toast.documentAttachedAsPath', { name: file.name }));
                }
            } catch (error) {
                console.error('File attach failed', error);
                if (error instanceof Error) {
                    toast.error(error.message);
                    reported = true;
                }
            }
            if (videoSignal ? videoSignal.aborted : useInputStore.getState().attachmentDraftKey !== attachmentDraftKey) return;
        }
        insertCitation(attachedOtherNames, '');

        if (files.length > 0 && !attached && !reported) {
            toast.error(t('chat.chatInput.toast.attachFileFailed'));
        }
    }, [addAttachedFile, chatDraftIdentity, imageSaveMode, insertCitationAtSelection, renameCitation, t, composerText, composerRef, pendingPastedAttachmentFilenamesRef, pendingImageCitations, setMessage]);

    const attachNowRef = React.useRef(attachFilesWithCitationNow);
    attachNowRef.current = attachFilesWithCitationNow;

    const seenVSCodeAttachmentsRef = React.useRef<{ draftKey: string; ids: Set<string> } | null>(null);

    React.useEffect(() => {
        const draftKey = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : '';
        const vscodeFiles = attachedFiles.filter((file) => file.source === 'vscode');
        const seen = seenVSCodeAttachmentsRef.current;
        seenVSCodeAttachmentsRef.current = { draftKey, ids: new Set(vscodeFiles.map((file) => file.id)) };
        if (!seen || seen.draftKey !== draftKey) return;
        const fresh = vscodeFiles.filter((file) => !seen.ids.has(file.id));
        if (fresh.length === 0) return;
        const text = composerRef.current?.getValue() ?? composerText.get();
        const uncited = fresh.filter((file) => attachmentsCitedIn(text, [file]).length === 0);
        if (uncited.length > 0) insertCitationAtSelection(buildAttachmentCitationText(uncited.map((file) => file.filename)), '');
    }, [attachedFiles, chatDraftIdentity, composerText, insertCitationAtSelection, composerRef]);

    const trackAttachWork = React.useCallback((work: Promise<void>): Promise<void> => {
        pendingAttachWorkRef.current.add(work);
        const settle = () => { pendingAttachWorkRef.current.delete(work); };
        work.then(settle, settle);
        return work;
    }, [pendingAttachWorkRef]);

    const offerDocumentChoice = React.useCallback((documents: File[]) => {
        const offerId = beginLargeTextPasteOffer(largeTextPasteOfferIdRef.current);
        largeTextPasteOfferIdRef.current = offerId;
        const resolve = (action: LargeTextPasteChoiceAction, explicitlyChosen: boolean, typedText?: string) => {
            const resolution = resolveLargeTextPasteOffer(largeTextPasteOfferIdRef.current, offerId, { explicitlyChosen });
            largeTextPasteOfferIdRef.current = resolution.nextOfferId;
            if (!resolution.accepted) return;
            setLargeTextPasteOffer(null);
            void trackAttachWork(attachFilesWithCitationNow(documents, '', action === 'attach'));
            keepSelectedText();
            if (typedText) insertTextAtSelection(typedText);
            if (resolution.restoreFocus) {
                if (composerRef.current) composerRef.current.focus({ preventScroll: isCapacitorApp() });
                else mobileShell.expand();
            }
        };
        setLargeTextPasteOffer({ id: offerId, kind: 'documents', resolve });
        if (useUIStore.getState().isMobile && !mobileShell.expanded) mobileShell.expand();
    }, [attachFilesWithCitationNow, insertTextAtSelection, keepSelectedText, largeTextPasteOfferIdRef, mobileShell, setLargeTextPasteOffer, trackAttachWork, composerRef]);

    const attachSharedFiles = React.useCallback((
        files: File[],
        { leadingText, target, writeAway }: SharedAttachOptions,
    ): Promise<RejectedSharedFile[]> => {
        const workDraftId = workDraftIdOfComposerKey(target.sessionId);
        let latestTarget = target;
        const currentTarget = (): ChatDraftIdentity => {
            const open = workDraftId ? resolveOpenWorkDraftIdentity(workDraftId, target.runtimeKey) : null;
            if (open) latestTarget = open;
            return latestTarget;
        };
        const followDraft = (used: ChatDraftIdentity) => {
            const now = currentTarget();
            if (getChatDraftIdentityKey(now) !== getChatDraftIdentityKey(used)) useInputStore.getState().moveAttachedFiles(used, now);
        };
        const isOnScreen = () => useInputStore.getState().attachmentDraftKey === getChatDraftIdentityKey(currentTarget());
        const rejected: RejectedSharedFile[] = [];
        const reserved = pendingPastedAttachmentFilenamesRef.current;
        const place = (names: string[], text: string) => {
            const citation = names.length > 0 ? buildAttachmentCitationText(names) : '';
            if (!citation && !text) return;
            if (isOnScreen()) insertCitationAtSelection(citation, text);
            else writeAway(currentTarget(), buildImagePasteInsertion(text, citation));
        };
        const attachLocally = async (file: File, landedNames: string[]) => {
            const used = currentTarget();
            try {
                const attached = await addAttachedFile(file, used, (landed) => {
                    landedNames.push(...landed.map((entry) => entry.filename));
                }, { shared: true });
                followDraft(used);
                if (!attached) rejected.push({ name: file.name, reason: 'unsupported-type' });
            } catch {
                rejected.push({ name: file.name, reason: file.size > MAX_INLINE_ATTACHMENT_BYTES ? 'too-large' : 'unreadable' });
            } finally {
                reserved.delete(file.name);
            }
        };
        const attachAsIs = async (file: File, landedNames: string[]) => {
            const used = currentTarget();
            try {
                await addAttachedFile(file, used, (landed) => {
                    landedNames.push(...landed.map((entry) => entry.filename));
                }, { shared: true, saveOnSend: 'reference' });
                followDraft(used);
            } catch {
                rejected.push({ name: file.name, reason: file.size > MAX_SAVED_ATTACHMENT_BYTES ? 'too-large' : 'unreadable' });
            } finally {
                reserved.delete(file.name);
            }
        };

        const usedNames = [
            ...useInputStore.getState().getAttachedFiles(currentTarget()).map((file) => file.filename),
            ...reserved,
            ...(isOnScreen() ? findImagePathCitationNames(composerRef.current?.getValue() ?? composerText.get()) : []),
            ...heldCommentImageNames(),
        ];
        const images = files.filter((file) => file.type.startsWith('image/'));
        const others = files.filter((file) => !file.type.startsWith('image/'));
        const imageNames = assignImageAttachmentFilenames(images, usedNames);
        const otherNames = assignFileAttachmentFilenames(others, [...usedNames, ...imageNames]);
        const named = [
            ...images.map((file, index) => renameFileForAttachmentCitation(file, imageNames[index])),
            ...others.map((file, index) => (otherNames[index] === file.name ? file : renameFileForAttachmentCitation(file, otherNames[index]))),
        ];
        for (const file of named) reserved.add(file.name);

        const behavior = useUIStore.getState().documentAttachBehavior;
        const documents = behavior === 'convert' ? [] : named.filter((file) => isDocumentAttachmentFilename(file.name));
        const now = named.filter((file) => !documents.includes(file));

        const work = (async (): Promise<RejectedSharedFile[]> => {
            const landed: string[] = [];
            for (const file of now) await attachLocally(file, landed);
            place(landed, leadingText);

            if (documents.length === 0) return rejected;
            const attachDocuments = async (asIs: boolean) => {
                const landedDocuments: string[] = [];
                for (const file of documents) {
                    if (asIs) await attachAsIs(file, landedDocuments);
                    else await attachLocally(file, landedDocuments);
                }
                place(landedDocuments, '');
            };
            if (behavior === 'save' || !isOnScreen()) {
                await attachDocuments(true);
                return rejected;
            }
            await new Promise<void>((settle) => {
                let settled = false;
                const offerId = beginLargeTextPasteOffer(largeTextPasteOfferIdRef.current);
                largeTextPasteOfferIdRef.current = offerId;
                const finish = (asIs: boolean) => {
                    if (settled) return;
                    settled = true;
                    unsubscribe();
                    void attachDocuments(asIs).then(settle, settle);
                };
                const unsubscribe = useInputStore.subscribe((state) => {
                    if (state.attachmentDraftKey !== getChatDraftIdentityKey(currentTarget())) finish(true);
                });
                setLargeTextPasteOffer({
                    id: offerId,
                    kind: 'documents',
                    onDismiss: () => finish(true),
                    resolve: (action, explicitlyChosen, typedText) => {
                        const resolution = resolveLargeTextPasteOffer(largeTextPasteOfferIdRef.current, offerId, { explicitlyChosen });
                        largeTextPasteOfferIdRef.current = resolution.nextOfferId;
                        if (!resolution.accepted) return;
                        finish(action === 'attach');
                        setLargeTextPasteOffer(null);
                        keepSelectedText();
                        if (typedText) insertTextAtSelection(typedText);
                        if (resolution.restoreFocus) {
                            if (composerRef.current) composerRef.current.focus({ preventScroll: isCapacitorApp() });
                            else mobileShell.expand();
                        }
                    },
                });
                if (useUIStore.getState().isMobile && !mobileShell.expanded) mobileShell.expand();
            });
            return rejected;
        })();
        void trackAttachWork(work.then(() => undefined, () => undefined));
        return work;
    }, [addAttachedFile, composerRef, composerText, insertCitationAtSelection, insertTextAtSelection, keepSelectedText, largeTextPasteOfferIdRef, mobileShell, pendingPastedAttachmentFilenamesRef, setLargeTextPasteOffer, trackAttachWork]);

    const offerVideos = React.useCallback(async (videos: ReadonlyMap<File, DownscaleTarget>): Promise<void> => {
        for (const [file, target] of videos) {
            const isText = await inspectTextContent(file).catch(() => undefined);
            if (videoQueues.get(composerRef)?.draftKey !== videoKey) return;
            if (isText) await attachNowRef.current([file]);
            else offerComposerVideo(composerRef, {
                draftKey: videoKey, file, target, t,
                attach: (result, signal) => attachNowRef.current([result], '', false, signal),
            });
        }
    }, [composerRef, t, videoKey]);

    const attachPickedFiles = React.useCallback((files: File[], leadingText: string): Promise<void> => {
        const documents = files.filter((file) => isDocumentAttachmentFilename(file.name));
        const behavior = useUIStore.getState().documentAttachBehavior;
        if (documents.length === 0 || behavior === 'convert') return trackAttachWork(attachFilesWithCitationNow(files, leadingText));

        if (behavior === 'save') return trackAttachWork(attachFilesWithCitationNow(files, leadingText, true));
        const work = trackAttachWork(attachFilesWithCitationNow(files.filter((file) => !documents.includes(file)), leadingText));
        offerDocumentChoice(documents);
        return work;
    }, [attachFilesWithCitationNow, offerDocumentChoice, trackAttachWork]);

    const attachFilesWithCitation = React.useCallback(async (picked: File[], leadingText: string = ''): Promise<void> => {
        const directLimit = isDirectVideoModel(videoModel) ? MAX_DIRECT_VIDEO_BYTES : undefined;
        const videos = new Map<File, DownscaleTarget>();
        const files = picked.filter((file) => {
            const target = downscaleTarget(file, MAX_SAVED_ATTACHMENT_BYTES, directLimit);
            if (!target || !canDownscaleVideo()) return true;
            if (file.size > MAX_SAVED_ATTACHMENT_BYTES && pathForDroppedFile(file)) return true;
            videos.set(file, target);
            return false;
        });
        const work = attachPickedFiles(files, leadingText);
        if (videos.size > 0) await trackAttachWork(work.then(() => offerVideos(videos)));
        else await work;
    }, [attachPickedFiles, offerVideos, trackAttachWork, videoModel]);

    return {
        attachFilesWithCitation, attachSharedFiles, insertCitationAtSelection, trackAttachWork,
    };
}
