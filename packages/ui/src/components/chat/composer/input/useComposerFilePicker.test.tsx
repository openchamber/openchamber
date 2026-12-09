import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { AttachmentPickerInput } from './ComposerAttachmentPickerInput';
import { useComposerFilePicker } from './useComposerFilePicker';

test('a late photo cannot attach to a replacement Chat draft using the same slot', async () => {
    const browser = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, { window: browser, document: browser.document, IS_REACT_ACT_ENVIRONMENT: true });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const originalDraft = useSessionUIStore.getState().newSessionDraft;
    const originalAttachmentKey = useInputStore.getState().attachmentDraftKey;
    const received: File[] = [];
    const attachFilesWithCitation = async (files: File[]) => { received.push(...files); };
    const tracked: Promise<void>[] = [];
    const trackAttachWork = (work: Promise<void>) => { tracked.push(work); return work; };
    const Harness = () => {
        const i18n = useI18n();
        const picker = useComposerFilePicker({ fileIntake: { attachFilesWithCitation, trackAttachWork }, runtime: { vscodeApi: undefined }, i18n });
        return (
            <>
                <button type="button" onClick={picker.handlePickCameraPhoto}>Take photo</button>
                <AttachmentPickerInput camera ref={picker.cameraInputRef} onChange={picker.handleCameraPhotoSelect} />
            </>
        );
    };

    try {
        useInputStore.setState({ attachmentDraftKey: 'chat-slot' });
        useSessionUIStore.setState({ newSessionDraft: { ...originalDraft, target: 'chat', open: true, draftId: 1 } });
        await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
        const action = host.querySelector('button');
        const input = browser.document.querySelector('input[type=file]');
        if (!action || !(input instanceof browser.HTMLInputElement)) throw new Error('Camera picker is missing');
        const delivered: unknown[] = [];
        const deliver = (name: string) => {
            const files = new browser.FileList();
            const photo = new browser.File(['photo'], name, { type: 'image/jpeg' });
            delivered.push(photo);
            files.push(photo);
            input.files = files;
            input.dispatchEvent(new browser.Event('change', { bubbles: true }));
        };
        await act(async () => action.click());
        useSessionUIStore.setState({ newSessionDraft: { ...originalDraft, target: 'chat', open: true, draftId: 2 } });
        await act(async () => deliver('old-draft.jpg'));
        expect(received).toEqual([]);

        await act(async () => action.click());
        // Send and Queue wait for tracked work, so the copy is tracked as soon as the photo arrives.
        let photoWork: Promise<void> | undefined;
        act(() => {
            deliver('new-draft.jpg');
            photoWork = tracked.at(-1);
        });
        expect(photoWork).toBeDefined();
        expect(received).toEqual([]);
        await act(async () => { await photoWork; });
        expect(received.map((file) => file.name)).toEqual(['new-draft.jpg']);
        // The draft holds its own copy: the Android app deletes the camera's file once released.
        expect(received[0]).not.toBe(delivered[1]);
        expect(received[0]?.type).toBe('image/jpeg');
        expect(await received[0]?.text()).toBe('photo');
    } finally {
        await act(async () => root.unmount());
        useSessionUIStore.setState({ newSessionDraft: originalDraft });
        useInputStore.setState({ attachmentDraftKey: originalAttachmentKey });
        await browser.close();
    }
});
