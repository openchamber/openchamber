import React, { act } from 'react';
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { installDom } from './engine/native/testing/dom';

installDom();
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { dict: en } = await import('@/lib/i18n/messages/en');
const clipboard = await import('@/lib/clipboard');
const { FormCopyButtons } = await import('./FormCopyButtons');

const copy = spyOn(clipboard, 'copyTextToClipboard');
let root: ReturnType<typeof createRoot> | null = null;
beforeAll(() => { Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true); });
afterEach(async () => { await act(async () => root?.unmount()); root = null; copy.mockReset(); });

const icons = (host: HTMLElement) => [...host.querySelectorAll('button use')].map((use) => use.getAttribute('href'));

test('the pressed copy button confirms in its own icon and announces it; a failure confirms nothing', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root?.render(
        <I18nProvider><FormCopyButtons form={{ id: 'f', sessionID: 's', title: 'Question', fields: [{ key: 'a', type: 'string', title: 'Name' }] }} /></I18nProvider>,
    ));
    const before = icons(host);
    const json = () => host.querySelector<HTMLButtonElement>(`button[aria-label="${en['chat.questionCard.copyJson']}"]`)!;
    copy.mockResolvedValueOnce({ ok: false, error: 'denied' });
    await act(async () => json().click());
    expect(icons(host)).toEqual(before);

    copy.mockResolvedValueOnce({ ok: true, method: 'clipboard' });
    await act(async () => json().click());
    expect(icons(host)[0]).toBe(before[0]);
    expect(icons(host)[1]).not.toBe(before[1]);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(en['chat.questionCard.copiedJson']);
});
