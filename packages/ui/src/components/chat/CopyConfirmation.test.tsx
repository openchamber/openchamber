import React, { act } from 'react';
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { installDom } from './engine/native/testing/dom';

installDom();
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { dict: en } = await import('@/lib/i18n/messages/en');
const clipboard = await import('@/lib/clipboard');
const { CopyModelIdButton } = await import('./CopyModelIdButton');
const { CopyMessageLinkButton } = await import('./message/body/CopyMessageLinkButton');
const { CopyLinkedReferenceButton } = await import('./work-status/CopyLinkedReferenceButton');

const copy = spyOn(clipboard, 'copyTextToClipboard');
let root: ReturnType<typeof createRoot> | null = null;
beforeAll(() => {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
    Object.assign(globalThis, { HTMLInputElement: window.HTMLInputElement });
});
afterEach(async () => { await act(async () => root?.unmount()); root = null; copy.mockReset(); });

const controls = {
    'a model ID': [
        <CopyModelIdButton entry={{ providerID: 'p', modelID: 'm', model: { id: 'm', name: 'M' } }} isSelected={false} />,
        en['chat.modelControls.idCopied'],
    ],
    'a message link': [
        <CopyMessageLinkButton onCopyLink={async () => (await clipboard.copyTextToClipboard('link')).ok} />,
        en['chat.messageBody.toast.linkCopied'],
    ],
    'a linked reference': [<CopyLinkedReferenceButton url="https://example.com/1" />, en['references.link.copied']],
} as const;

for (const [name, [control, announcement]] of Object.entries(controls)) {
    test(`copying ${name} confirms in the pressed button; a failure confirms nothing`, async () => {
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        await act(async () => root?.render(<I18nProvider>{control}</I18nProvider>));
        const icon = () => host.querySelector('button use')?.getAttribute('href');
        const press = () => act(async () => host.querySelector('button')?.click());
        const status = () => host.querySelector('[role="status"]')?.textContent;
        const before = icon();
        expect(before).toBeTruthy();

        copy.mockResolvedValueOnce({ ok: false, error: 'denied' });
        await press();
        expect(icon()).toBe(before);
        expect(status()).toBe('');

        copy.mockResolvedValueOnce({ ok: true, method: 'clipboard' });
        await press();
        expect(icon()).not.toBe(before);
        expect(status()).toBe(announcement);
    });
}
