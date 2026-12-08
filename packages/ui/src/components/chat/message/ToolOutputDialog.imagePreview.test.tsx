import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { installDom } from '../engine/native/testing/dom';

const dom = installDom();
dom.window.happyDOM.setViewport({ width: 360, height: 844 });
const { I18nProvider } = await import('@/lib/i18n');
const { default: ToolOutputDialog } = await import('./ToolOutputDialog');
const { KeepAlive } = await import('@/components/ui/KeepAlive');
const { useUIStore } = await import('@/stores/useUIStore');

afterAll(() => dom.restore());

const badge = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGfQAAAAASUVORK5CYII=';

test('a small image on a phone keeps its natural size, and only the side margins dismiss', async () => {
    const openChanges: boolean[] = [];
    const onOpenChange = (open: boolean) => { openChanges.push(open); };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const popup = { open: true, title: 'build-passing.png', content: '', image: { url: badge, filename: 'build-passing.png', mimeType: 'image/png' } };

    await act(async () => {
        root.render(
            <I18nProvider>
                <ToolOutputDialog popup={popup} onOpenChange={onOpenChange} isMobile />
            </I18nProvider>,
        );
    });

    const img = document.querySelector('body img');
    if (!img) throw new Error('Missing preview image');
    Object.defineProperty(img, 'naturalWidth', { value: 88 });
    Object.defineProperty(img, 'naturalHeight', { value: 24 });
    await act(async () => { img.dispatchEvent(new Event('load')); });

    const picture = document.querySelector('body img')?.parentElement;
    const column = picture?.parentElement;
    const header = column?.firstElementChild;
    if (!(picture instanceof HTMLElement) || !(column instanceof HTMLElement) || !(header instanceof HTMLElement)) {
        throw new Error('Missing preview layout');
    }

    expect(picture.style.width).toBe('88px');
    expect(picture.style.height).toBe('24px');
    expect(column.style.width).toBe('240px');
    expect(header.querySelectorAll('button')).toHaveLength(2);

    // Only the header and the picture catch clicks; the rest of the column is
    // click-through to the backdrop. The space above the picture must be the
    // header's own padding, never a column gap, or a click there dismisses.
    expect(column.classList.contains('pointer-events-none')).toBe(true);
    expect([...column.classList].some((name) => /^gap(-|$)/.test(name))).toBe(false);
    expect(header.classList.contains('pointer-events-auto')).toBe(true);
    expect(header.classList.contains('pb-2')).toBe(true);
    expect(picture.classList.contains('pointer-events-auto')).toBe(true);

    await act(async () => { header.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(openChanges).toEqual([]);

    const backdrop = document.querySelector('.oc-glass-backdrop');
    if (!(backdrop instanceof HTMLElement)) throw new Error('Missing backdrop');
    await act(async () => { backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(openChanges).toEqual([false]);

    await act(async () => { root.unmount(); });
    host.remove();
});

test('an image preview open in a session the user leaves is hidden with it and returns with it', async () => {
    // Issue 8370: the preview stayed over the next session, and Escape no longer closed it.
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const popup = { open: true, title: 'build-passing.png', content: '', image: { url: badge, filename: 'build-passing.png', mimeType: 'image/png' } };
    const show = (session: string) => act(async () => {
        root.render(
            <I18nProvider>
                <KeepAlive cacheKey={session} capacity={2}>
                    {session === 'pictures' ? <ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile={false} /> : null}
                </KeepAlive>
            </I18nProvider>,
        );
    });
    const hidden = () => Boolean(document.querySelector('body img')?.closest('[hidden]'));

    await show('pictures');
    expect(document.querySelector('body img')).not.toBeNull();
    expect(hidden()).toBe(false);
    expect(useUIStore.getState().isImagePreviewOpen).toBe(true);
    // The flag stops Esc from stopping the agent and typing from reaching the composer.
    await show('other');
    expect(hidden()).toBe(true);
    expect(useUIStore.getState().isImagePreviewOpen).toBe(false);
    await show('pictures');
    expect(hidden()).toBe(false);
    expect(useUIStore.getState().isImagePreviewOpen).toBe(true);

    await act(async () => { root.unmount(); });
    host.remove();
});
