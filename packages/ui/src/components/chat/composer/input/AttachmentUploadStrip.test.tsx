import { expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '@/lib/i18n';
import { AttachmentUploadStrip } from './AttachmentUploadStrip';
import { useAttachmentUploads } from './saveAttachmentsHeldForSend';

test('the upload strip fills as bytes arrive and stays inside the file size', async () => {
    const browser = new Window({ url: 'https://upload.example' });
    const previous = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map((key) => ({
        key, descriptor: Object.getOwnPropertyDescriptor(globalThis, key),
    }));
    Object.assign(globalThis, { window: browser, document: browser.document, IS_REACT_ACT_ENVIRONMENT: true });
    jest.useFakeTimers();
    const host = document.createElement('div');
    const root = createRoot(host);
    const size = 16 * 1024 * 1024;
    let cancellations = 0;
    const cancel = () => { cancellations++; };
    const update = async (loaded: number) => {
        await act(async () => {
            useAttachmentUploads.setState(new Map([['draft', { filename: 'clip.mp4', size, loaded, cancel }]]), true);
        });
        const bar = host.querySelector<HTMLElement>('[role="progressbar"]');
        return [bar?.getAttribute('aria-valuenow'), bar?.style.transform];
    };
    try {
        await act(async () => root.render(<I18nProvider><AttachmentUploadStrip draftKey="draft" isMobile={false} /></I18nProvider>));
        expect(host.textContent).toBe('');
        expect(await update(-1)).toEqual([null, 'scaleX(0)']);
        expect(await update(0)).toEqual([null, 'scaleX(0)']);
        expect(host.textContent).not.toContain(' / ');
        const bar = host.querySelector('[role="progressbar"]');
        const dot = host.querySelector('span[aria-hidden="true"]');
        expect(dot?.classList.contains('waiting-dim')).toBe(false);
        await act(async () => { jest.advanceTimersByTime(1000); });
        expect(dot?.classList.contains('waiting-dim')).toBe(true);
        expect(bar?.classList.contains('waiting-dim')).toBe(false);
        expect(await update(size / 4)).toEqual(['25', 'scaleX(0.25)']);
        expect(host.querySelector('[role="progressbar"]')).toBe(bar);
        expect(dot?.classList.contains('waiting-dim')).toBe(false);
        expect(host.textContent).toContain('4.0 / 16.0 MB');
        expect(await update(size / 2)).toEqual(['50', 'scaleX(0.5)']);
        expect(host.textContent).toContain('8.0 / 16.0 MB');
        expect(await update(size * 2)).toEqual(['100', 'scaleX(1)']);
        expect(host.textContent).toContain('16.0 / 16.0 MB');
        await act(async () => root.render(<I18nProvider><AttachmentUploadStrip draftKey="draft" isMobile /></I18nProvider>));
        expect(host.textContent).toContain('16.0/16.0 MB');
        expect(await update(0)).toEqual([null, 'scaleX(0)']);
        expect(host.querySelector('[role="progressbar"]')).toBe(bar);
        const button = host.querySelector('button');
        expect(button?.dataset.size).toBe('sm');
        expect(button?.classList.contains('text-status-error/80')).toBe(true);
        expect(button?.classList.contains('hover:bg-transparent')).toBe(true);
        expect(button?.classList.contains('oc-raised-button')).toBe(false);
        button?.click();
        expect(cancellations).toBe(1);
    } finally {
        await act(async () => root.unmount());
        jest.useRealTimers();
        useAttachmentUploads.setState(new Map(), true);
        browser.close();
        for (const { key, descriptor } of previous) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
    }
});
