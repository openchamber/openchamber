import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { installDom } from '../engine/native/testing/dom';

const dom = installDom();
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { default: ToolOutputDialog } = await import('./ToolOutputDialog');
const { KeepAlive } = await import('@/components/ui/KeepAlive');
const { useUIStore } = await import('@/stores/useUIStore');
const { AssetTooLargeError } = await import('@/lib/runtime-asset');

afterAll(() => dom.restore());

const badge = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGfQAAAAASUVORK5CYII=';

test('a small image keeps its natural size under a title row as wide as the card, and only a completed click beside it dismisses', async () => {
    dom.window.happyDOM.setViewport({ width: 1407, height: 900 });
    const measure = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function boundingRect(this: HTMLElement) {
        return this.hasAttribute('data-image-area') ? new DOMRect(0, 0, 1407, 900) : measure.call(this);
    };
    try {
        const openChanges: boolean[] = [];
        const onOpenChange = (open: boolean) => { openChanges.push(open); };
        const host = document.createElement('div');
        document.body.append(host);
        const root = createRoot(host);
        const popup = { open: true, title: 'build-passing.png', content: '', image: { url: badge, filename: 'build-passing.png', mimeType: 'image/png' } };

        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={popup} onOpenChange={onOpenChange} isMobile={false} />
                </I18nProvider>,
            );
        });

        const img = document.querySelector('[data-image-frame] img');
        if (!img) throw new Error('Missing preview image');
        Object.defineProperty(img, 'naturalWidth', { value: 88 });
        Object.defineProperty(img, 'naturalHeight', { value: 24 });
        await act(async () => { img.dispatchEvent(new Event('load')); });

        const picture = document.querySelector('[data-image-frame] img')?.parentElement;
        const frame = document.querySelector('[data-image-frame]');
        const titleRow = document.querySelector('[data-image-title-row]');
        const column = titleRow?.parentElement;
        const area = document.querySelector('[data-image-area]');
        if (!(picture instanceof HTMLElement) || !(frame instanceof HTMLElement) || !(titleRow instanceof HTMLElement) || !(column instanceof HTMLElement) || !(area instanceof HTMLElement)) {
            throw new Error('Missing preview layout');
        }

        expect(picture.style.width).toBe('88px');
        expect(picture.style.height).toBe('24px');
        expect(picture.style.transform).toContain('scale(1)');
        expect(frame.style.width).toBe('88px');
        expect(Number.parseFloat(column.style.width)).toBeGreaterThan(88);
        expect([...titleRow.querySelectorAll('button')].map((button) => button.getAttribute('aria-label'))).toEqual([
            'Zoom out', 'Show the image at its actual size', 'Zoom in', 'Fit the image to the panel', 'Annotate', 'Download image', 'Close image preview',
        ]);

        const press = (target: Element, type: 'pointerdown' | 'pointerup') => target.dispatchEvent(
            new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10 }),
        );
        await act(async () => { press(titleRow, 'pointerdown'); press(titleRow, 'pointerup'); });
        expect(openChanges).toEqual([]);

        await act(async () => { area.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); press(area, 'pointerdown'); });
        expect(openChanges).toEqual([]);
        await act(async () => { press(area, 'pointerup'); });
        expect(openChanges).toEqual([false]);

        await act(async () => { root.unmount(); });
        host.remove();
    } finally {
        HTMLElement.prototype.getBoundingClientRect = measure;
    }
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

test('a picture served with an access key never puts the key in any picture address, also while its bytes load', async () => {
    dom.window.happyDOM.setViewport({ width: 1407, height: 900 });
    const sources: string[] = [];
    const setAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function recordSource(this: Element, name: string, value: string) {
        if (name === 'src') sources.push(value);
        setAttribute.call(this, name, value);
    };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        const keyed = 'https://openchamber.test/api/fs/raw?path=%2Fshot.png&outsideFileGrant=GRANT&oc_url_token=SECRET';
        const bytes = new Blob([Uint8Array.from(atob(badge.split(',')[1] ?? ''), (char) => char.charCodeAt(0))], { type: 'image/png' });
        const pending: Array<(blob: Blob) => void> = [];
        const picture = { url: keyed, filename: 'shot.png', protected: true, load: () => new Promise<Blob>((resolve) => { pending.push(resolve); }) };
        const popup = { open: true, title: 'shot.png', content: '', image: { ...picture, gallery: [picture, { ...picture, filename: 'second.png' }], index: 0 } };

        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile={false} />
                </I18nProvider>,
            );
        });
        await act(async () => { await Promise.resolve(); });

        expect(pending.length).toBeGreaterThan(0);
        const shownWhileLoading = [...document.querySelectorAll('img')].map((image) => image.getAttribute('src') ?? '');
        expect(shownWhileLoading.some((source) => source.includes('SECRET'))).toBe(false);

        await act(async () => { for (const resolve of pending) resolve(bytes); });
        await act(async () => { await Promise.resolve(); });

        expect(document.querySelector('[data-image-frame] img')?.getAttribute('src')?.startsWith('blob:')).toBe(true);
        expect(sources.length).toBeGreaterThan(0);
        for (const source of sources) {
            expect(source).not.toContain('SECRET');
            expect(source).not.toContain('GRANT');
        }
    } finally {
        Element.prototype.setAttribute = setAttribute;
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('a protected picture over the preview limit says it is too large instead of offering a Retry that fails again', async () => {
    dom.window.happyDOM.setViewport({ width: 1407, height: 900 });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const picture = {
        url: 'https://openchamber.test/api/fs/raw?path=%2Fhuge.png', filename: 'huge.png', protected: true,
        load: () => Promise.reject(new AssetTooLargeError()),
    };
    const popup = { open: true, title: 'huge.png', content: '', image: { ...picture, gallery: [picture], index: 0 } };

    try {
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile={false} />
                </I18nProvider>,
            );
        });
        await act(async () => { await Promise.resolve(); });

        const text = document.querySelector('[data-image-viewer]')?.textContent ?? '';
        expect(text).toContain('This picture is too large to preview');
        expect([...document.querySelectorAll('button')].some((button) => button.textContent?.includes('Retry'))).toBe(false);
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('keys pressed while the viewer is open stay with the viewer: Escape closes it and never reaches the page', async () => {
    dom.window.happyDOM.setViewport({ width: 1407, height: 900 });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const openChanges: boolean[] = [];
    const pageKeys: string[] = [];
    const onPageKey = (event: KeyboardEvent) => { pageKeys.push(event.key); };
    window.addEventListener('keydown', onPageKey);
    const popup = { open: true, title: 'build-passing.png', content: '', image: { url: badge, filename: 'build-passing.png', mimeType: 'image/png' } };

    await act(async () => {
        root.render(
            <I18nProvider>
                <ToolOutputDialog popup={popup} onOpenChange={(open) => { openChanges.push(open); }} isMobile={false} />
            </I18nProvider>,
        );
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-label')).toBe('build-passing.png');
    const target = document.activeElement instanceof HTMLElement && dialog?.contains(document.activeElement) ? document.activeElement : dialog;
    if (!(target instanceof HTMLElement)) throw new Error('Missing dialog');
    await act(async () => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, repeat: true }));
    });
    expect(openChanges).toEqual([]);
    await act(async () => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(openChanges).toEqual([false]);
    expect(pageKeys).toEqual([]);

    window.removeEventListener('keydown', onPageKey);
    await act(async () => { root.unmount(); });
    host.remove();
});

test('a zoom key zooms the picture and goes no further, so a host such as VS Code does not zoom its own window too', async () => {
    dom.window.happyDOM.setViewport({ width: 1407, height: 900 });
    const measure = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function boundingRect(this: HTMLElement) {
        return this.hasAttribute('data-image-area') ? new DOMRect(0, 0, 1407, 900) : measure.call(this);
    };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const pageKeys: string[] = [];
    const onPageKey = (event: KeyboardEvent) => { pageKeys.push(event.key); };
    window.addEventListener('keydown', onPageKey);
    try {
        const popup = { open: true, title: 'build-passing.png', content: '', image: { url: badge, filename: 'build-passing.png', mimeType: 'image/png' } };
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile={false} />
                </I18nProvider>,
            );
        });
        const img = document.querySelector('[data-image-frame] img');
        if (!img) throw new Error('Missing preview image');
        Object.defineProperty(img, 'naturalWidth', { value: 88 });
        Object.defineProperty(img, 'naturalHeight', { value: 24 });
        await act(async () => { img.dispatchEvent(new Event('load')); });

        const picture = document.querySelector('[data-image-frame] img')?.parentElement;
        const dialog = document.querySelector('[role="dialog"]');
        const target = document.activeElement instanceof HTMLElement && dialog?.contains(document.activeElement) ? document.activeElement : dialog;
        if (!(picture instanceof HTMLElement) || !(target instanceof HTMLElement)) throw new Error('Missing viewer');
        expect(picture.style.transform).toContain('scale(1)');

        await act(async () => {
            target.dispatchEvent(new KeyboardEvent('keydown', { key: '=', code: 'Equal', ctrlKey: true, bubbles: true, cancelable: true }));
        });
        expect(picture.style.transform).not.toContain('scale(1)');
        expect(pageKeys).toEqual([]);
    } finally {
        window.removeEventListener('keydown', onPageKey);
        HTMLElement.prototype.getBoundingClientRect = measure;
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('on a phone a small picture keeps its natural size and a tap beside it shows or hides the bar instead of closing', async () => {
    dom.window.happyDOM.setViewport({ width: 390, height: 844 });
    const measure = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function boundingRect(this: HTMLElement) {
        return this.hasAttribute('data-image-frame') ? new DOMRect(0, 0, 390, 844) : measure.call(this);
    };
    try {
        const host = document.createElement('div');
        document.body.append(host);
        const root = createRoot(host);
        const openChanges: boolean[] = [];
        const popup = { open: true, title: 'build-passing.png', content: '', image: { url: badge, filename: 'build-passing.png', mimeType: 'image/png' } };

        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={popup} onOpenChange={(open) => { openChanges.push(open); }} isMobile />
                </I18nProvider>,
            );
        });

        expect(document.querySelector('[data-image-viewer]')?.getAttribute('data-image-viewer')).toBe('phone');
        const img = document.querySelector('[data-image-frame] img');
        if (!img) throw new Error('Missing preview image');
        Object.defineProperty(img, 'naturalWidth', { value: 88 });
        Object.defineProperty(img, 'naturalHeight', { value: 24 });
        await act(async () => { img.dispatchEvent(new Event('load')); });

        const picture = document.querySelector('[data-image-frame] img')?.parentElement;
        expect(picture?.style.width).toBe('88px');
        expect(picture?.style.transform).toContain('scale(1)');

        const viewer = document.querySelector('[data-image-viewer="phone"]');
        const bar = document.querySelector('[data-image-title-row]');
        if (!(viewer instanceof HTMLElement) || !(bar instanceof HTMLElement)) throw new Error('Missing phone viewer');
        const press = (type: 'pointerdown' | 'pointerup') => viewer.dispatchEvent(
            new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 400 }),
        );
        await act(async () => { press('pointerdown'); press('pointerup'); });
        expect(openChanges).toEqual([]);
        expect(bar.inert).toBe(true);
        await act(async () => { press('pointerdown'); press('pointerup'); });
        expect(bar.inert).toBe(false);

        await act(async () => { root.unmount(); });
        host.remove();
    } finally {
        HTMLElement.prototype.getBoundingClientRect = measure;
    }
});

const waitForFrame = () => act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });

const waitForPhoneBottomBar = async () => {
    for (let frame = 0; frame < 20 && !document.querySelector('[data-image-bottom-bar]'); frame += 1) await waitForFrame();
    if (!document.querySelector('[data-image-bottom-bar]')) throw new Error('Missing phone bottom bar');
};

const parsePhoneView = (element: HTMLElement) => {
    const match = /translate\(calc\(-50% \+ ([^)]+)px\), calc\(-50% \+ ([^)]+)px\)\) scale\(([^)]+)\)/.exec(element.style.transform);
    if (!match) throw new Error(`Missing phone view transform: ${element.style.transform}`);
    return { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) };
};

const phoneEdges = (view: { x: number; y: number; scale: number }, natural: { width: number; height: number }, frame: { width: number; height: number }) => ({
    left: frame.width / 2 + view.x - (natural.width * view.scale) / 2,
    right: frame.width / 2 + view.x + (natural.width * view.scale) / 2,
    top: frame.height / 2 + view.y - (natural.height * view.scale) / 2,
    bottom: frame.height / 2 + view.y + (natural.height * view.scale) / 2,
});

test('on a phone the fitted picture stays between the safe-area bars, and hiding the bars gives it the whole screen', async () => {
    const measure = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function boundingRect(this: HTMLElement) {
        if (this.hasAttribute('data-image-frame')) return new DOMRect(0, 0, 390, 844);
        if (this.hasAttribute('data-image-title-row')) return new DOMRect(0, 0, 390, 90);
        if (this.hasAttribute('data-image-bottom-bar')) return new DOMRect(0, 760, 390, 84);
        return measure.call(this);
    };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        const first = { url: badge, filename: 'tall.png', mimeType: 'image/png' };
        const popup = { open: true, title: 'tall.png', content: '', image: { ...first, gallery: [first, { ...first, filename: 'second.png' }], index: 0 } };
        await act(async () => {
            root.render(<I18nProvider><ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile /></I18nProvider>);
        });
        await waitForPhoneBottomBar();
        const img = document.querySelector('[data-image-frame] img');
        if (!img) throw new Error('Missing preview image');
        Object.defineProperty(img, 'naturalWidth', { value: 1000 });
        Object.defineProperty(img, 'naturalHeight', { value: 4000 });
        await act(async () => { img.dispatchEvent(new Event('load')); });
        const picture = img.parentElement;
        const viewer = document.querySelector('[data-image-viewer="phone"]');
        const bar = document.querySelector('[data-image-title-row]');
        if (!(picture instanceof HTMLElement) || !(viewer instanceof HTMLElement) || !(bar instanceof HTMLElement)) throw new Error('Missing phone viewer');

        const shown = parsePhoneView(picture);
        expect(shown.scale).toBeCloseTo((844 - 90 - 84) / 4000, 6);
        const shownEdges = phoneEdges(shown, { width: 1000, height: 4000 }, { width: 390, height: 844 });
        expect(shownEdges.top).toBeCloseTo(90, 6);
        expect(shownEdges.bottom).toBeCloseTo(760, 6);

        const press = (type: 'pointerdown' | 'pointerup') => viewer.dispatchEvent(
            new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 400 }),
        );
        await act(async () => { press('pointerdown'); press('pointerup'); });
        expect(bar.inert).toBe(true);
        const hidden = parsePhoneView(picture);
        expect(hidden.scale).toBeCloseTo(844 / 4000, 6);
        const hiddenEdges = phoneEdges(hidden, { width: 1000, height: 4000 }, { width: 390, height: 844 });
        expect(hiddenEdges.top).toBeCloseTo(0, 6);
        expect(hiddenEdges.bottom).toBeCloseTo(844, 6);

        await act(async () => { press('pointerdown'); press('pointerup'); });
        expect(bar.inert).toBe(false);
        const restored = parsePhoneView(picture);
        expect(restored.scale).toBeCloseTo(shown.scale, 6);
        expect(phoneEdges(restored, { width: 1000, height: 4000 }, { width: 390, height: 844 }).top).toBeCloseTo(90, 6);
    } finally {
        HTMLElement.prototype.getBoundingClientRect = measure;
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('on a phone 1:1, double tap and pan reach both picture edges clear of the bars', async () => {
    const measure = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function boundingRect(this: HTMLElement) {
        if (this.hasAttribute('data-image-frame')) return new DOMRect(0, 0, 390, 844);
        if (this.hasAttribute('data-image-title-row')) return new DOMRect(0, 0, 390, 90);
        if (this.hasAttribute('data-image-bottom-bar')) return new DOMRect(0, 760, 390, 84);
        return measure.call(this);
    };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        const first = { url: badge, filename: 'tall.png', mimeType: 'image/png' };
        const popup = { open: true, title: 'tall.png', content: '', image: { ...first, gallery: [first, { ...first, filename: 'second.png' }], index: 0 } };
        await act(async () => {
            root.render(<I18nProvider><ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile /></I18nProvider>);
        });
        await waitForPhoneBottomBar();
        const img = document.querySelector('[data-image-frame] img');
        if (!img) throw new Error('Missing preview image');
        Object.defineProperty(img, 'naturalWidth', { value: 1000 });
        Object.defineProperty(img, 'naturalHeight', { value: 4000 });
        await act(async () => { img.dispatchEvent(new Event('load')); });
        const picture = img.parentElement;
        const viewer = document.querySelector('[data-image-viewer="phone"]');
        if (!(picture instanceof HTMLElement) || !(viewer instanceof HTMLElement)) throw new Error('Missing phone viewer');
        const natural = { width: 1000, height: 4000 };
        const frame = { width: 390, height: 844 };
        const drag = async (fromY: number, toY: number) => {
            const pointer = (type: string, y: number) => new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: y });
            await act(async () => {
                viewer.dispatchEvent(pointer('pointerdown', fromY));
                viewer.dispatchEvent(pointer('pointermove', toY));
                viewer.dispatchEvent(pointer('pointerup', toY));
            });
        };

        const actual = document.querySelector('[aria-label="Show the image at its actual size"]');
        if (!(actual instanceof HTMLElement)) throw new Error('Missing actual size button');
        await act(async () => { actual.click(); });
        const atOne = parsePhoneView(picture);
        expect(atOne.scale).toBe(1);
        expect(phoneEdges(atOne, natural, frame).top).toBeCloseTo(90, 6);
        await drag(700, -3000);
        const bottom = parsePhoneView(picture);
        expect(phoneEdges(bottom, natural, frame).bottom).toBeCloseTo(760, 6);
        await drag(200, 4000);
        const top = parsePhoneView(picture);
        expect(phoneEdges(top, natural, frame).top).toBeCloseTo(90, 6);

        await act(async () => { viewer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
        await act(async () => { viewer.ownerDocument.defaultView?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
        const fit = parsePhoneView(picture);
        expect(fit.scale).toBeCloseTo((844 - 90 - 84) / 4000, 6);
        await act(async () => { viewer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 200, clientY: 400 })); });
        const zoomed = parsePhoneView(picture);
        expect(zoomed.scale).toBeCloseTo(fit.scale * 3, 6);
        await drag(700, -4000);
        expect(phoneEdges(parsePhoneView(picture), natural, frame).bottom).toBeCloseTo(760, 6);
        await drag(200, 4000);
        expect(phoneEdges(parsePhoneView(picture), natural, frame).top).toBeCloseTo(90, 6);
    } finally {
        HTMLElement.prototype.getBoundingClientRect = measure;
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('on a phone a new opening shows the controls again after a swipe or Back closed them hidden', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    let setOpen: ((open: boolean) => void) | undefined;
    const first = { url: badge, filename: 'picture.png', mimeType: 'image/png' };
    const Harness = () => {
        const [open, updateOpen] = React.useState(true);
        setOpen = updateOpen;
        const popup = { open, title: 'picture.png', content: '', image: first };
        return <I18nProvider><ToolOutputDialog popup={popup} onOpenChange={updateOpen} isMobile /></I18nProvider>;
    };
    try {
        await act(async () => { root.render(<Harness />); });
        const hide = async () => {
            const viewer = document.querySelector('[data-image-viewer="phone"]');
            if (!(viewer instanceof HTMLElement)) throw new Error('Missing phone viewer');
            await act(async () => {
                viewer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 400 }));
                viewer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 400 }));
            });
        };
        const controlsShown = () => {
            const bar = document.querySelector('[data-image-title-row]');
            if (!(bar instanceof HTMLElement)) throw new Error('Missing title bar');
            return !bar.inert && !bar.className.includes('opacity-0');
        };
        const viewer = () => {
            const node = document.querySelector('[data-image-viewer="phone"]');
            if (!(node instanceof HTMLElement)) throw new Error('Missing phone viewer');
            return node;
        };

        expect(controlsShown()).toBe(true);
        await hide();
        expect(controlsShown()).toBe(false);
        await act(async () => {
            const node = viewer();
            const pointer = (type: string, y: number) => new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 195, clientY: y });
            node.dispatchEvent(pointer('pointerdown', 200));
            node.dispatchEvent(pointer('pointermove', 700));
            node.dispatchEvent(pointer('pointerup', 700));
        });
        expect(document.querySelector('[data-image-viewer="phone"]')).toBeNull();
        await act(async () => { setOpen?.(true); });
        expect(controlsShown()).toBe(true);
        await hide();
        expect(controlsShown()).toBe(false);
        await act(async () => {
            viewer().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            viewer().ownerDocument.defaultView?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        });
        expect(document.querySelector('[data-image-viewer="phone"]')).toBeNull();
        await act(async () => { setOpen?.(true); });
        expect(controlsShown()).toBe(true);
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('on a phone a neighbouring picture shares the active fit geometry, so selecting a tall picture does not jump', async () => {
    dom.window.happyDOM.setViewport({ width: 390, height: 844 });
    const measure = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function boundingRect(this: HTMLElement) {
        if (this.hasAttribute('data-image-frame')) return new DOMRect(0, 0, 390, 844);
        if (this.hasAttribute('data-image-title-row')) return new DOMRect(0, 0, 390, 90);
        if (this.hasAttribute('data-image-bottom-bar')) return new DOMRect(0, 760, 390, 84);
        return measure.call(this);
    };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        const wide = { url: `${badge}#wide`, filename: 'wide.png', mimeType: 'image/png' };
        const tall = { url: `${badge}#tall`, filename: 'tall.png', mimeType: 'image/png' };
        const popup = { open: true, title: 'wide.png', content: '', image: { ...wide, gallery: [wide, tall], index: 0 } };
        await act(async () => {
            root.render(<I18nProvider><ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile /></I18nProvider>);
        });
        await waitForPhoneBottomBar();
        const wideImage = document.querySelector<HTMLImageElement>('[data-image-frame] img:not([aria-hidden="true"])');
        if (!wideImage) throw new Error('Missing wide picture');
        Object.defineProperty(wideImage, 'naturalWidth', { configurable: true, value: 1000 });
        Object.defineProperty(wideImage, 'naturalHeight', { configurable: true, value: 2000 });
        await act(async () => { wideImage.dispatchEvent(new Event('load')); });
        for (let frame = 0; frame < 20 && document.querySelectorAll('[data-image-frame] img').length < 2; frame += 1) await waitForFrame();
        const neighbourImage = document.querySelector<HTMLImageElement>('[data-image-frame] img[alt="tall.png"]');
        if (!neighbourImage || !(neighbourImage.parentElement instanceof HTMLElement) || !neighbourImage.closest('[aria-hidden="true"]')) {
            throw new Error('Missing tall neighbour picture');
        }
        Object.defineProperty(neighbourImage, 'naturalWidth', { configurable: true, value: 1000 });
        Object.defineProperty(neighbourImage, 'naturalHeight', { configurable: true, value: 4000 });
        await act(async () => { neighbourImage.dispatchEvent(new Event('load')); });
        const neighbourStage = neighbourImage.parentElement;
        expect(neighbourStage.style.width).toBe('1000px');
        expect(neighbourStage.style.height).toBe('4000px');
        const neighbourView = parsePhoneView(neighbourStage);
        expect(neighbourView.scale).toBeCloseTo((844 - 90 - 84) / 4000, 6);
        expect(neighbourView.y).toBeCloseTo((90 - 84) / 2, 6);
        const neighbourEdges = phoneEdges(neighbourView, { width: 1000, height: 4000 }, { width: 390, height: 844 });
        expect(neighbourEdges.top).toBeCloseTo(90, 6);
        expect(neighbourEdges.bottom).toBeCloseTo(760, 6);
        const neighbourTransform = neighbourStage.style.transform;

        const thumbnails = [...document.querySelectorAll('[data-image-strip] button')];
        expect(thumbnails).toHaveLength(2);
        await act(async () => { thumbnails[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        const active = [...document.querySelectorAll<HTMLImageElement>('[data-image-frame] img')].find((image) => image.closest('[aria-hidden="true"]') === null);
        if (!active || !(active.parentElement instanceof HTMLElement)) throw new Error('Missing selected picture');
        Object.defineProperty(active, 'naturalWidth', { configurable: true, value: 1000 });
        Object.defineProperty(active, 'naturalHeight', { configurable: true, value: 4000 });
        await act(async () => { active.dispatchEvent(new Event('load')); });
        expect(active.alt).toBe('tall.png');
        expect(active.parentElement.style.width).toBe('1000px');
        expect(active.parentElement.style.height).toBe('4000px');
        expect(active.parentElement.style.transform).toBe(neighbourTransform);
    } finally {
        HTMLElement.prototype.getBoundingClientRect = measure;
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('on a phone hiding the panels normalizes a view below the new fit so double tap zooms in, while a real zoom and its pan survive toggling', async () => {
    dom.window.happyDOM.setViewport({ width: 390, height: 844 });
    const measure = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function boundingRect(this: HTMLElement) {
        if (this.hasAttribute('data-image-frame')) return new DOMRect(0, 0, 390, 844);
        if (this.hasAttribute('data-image-title-row')) return new DOMRect(0, 0, 390, 90);
        if (this.hasAttribute('data-image-bottom-bar')) return new DOMRect(0, 760, 390, 84);
        return measure.call(this);
    };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        const tall = { url: `${badge}#tall`, filename: 'tall.png', mimeType: 'image/png' };
        const other = { url: `${badge}#other`, filename: 'other.png', mimeType: 'image/png' };
        const popup = { open: true, title: 'tall.png', content: '', image: { ...tall, gallery: [tall, other], index: 0 } };
        await act(async () => {
            root.render(<I18nProvider><ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile /></I18nProvider>);
        });
        await waitForPhoneBottomBar();
        const img = document.querySelector('[data-image-frame] img:not([aria-hidden="true"])');
        if (!img) throw new Error('Missing preview image');
        Object.defineProperty(img, 'naturalWidth', { value: 1000 });
        Object.defineProperty(img, 'naturalHeight', { value: 4000 });
        await act(async () => { img.dispatchEvent(new Event('load')); });
        const picture = img.parentElement;
        const viewer = document.querySelector('[data-image-viewer="phone"]');
        const bar = document.querySelector('[data-image-title-row]');
        if (!(picture instanceof HTMLElement) || !(viewer instanceof HTMLElement) || !(bar instanceof HTMLElement)) throw new Error('Missing phone viewer');
        const natural = { width: 1000, height: 4000 };
        const frame = { width: 390, height: 844 };
        const gesture = (type: string, scale?: number) => {
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.assign(event, { clientX: 195, clientY: 422 });
            if (scale !== undefined) Object.assign(event, { scale });
            return event;
        };
        const pinch = async (ratio: number) => act(async () => {
            viewer.dispatchEvent(gesture('gesturestart'));
            viewer.dispatchEvent(gesture('gesturechange', ratio));
            viewer.dispatchEvent(gesture('gestureend'));
        });
        const tap = async () => act(async () => {
            viewer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 400 }));
            viewer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 400 }));
        });
        const drag = async (fromY: number, toY: number) => {
            const pointer = (type: string, y: number) => new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: y });
            await act(async () => {
                viewer.dispatchEvent(pointer('pointerdown', fromY));
                viewer.dispatchEvent(pointer('pointermove', toY));
                viewer.dispatchEvent(pointer('pointerup', toY));
            });
        };

        await pinch(1.1);
        const between = parsePhoneView(picture);
        expect(between.scale).toBeGreaterThan((844 - 90 - 84) / 4000);
        expect(between.scale).toBeLessThan(844 / 4000);

        await tap();
        expect(bar.inert).toBe(true);
        const normalized = parsePhoneView(picture);
        expect(normalized.scale).toBeCloseTo(844 / 4000, 6);
        expect(normalized.y).toBeCloseTo(0, 6);

        await act(async () => { viewer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 200, clientY: 422 })); });
        const doubled = parsePhoneView(picture);
        expect(doubled.scale).toBeCloseTo((844 / 4000) * 3, 6);
        expect(doubled.scale).toBeGreaterThan(normalized.scale);

        await tap();
        expect(bar.inert).toBe(false);
        const shown = parsePhoneView(picture);
        expect(shown.scale).toBeCloseTo(doubled.scale, 6);
        await drag(700, -4000);
        expect(phoneEdges(parsePhoneView(picture), natural, frame).bottom).toBeCloseTo(760, 6);
        await drag(200, 4000);
        expect(phoneEdges(parsePhoneView(picture), natural, frame).top).toBeCloseTo(90, 6);
        expect(parsePhoneView(picture).scale).toBeCloseTo(doubled.scale, 6);

        await tap();
        expect(bar.inert).toBe(true);
        expect(parsePhoneView(picture).scale).toBeCloseTo(doubled.scale, 6);
        await drag(700, -4000);
        expect(phoneEdges(parsePhoneView(picture), natural, frame).bottom).toBeCloseTo(844, 6);
        await drag(200, 4000);
        expect(phoneEdges(parsePhoneView(picture), natural, frame).top).toBeCloseTo(0, 6);
        expect(parsePhoneView(picture).scale).toBeCloseTo(doubled.scale, 6);

        await pinch(1.5 / doubled.scale);
        expect(parsePhoneView(picture).scale).toBeCloseTo(1.5, 6);
        await tap();
        expect(bar.inert).toBe(false);
        const capped = parsePhoneView(picture);
        expect(capped.scale).toBeCloseTo(1.34, 9);
        await pinch(1.2);
        expect(parsePhoneView(picture).scale).toBeCloseTo(1.34, 9);
        await drag(700, -4000);
        expect(phoneEdges(parsePhoneView(picture), natural, frame).bottom).toBeCloseTo(760, 6);
        await drag(200, 9000);
        expect(phoneEdges(parsePhoneView(picture), natural, frame).top).toBeCloseTo(90, 6);
        expect(parsePhoneView(picture).scale).toBeCloseTo(1.34, 9);
    } finally {
        HTMLElement.prototype.getBoundingClientRect = measure;
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('on a phone a change of the available frame without an orientation API normalizes to the new fit and keeps a real zoom', async () => {
    dom.window.happyDOM.setViewport({ width: 390, height: 844 });
    const measure = HTMLElement.prototype.getBoundingClientRect;
    let frameHeight = 844;
    HTMLElement.prototype.getBoundingClientRect = function boundingRect(this: HTMLElement) {
        if (this.hasAttribute('data-image-frame')) return new DOMRect(0, 0, 390, frameHeight);
        if (this.hasAttribute('data-image-title-row')) return new DOMRect(0, 0, 390, 90);
        if (this.hasAttribute('data-image-bottom-bar')) return new DOMRect(0, frameHeight - 84, 390, 84);
        return measure.call(this);
    };
    const observers: Array<{ callback: ResizeObserverCallback; target: Element; instance: ResizeObserver }> = [];
    class TestResizeObserver implements ResizeObserver {
        private readonly callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) { this.callback = callback; }
        observe(target: Element) { observers.push({ callback: this.callback, target, instance: this }); }
        unobserve() {}
        disconnect() {}
    }
    const originalResizeObserver = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
    Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, writable: true, value: TestResizeObserver });
    const originalOrientation = Object.getOwnPropertyDescriptor(dom.window.screen, 'orientation');
    Object.defineProperty(dom.window.screen, 'orientation', { configurable: true, value: undefined });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
        const tall = { url: `${badge}#tall`, filename: 'tall.png', mimeType: 'image/png' };
        const other = { url: `${badge}#other`, filename: 'other.png', mimeType: 'image/png' };
        const popup = { open: true, title: 'tall.png', content: '', image: { ...tall, gallery: [tall, other], index: 0 } };
        await act(async () => {
            root.render(<I18nProvider><ToolOutputDialog popup={popup} onOpenChange={() => {}} isMobile /></I18nProvider>);
        });
        await waitForPhoneBottomBar();
        const img = document.querySelector('[data-image-frame] img:not([aria-hidden="true"])');
        if (!img) throw new Error('Missing preview image');
        Object.defineProperty(img, 'naturalWidth', { value: 1000 });
        Object.defineProperty(img, 'naturalHeight', { value: 4000 });
        await act(async () => { img.dispatchEvent(new Event('load')); });
        const picture = img.parentElement;
        const viewer = document.querySelector('[data-image-viewer="phone"]');
        const frameElement = document.querySelector('[data-image-frame]');
        if (!(picture instanceof HTMLElement) || !(viewer instanceof HTMLElement) || !(frameElement instanceof HTMLElement)) throw new Error('Missing phone viewer');
        const natural = { width: 1000, height: 4000 };
        const gesture = (type: string, scale?: number) => {
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.assign(event, { clientX: 195, clientY: 422 });
            if (scale !== undefined) Object.assign(event, { scale });
            return event;
        };
        const pinch = async (ratio: number) => act(async () => {
            viewer.dispatchEvent(gesture('gesturestart'));
            viewer.dispatchEvent(gesture('gesturechange', ratio));
            viewer.dispatchEvent(gesture('gestureend'));
        });
        const resizeFrame = async (nextHeight: number) => {
            frameHeight = nextHeight;
            for (const entry of observers.filter((item) => item.target === frameElement)) {
                await act(async () => { entry.callback([], entry.instance); });
            }
        };
        const drag = async (fromY: number, toY: number) => {
            const pointer = (type: string, y: number) => new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: y });
            await act(async () => {
                viewer.dispatchEvent(pointer('pointerdown', fromY));
                viewer.dispatchEvent(pointer('pointermove', toY));
                viewer.dispatchEvent(pointer('pointerup', toY));
            });
        };

        expect(Object.getOwnPropertyDescriptor(dom.window.screen, 'orientation')?.value).toBeUndefined();
        await pinch(1.1);
        const between = parsePhoneView(picture);
        expect(between.scale).toBeGreaterThan((844 - 90 - 84) / 4000);
        expect(between.scale).toBeLessThan((1024 - 90 - 84) / 4000);

        await resizeFrame(1024);
        const refitted = parsePhoneView(picture);
        expect(refitted.scale).toBeCloseTo((1024 - 90 - 84) / 4000, 6);
        expect(refitted.y).toBeCloseTo((90 - 84) / 2, 6);
        const refittedEdges = phoneEdges(refitted, natural, { width: 390, height: 1024 });
        expect(refittedEdges.top).toBeCloseTo(90, 6);
        expect(refittedEdges.bottom).toBeCloseTo(1024 - 84, 6);

        await pinch(1.5 / refitted.scale);
        const zoomed = parsePhoneView(picture);
        expect(zoomed.scale).toBeCloseTo(1.5, 6);
        await resizeFrame(844);
        const kept = parsePhoneView(picture);
        expect(kept.scale).toBeCloseTo(1.34, 9);
        await drag(700, -4000);
        expect(phoneEdges(parsePhoneView(picture), natural, { width: 390, height: 844 }).bottom).toBeCloseTo(760, 6);
        await drag(200, 9000);
        expect(phoneEdges(parsePhoneView(picture), natural, { width: 390, height: 844 }).top).toBeCloseTo(90, 6);
        expect(parsePhoneView(picture).scale).toBeCloseTo(1.34, 9);
        await pinch(1.2);
        expect(parsePhoneView(picture).scale).toBeCloseTo(1.34, 9);
    } finally {
        HTMLElement.prototype.getBoundingClientRect = measure;
        if (originalResizeObserver) Object.defineProperty(globalThis, 'ResizeObserver', originalResizeObserver);
        else Reflect.deleteProperty(globalThis, 'ResizeObserver');
        if (originalOrientation) Object.defineProperty(dom.window.screen, 'orientation', originalOrientation);
        else Reflect.deleteProperty(dom.window.screen, 'orientation');
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

const { usePendingMachineCompose } = await import('../composer/pendingMachineCompose');
const { ChatColumnSessionContext, ChatColumnActionsContext } = await import('../chatColumnSession');
const { MobileCommentComposerContext } = await import('../composer/comment/MobileCommentComposerContext');
const { createMobileCommentDraftController } = await import('../composer/comment/mobileCommentDraft');
const { useAnnotationDelivery } = await import('./imageAnnotationDelivery');
const { attachmentsCitedIn } = await import('@/lib/attachmentIdentity');
const { getChatDraftIdentityKey, writeChatDraft, clearChatDraft } = await import('@/lib/chatDraftPersistence');
const { useInputStore } = await import('@/sync/input-store');
const { useI18nStore } = await import('@/lib/i18n');
const { annotatedName, annotationSource, exportAnnotation, exportSize } = await import('./imageAnnotationExport');

test('annotation export caps large pictures, escapes labels and honors cancellation', async () => {
    const size = exportSize({ width: 48000, height: 100 });
    expect(size.width).toBe(16384);
    for (const image of [{ width: 3840, height: 2160 }, { width: 5120, height: 2880 }]) {
        expect(exportSize(image)).toEqual(image);
    }
    const square = exportSize({ width: 9000, height: 9000 });
    expect(square.width * square.height).toBeLessThanOrEqual(16_000_000);
    expect(annotatedName('a.b-annotated-annotated.png', true)).toBe('a.b-annotated.jpg');
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.textContent = '<script>';
    const source = annotationSource(group, size, size);
    expect(source.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(source)).toContain('&lt;script&gt;');
    const controller = new AbortController();
    controller.abort();
    await expect(exportAnnotation(document.createElement('img'), group, 'shot', controller.signal)).rejects.toThrow();
});

class ImageFileReader {
    result = badge;
    onload?: () => void;
    readAsDataURL() { this.onload?.(); }
}

test('a pinned /btw image lands in the side draft and its parent column receives the citation', async () => {
    const store = useInputStore.getState();
    const main = { runtimeKey: 'test', directory: '/project', sessionId: 'main' };
    const side = { ...main, sessionId: 'btw:side' };
    const controller = createMobileCommentDraftController();
    controller.setScope({ ...main, sessionKey: side.sessionId });
    const root = createRoot(document.createElement('div'));
    const actions = { pinned: true, openSession() {}, openTimelineDialog() {}, focusInput() {} };
    let capture: ReturnType<typeof useAnnotationDelivery>['capture'] | undefined;
    function Delivery() {
        capture = useAnnotationDelivery().capture;
        return null;
    }
    const reader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
    Object.defineProperty(globalThis, 'FileReader', { configurable: true, value: ImageFileReader });
    try {
        store.selectAttachmentDraft(main);
        await act(async () => {
            root.render(<ChatColumnSessionContext.Provider value={{ sessionId: 'parent', directory: main.directory }}>
                <ChatColumnActionsContext.Provider value={actions}>
                    <MobileCommentComposerContext.Provider value={controller}><Delivery /></MobileCommentComposerContext.Provider>
                </ChatColumnActionsContext.Provider>
            </ChatColumnSessionContext.Provider>);
        });
        const deliver = capture?.();
        if (!deliver) throw new Error('No pinned composer');
        await deliver(new File(['png'], 'side-annotated.png', { type: 'image/png' }), new AbortController().signal);
        expect(store.getAttachedFiles(side).map(file => file.filename)).toEqual(['side-annotated.png']);
        expect(store.getAttachedFiles(main)).toEqual([]);
        expect(store.consumePendingInputText('parent')).toEqual({ text: '[side-annotated.png]', mode: 'append-inline' });
        expect(usePendingMachineCompose.getState().consume(getChatDraftIdentityKey(side))).toBeUndefined();
    } finally {
        await act(async () => { root.unmount(); });
        usePendingMachineCompose.getState().consume(getChatDraftIdentityKey(side));
        useInputStore.setState(store);
        if (reader) Object.defineProperty(globalThis, 'FileReader', reader);
        else Reflect.deleteProperty(globalThis, 'FileReader');
    }
});

for (const phone of [false, true]) {
    test(`annotating on ${phone ? 'phone' : 'desktop'} keeps history, keyboard input and pending gallery changes inside the viewer`, async () => {
        const width = phone ? 390 : 1280;
        dom.window.happyDOM.setViewport({ width, height: 844 });
        const measure = HTMLElement.prototype.getBoundingClientRect;
        HTMLElement.prototype.getBoundingClientRect = function () {
            if (this.hasAttribute('data-image-frame')) return new DOMRect(0, 0, 390, 844);
            return this.hasAttribute('data-image-area') ? new DOMRect(0, 0, width, 844) : measure.call(this);
        };
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        const item = { url: badge, filename: 'one.png' };
        const popup = { open: true, title: item.filename, content: '', image: { ...item, gallery: [item, { ...item, filename: 'two.png' }], index: 0 } };
        const changes: boolean[] = [];
        const find = (selector: string) => {
            const element = document.querySelector(selector);
            if (!element) throw new Error('Missing ' + selector);
            return element;
        };
        const click = (selector: string) => act(async () => {
            find(selector).dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        const key = (value: string, composing = false) => act(async () => {
            (document.querySelector('textarea') ?? find('[data-image-viewer]')).dispatchEvent(
                new KeyboardEvent('keydown', { bubbles: true, key: value, isComposing: composing, cancelable: true }),
            );
        });
        const draw = (selector = '[data-image-annotations]') => act(async () => {
            const target = find(selector);
            for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
                const pos = type === 'pointerdown' || selector === '[data-mark]' ? 30 : 90;
                target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 2, pointerType: 'mouse', button: 0, clientX: pos, clientY: pos }));
            }
        });
        const show = (mobile: boolean) => act(async () => {
            dom.window.happyDOM.setViewport({ width: mobile ? 390 : 1280, height: 844 });
            root.render(<I18nProvider><ToolOutputDialog popup={popup} isMobile={mobile} onOpenChange={open => changes.push(open)} /></I18nProvider>);
        });
        try {
            await show(phone);
            const img = find('[data-image-frame] img:not([aria-hidden="true"])');
            Object.defineProperties(img, { naturalWidth: { value: 320 }, naturalHeight: { value: 240 } });
            await act(async () => { img.dispatchEvent(new Event('load')); });
            await click('[data-image-annotator-toggle]');
            const typeText = async (value: string) => {
                await key('t');
                await draw();
                const field = document.querySelector('textarea');
                if (!field) throw new Error('Missing text editor');
                await act(async () => {
                    Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')?.set?.call(field, value);
                    field.dispatchEvent(new Event('input', { bubbles: true }));
                });
            };
            if (phone) {
                await click('[aria-label="Color and thickness"]');
                expect(document.querySelectorAll('button[aria-label="Red"]')).toHaveLength(1);
                expect(document.querySelectorAll('button[aria-label^="#"]')).toHaveLength(0);
                await key('Escape');
            }
            const checkLabel = async (direction: 'ltr' | 'rtl') => {
                await key('v');
                const label = find('[data-mark] text');
                const hit = find('[stroke="transparent"] [data-mark] rect');
                const left = Number(hit.getAttribute('x'));
                expect(label.getAttribute('direction')).toBe(direction);
                expect(Number(find('tspan').getAttribute('x'))).toBe(direction === 'rtl' ? left + Number(hit.getAttribute('width')) : left);
            };
            await typeText('   ');
            await click('[aria-label="Close image preview"]');
            expect(changes.splice(0)).toEqual([false]);
            await typeText('cancel this');
            await key('Escape');
            expect(document.querySelectorAll('[data-mark]')).toHaveLength(0);
            if (!phone) {
                await typeText('123 مرحبا!');
                await show(true);
                expect(find('[data-image-viewer]').getAttribute('data-image-viewer')).toBe('phone');
                expect(document.querySelector('textarea')?.value).toBe('123 مرحبا!');
                await key('Enter');
                expect(find('tspan').textContent).toBe('123 مرحبا!');
                await checkLabel('rtl');
                await show(false);
                const remounted = find('[data-image-frame] img');
                Object.defineProperties(remounted, { naturalWidth: { value: 320 }, naturalHeight: { value: 240 } });
                await act(async () => { remounted.dispatchEvent(new Event('load')); });
                await click('[aria-label="Undo"]');
            }
            const mixed = phone ? 'مرحبا Hello!' : 'Hello مرحبا!';
            await typeText(mixed);
            await click('[data-image-annotator-toggle]');
            expect(document.querySelectorAll('textarea')).toHaveLength(0);
            expect(find('tspan').textContent).toBe(mixed);
            await click('[data-image-annotator-toggle]');
            await checkLabel(phone ? 'rtl' : 'ltr');
            await click('[aria-label="Undo"]');
            await key('r');
            await draw();
            expect(find('[data-mark] rect').getAttribute('width')).toBe('60');
            await key('v');
            expect(find('[data-mark] rect').getAttribute('fill')).toBe('none');
            expect(find('[stroke="transparent"] [data-mark]').getAttribute('stroke-width')).toBe('16');
            await draw('[data-mark]');
            expect(find('[data-grip]').getAttribute('r')).toBe('16');
            expect(find('[aria-label="Redo"] svg').hasAttribute('data-directional')).toBe(true);
            expect(document.querySelectorAll('[data-grip]').length).toBe(4);
            await key('Delete');
            expect(Boolean(document.querySelector('[data-mark]'))).toBe(false);
            await click('[aria-label="Undo"]');
            expect(find('[data-mark]')).toBeTruthy();
            await click('[aria-label="Redo"]');
            expect(Boolean(document.querySelector('[data-mark]'))).toBe(false);
            await click('[aria-label="Undo"]');
            await key('t');
            await draw();
            await key('Escape', true);
            await key('Enter', true);
            await key('ArrowRight', true);
            expect(find('textarea')).toBeTruthy();
            await key('Escape');
            expect(Boolean(document.querySelector('textarea'))).toBe(false);
            await key('Escape');
            expect(document.body.textContent).toContain('Keep editing');
            await key('Escape');
            expect(changes).toEqual([]);
            await click('[data-image-annotator-toggle]');
            if (!phone) {
                await act(async () => { useI18nStore.setState({ locale: 'ar' }); });
                await key('ArrowLeft');
            } else {
                await click('[data-image-strip] button:last-child');
            }
            const discard = [...document.querySelectorAll('button')].find(button => button.textContent === 'Discard');
            if (!discard) throw new Error('Missing discard action');
            await act(async () => { discard.click(); });
            expect(find('[data-image-title-row]').textContent).toContain('two.png');
            expect(Boolean(document.querySelector('[data-mark]'))).toBe(false);
            await click('[data-image-annotator-toggle]');
            const second = find('[data-image-frame] img:not([aria-hidden="true"])');
            if (second !== img) {
                Object.defineProperties(second, { naturalWidth: { value: 320 }, naturalHeight: { value: 240 } });
            }
            await act(async () => { second.dispatchEvent(new Event('load')); });
            await key('p');
            await draw();
            expect(find('[data-mark] path').getAttribute('d')).toContain('L90 90');
            const target = { runtimeKey: 'test', directory: '/project', sessionId: 'first' };
            const other = { ...target, sessionId: 'second' };
            const store = useInputStore.getState();
            const oldLink = '[two-annotated.png](/old.png)';
            const queue = usePendingMachineCompose.getState();
            const keyOfTarget = getChatDraftIdentityKey(target);
            const canvas = dom.window.HTMLCanvasElement.prototype;
            const overrides = [
                [canvas, 'getContext', () => ({ drawImage() {}, measureText: () => ({ width: 80 }) })],
                [canvas, 'toBlob', (done: BlobCallback) => done(new Blob(['png'], { type: 'image/png' }))],
                [globalThis, 'Image', class {
                    async decode() {
                        if (phone) {
                            store.selectAttachmentDraft(other);
                            store.setComposerAddress({ attachments: other, inline: null });
                        }
                    }
                }],
                [globalThis, 'FileReader', ImageFileReader],
            ] as const;
            const restore = overrides.map(([object, name, value]) => {
                const previous = Object.getOwnPropertyDescriptor(object, name);
                Object.defineProperty(object, name, { configurable: true, value });
                return () => previous ? Object.defineProperty(object, name, previous) : Reflect.deleteProperty(object, name);
            });
            try {
                store.selectAttachmentDraft(target);
                store.setComposerAddress({ attachments: target, inline: null });
                if (phone) {
                    writeChatDraft(target, oldLink, []);
                    await typeText('send on close');
                    await click('[aria-label="Close image preview"]');
                    expect(find('tspan').textContent).toBe('send on close');
                }
                const add = [...document.querySelectorAll('button')].find(button => button.textContent === 'Add to chat' && (!phone || button.closest('[role="dialog"]')?.textContent?.includes('Discard')));
                if (!add) throw new Error('Missing attachment button');
                await act(async () => { add.click(); });
                expect(store.getAttachedFiles(target).map(file => file.filename)).toEqual([phone ? 'two-annotated-2.png' : 'two-annotated.png']);
                expect(store.getAttachedFiles(other)).toEqual([]);
                expect(changes).toEqual([false]);
                if (phone) {
                    expect(useInputStore.getState().pendingInputText).toBeNull();
                    expect(queue.consume(keyOfTarget)).toEqual({ text: '[two-annotated-2.png]', mode: 'append' });
                    expect(attachmentsCitedIn(oldLink, store.getAttachedFiles(target))).toEqual([]);
                    expect(queue.consume(getChatDraftIdentityKey(other))).toBeUndefined();
                } else {
                    expect(store.consumePendingInputText()).toEqual({ text: '[two-annotated.png]', mode: 'append-inline' });
                    await act(async () => { add.click(); });
                    expect(useInputStore.getState().attachedFiles.map(file => file.filename)).toEqual(['two-annotated.png', 'two-annotated-2.png']);
                    expect(store.consumePendingInputText()).toEqual({ text: '[two-annotated-2.png]', mode: 'append-inline' });
                    expect(queue.consume(keyOfTarget)).toBeUndefined();
                }
            } finally {
                if (phone) clearChatDraft(target);
                queue.consume(keyOfTarget);
                useInputStore.setState(store);
                restore.forEach(reset => reset());
            }
        } finally {
            await act(async () => { root.unmount(); });
            useI18nStore.setState({ locale: 'en' });
            host.remove();
            HTMLElement.prototype.getBoundingClientRect = measure;
        }
    });
}
