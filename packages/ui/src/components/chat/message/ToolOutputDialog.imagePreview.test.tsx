import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { installDom } from '../engine/native/testing/dom';

const dom = installDom();
dom.window.happyDOM.setViewport({ width: 1407, height: 900 });
const { I18nProvider } = await import('@/lib/i18n');
const { default: ToolOutputDialog } = await import('./ToolOutputDialog');
const { savedImageName } = await import('./imagePreviewSource');
const { KeepAlive } = await import('@/components/ui/KeepAlive');
const { useUIStore } = await import('@/stores/useUIStore');

afterAll(() => dom.restore());

const badge = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGfQAAAAASUVORK5CYII=';
const wideA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAQAAAD415z0AAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const wideB = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAQAAABeK7cBAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const touchEvent = (type: string, touches: Array<{ clientX: number; clientY: number }>, changedTouches = touches) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', { value: touches });
    Object.defineProperty(event, 'changedTouches', { value: changedTouches });
    return event;
};

test('desktop keeps a small image at natural size, dismisses on side margins, and double-click zooms a wide image to actual size', async () => {
    dom.window.happyDOM.setViewport({ width: 1407, height: 900 });
    const openChanges: boolean[] = [];
    const onOpenChange = (open: boolean) => { openChanges.push(open); };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const popup = { open: true, title: 'build-passing.png', content: '', image: { url: badge, filename: 'build-passing.png', mimeType: 'image/png' } };

    try {
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={popup} onOpenChange={onOpenChange} isMobile={false} />
                </I18nProvider>,
            );
        });

        const img = document.querySelector('body img');
        if (!img) throw new Error('Missing preview image');
        Object.defineProperty(img, 'naturalWidth', { value: 88, configurable: true });
        Object.defineProperty(img, 'naturalHeight', { value: 24, configurable: true });
        await act(async () => { img.dispatchEvent(new Event('load')); });

        const viewport = document.querySelector('[data-image-preview-viewport]');
        const column = viewport?.parentElement;
        const header = column?.firstElementChild;
        if (!(viewport instanceof HTMLElement) || !(column instanceof HTMLElement) || !(header instanceof HTMLElement)) {
            throw new Error('Missing preview layout');
        }

        expect(viewport.style.width).toBe('88px');
        expect(viewport.style.height).toBe('24px');
        expect(column.style.width).toBe('240px');
        expect(header.querySelectorAll('button')).toHaveLength(2);
        expect(column.classList.contains('pointer-events-none')).toBe(true);
        expect([...column.classList].some((name) => /^gap(-|$)/.test(name))).toBe(false);
        expect(header.classList.contains('pointer-events-auto')).toBe(true);
        expect(header.classList.contains('pb-2')).toBe(true);
        expect(viewport.classList.contains('pointer-events-auto')).toBe(true);

        await act(async () => { header.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
        expect(openChanges).toEqual([]);

        const backdrop = document.querySelector('.oc-glass-backdrop');
        if (!(backdrop instanceof HTMLElement)) throw new Error('Missing backdrop');
        await act(async () => { backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
        expect(openChanges).toEqual([false]);

        // Wide image: fitted to 75% at rest, double-click expands to 100% actual size, Fit restores lightbox.
        const widePopup = { open: true, title: 'wide.png', content: '', image: { url: wideA, filename: 'wide.png', mimeType: 'image/png' } };
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={widePopup} onOpenChange={onOpenChange} isMobile={false} />
                </I18nProvider>,
            );
        });
        const wideImg = document.querySelector('body img');
        if (!wideImg) throw new Error('Missing wide preview image');
        Object.defineProperty(wideImg, 'naturalWidth', { value: 2400, configurable: true });
        Object.defineProperty(wideImg, 'naturalHeight', { value: 1200, configurable: true });
        await act(async () => { wideImg.dispatchEvent(new Event('load')); });

        const wideViewport = document.querySelector('[data-image-preview-viewport]');
        if (!(wideViewport instanceof HTMLElement)) throw new Error('Missing wide viewport');
        expect(wideViewport.style.width).toBe('1055px');
        expect(wideViewport.style.height).toBe('528px');

        await act(async () => {
            wideViewport.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 700, clientY: 450 }));
        });
        const zoomedBox = wideImg.parentElement;
        expect(zoomedBox?.style.width).toBe('2400px');
        expect(zoomedBox?.style.height).toBe('1200px');
        expect(document.querySelector('[aria-label="Show the image at its actual size"]')?.textContent).toBe('100%');

        const fitButton = document.querySelector<HTMLButtonElement>('[aria-label="Fit the image to the panel"]');
        if (!fitButton) throw new Error('Missing Fit button');
        await act(async () => { fitButton.click(); });
        expect(wideViewport.style.width).toBe('1055px');
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('phone opens full screen, preserves small natural size, and supports double-tap and pinch zoom', async () => {
    dom.window.happyDOM.setViewport({ width: 360, height: 844 });
    const openChanges: boolean[] = [];
    const onOpenChange = (open: boolean) => { openChanges.push(open); };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const galleryPopup = {
        open: true,
        title: 'shot-1.png',
        content: '',
        image: {
            url: wideA,
            filename: 'shot-1.png',
            mimeType: 'image/png',
            index: 0,
            gallery: [
                { url: wideA, filename: 'shot-1.png', mimeType: 'image/png' },
                { url: wideB, filename: 'shot-2.png', mimeType: 'image/png' },
            ],
        },
    };

    try {
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={galleryPopup} onOpenChange={onOpenChange} isMobile />
                </I18nProvider>,
            );
        });

        expect(document.querySelector('[data-image-preview-mobile]')).not.toBeNull();
        expect(document.querySelector('.oc-glass-backdrop')).toBeNull();

        const img = document.querySelector('body img');
        if (!img) throw new Error('Missing mobile preview image');
        Object.defineProperty(img, 'naturalWidth', { value: 2400, configurable: true });
        Object.defineProperty(img, 'naturalHeight', { value: 1200, configurable: true });
        await act(async () => { img.dispatchEvent(new Event('load')); });

        const box = img.parentElement;
        const viewport = document.querySelector<HTMLElement>('[data-image-preview-viewport]');
        if (!(box instanceof HTMLElement) || !viewport) throw new Error('Missing mobile layout');

        // Wide screenshot fills the full 360 px phone width at fit.
        expect(box.style.width).toBe('360px');
        expect(box.style.height).toBe('180px');
        expect(document.querySelector('[aria-label="Next image"]')).not.toBeNull();

        // Double-tap zooms straight to 100% actual size and hides gallery arrows.
        await act(async () => {
            viewport.dispatchEvent(touchEvent('touchstart', [{ clientX: 180, clientY: 400 }]));
            viewport.dispatchEvent(touchEvent('touchend', [], [{ clientX: 180, clientY: 400 }]));
            viewport.dispatchEvent(touchEvent('touchstart', [{ clientX: 180, clientY: 400 }]));
            viewport.dispatchEvent(touchEvent('touchend', [], [{ clientX: 180, clientY: 400 }]));
        });
        expect(box.style.width).toBe('2400px');
        expect(box.style.height).toBe('1200px');
        expect(document.querySelector('[aria-label="Next image"]')).toBeNull();

        // Second double-tap returns to fit and restores gallery arrows.
        await act(async () => {
            viewport.dispatchEvent(touchEvent('touchstart', [{ clientX: 180, clientY: 400 }]));
            viewport.dispatchEvent(touchEvent('touchend', [], [{ clientX: 180, clientY: 400 }]));
            viewport.dispatchEvent(touchEvent('touchstart', [{ clientX: 180, clientY: 400 }]));
            viewport.dispatchEvent(touchEvent('touchend', [], [{ clientX: 180, clientY: 400 }]));
        });
        expect(box.style.width).toBe('360px');
        expect(document.querySelector('[aria-label="Next image"]')).not.toBeNull();

        // Two-finger pinch out scales proportionally from fit.
        await act(async () => {
            viewport.dispatchEvent(touchEvent('touchstart', [{ clientX: 150, clientY: 400 }, { clientX: 210, clientY: 400 }]));
            viewport.dispatchEvent(touchEvent('touchmove', [{ clientX: 90, clientY: 400 }, { clientX: 270, clientY: 400 }]));
            viewport.dispatchEvent(touchEvent('touchend', []));
        });
        expect(Number.parseInt(box.style.width, 10)).toBe(1080);

        // Stepping to a small badge keeps natural size (never upscales).
        const smallPopup = { open: true, title: 'badge.png', content: '', image: { url: badge, filename: 'badge.png', mimeType: 'image/png' } };
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={smallPopup} onOpenChange={onOpenChange} isMobile />
                </I18nProvider>,
            );
        });
        const badgeImg = document.querySelector('body img');
        if (!badgeImg) throw new Error('Missing small image');
        Object.defineProperty(badgeImg, 'naturalWidth', { value: 88, configurable: true });
        Object.defineProperty(badgeImg, 'naturalHeight', { value: 24, configurable: true });
        await act(async () => { badgeImg.dispatchEvent(new Event('load')); });
        expect(badgeImg.parentElement?.style.width).toBe('88px');
        expect(badgeImg.parentElement?.style.height).toBe('24px');

        const closeButton = document.querySelector<HTMLButtonElement>('[aria-label="Close image preview"]');
        if (!closeButton) throw new Error('Missing close button');
        await act(async () => { closeButton.click(); });
        expect(openChanges).toEqual([false]);
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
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

    try {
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
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('savedImageName only keeps an extension that matches the blob image MIME type', () => {
    const png = new Blob(['png'], { type: 'image/png' });
    const jpg = new Blob(['jpg'], { type: 'image/jpeg' });
    const legacyJpg = new Blob(['jpg'], { type: 'image/jpg' });
    const bmp = new Blob(['bmp'], { type: 'image/bmp' });
    const jxl = new Blob(['jxl'], { type: 'image/jxl' });
    const unknownMime = new Blob(['bytes'], { type: 'image/x-custom' });
    const emptyMime = new Blob(['bytes']);
    const svg = new Blob(['<svg/>'], { type: 'image/svg+xml' });

    expect(savedImageName('report.html', png)).toBe('report.html.png');
    expect(savedImageName('chart.svg', png)).toBe('chart.svg.png');
    expect(savedImageName('Release v2.10', png)).toBe('Release v2.10.png');
    expect(savedImageName('dashboard.png', png)).toBe('dashboard.png');
    expect(savedImageName('photo.JPEG', jpg)).toBe('photo.JPEG');
    expect(savedImageName('photo.jpg', legacyJpg)).toBe('photo.jpg');
    expect(savedImageName('drawing.bmp', bmp)).toBe('drawing.bmp');
    expect(savedImageName('scan', bmp)).toBe('scan.bmp');
    expect(savedImageName('photo.jxl', jxl)).toBe('photo.jxl');
    expect(savedImageName('photo.jxl', emptyMime)).toBe('photo.jxl');
    expect(savedImageName('mystery.raw', unknownMime)).toBe('mystery.raw.bin');
    expect(savedImageName('report.html', unknownMime)).toBe('report.html.bin');
    expect(savedImageName('icon.svg', svg)).toBe('icon.svg');
});

test('small smooth Ctrl+wheel zoom-in steps leave fit, and closing keeps zoom and gallery item during fade-out', async () => {
    dom.window.happyDOM.setViewport({ width: 1407, height: 900 });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const makePopup = (open: boolean) => ({
        open,
        title: 'shot-1.png',
        content: '',
        image: {
            url: wideA,
            filename: 'shot-1.png',
            mimeType: 'image/png',
            index: 0,
            gallery: [
                { url: wideA, filename: 'shot-1.png', mimeType: 'image/png' },
                { url: wideB, filename: 'shot-2.png', mimeType: 'image/png' },
            ],
        },
    });

    try {
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={makePopup(true)} onOpenChange={() => {}} isMobile={false} />
                </I18nProvider>,
            );
        });

        const imgA = document.querySelector('body img');
        if (!imgA) throw new Error('Missing image A');
        Object.defineProperty(imgA, 'naturalWidth', { value: 2400, configurable: true });
        Object.defineProperty(imgA, 'naturalHeight', { value: 1200, configurable: true });
        await act(async () => { imgA.dispatchEvent(new Event('load')); });

        // Step to gallery item #2, then zoom in with a tiny trackpad wheel delta (-0.5 -> factor ~1.005).
        const nextBtn = document.querySelector<HTMLButtonElement>('[aria-label="Next image"]');
        if (!nextBtn) throw new Error('Missing Next button');
        await act(async () => { nextBtn.click(); });
        const imgB = document.querySelector('body img');
        if (!imgB) throw new Error('Missing image B');
        Object.defineProperty(imgB, 'naturalWidth', { value: 2400, configurable: true });
        Object.defineProperty(imgB, 'naturalHeight', { value: 1200, configurable: true });
        await act(async () => { imgB.dispatchEvent(new Event('load')); });

        const viewport = document.querySelector<HTMLElement>('[data-image-preview-viewport]');
        if (!viewport) throw new Error('Missing viewport');
        await act(async () => {
            const wheel = new Event('wheel', { bubbles: true, cancelable: true });
            Object.defineProperty(wheel, 'ctrlKey', { value: true });
            Object.defineProperty(wheel, 'deltaY', { value: -0.5 });
            Object.defineProperty(wheel, 'deltaMode', { value: 0 });
            Object.defineProperty(wheel, 'clientX', { value: 700 });
            Object.defineProperty(wheel, 'clientY', { value: 450 });
            viewport.dispatchEvent(wheel);
        });
        expect(document.querySelector('[aria-label="Fit the image to the panel"]')).not.toBeNull();
        expect(document.querySelector('[title="shot-2.png"]')).not.toBeNull();

        // Start closing (open: false): zoomed state and shot-2 must stay visible during the exit fade.
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={makePopup(false)} onOpenChange={() => {}} isMobile={false} />
                </I18nProvider>,
            );
        });
        expect(document.querySelector('[aria-label="Fit the image to the panel"]')).not.toBeNull();
        expect(document.querySelector('[title="shot-2.png"]')).not.toBeNull();

        // Reopening resets back to fit and shot-1.
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog popup={makePopup(true)} onOpenChange={() => {}} isMobile={false} />
                </I18nProvider>,
            );
        });
        expect(document.querySelector('[aria-label="Fit the image to the panel"]')).toBeNull();
        expect(document.querySelector('[title="shot-1.png"]')).not.toBeNull();
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('mobile viewer uses touch-action: none, prevents default on 2-finger pinch, pans with one finger while zoomed, and recovers pinch in touchmove', async () => {
    dom.window.happyDOM.setViewport({ width: 412, height: 915 });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    const makeTouchEvent = (type: string, touches: Array<{ clientX: number; clientY: number }>) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: touches });
        Object.defineProperty(event, 'changedTouches', { value: touches });
        return event;
    };

    try {
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog
                        popup={{
                            open: true,
                            title: 'wide.png',
                            content: '',
                            image: { url: wideA, filename: 'wide.png', mimeType: 'image/png' },
                        }}
                        onOpenChange={() => {}}
                        isMobile
                    />
                </I18nProvider>,
            );
        });

        const img = document.querySelector<HTMLImageElement>('body img');
        const viewport = document.querySelector<HTMLElement>('[data-image-preview-viewport]');
        if (!img || !viewport) throw new Error('Missing mobile preview elements');
        expect(viewport.style.touchAction).toBe('none');
        Object.defineProperty(img, 'naturalWidth', { value: 2400, configurable: true });
        Object.defineProperty(img, 'naturalHeight', { value: 1200, configurable: true });
        await act(async () => { img.dispatchEvent(new Event('load')); });

        // Staggered 1-finger move followed by 2-finger pinch start must preventDefault and zoom.
        const secondFingerStart = makeTouchEvent('touchstart', [
            { clientX: 160, clientY: 450 },
            { clientX: 260, clientY: 450 },
        ]);
        await act(async () => {
            viewport.dispatchEvent(makeTouchEvent('touchstart', [{ clientX: 180, clientY: 450 }]));
            viewport.dispatchEvent(makeTouchEvent('touchmove', [{ clientX: 160, clientY: 450 }]));
            viewport.dispatchEvent(secondFingerStart);
            viewport.dispatchEvent(makeTouchEvent('touchmove', [
                { clientX: 60, clientY: 450 },
                { clientX: 360, clientY: 450 },
            ]));
        });
        expect(secondFingerStart.defaultPrevented).toBe(true);
        const zoomedBox = img.parentElement;
        if (!(zoomedBox instanceof HTMLElement)) throw new Error('Missing image wrapper');
        expect(Number.parseInt(zoomedBox.style.width, 10)).toBeGreaterThan(1000);

        // Lifting one finger hands off cleanly to 1-finger panning without losing scroll.
        viewport.scrollLeft = 200;
        viewport.scrollTop = 100;
        await act(async () => {
            viewport.dispatchEvent(makeTouchEvent('touchend', [{ clientX: 200, clientY: 400 }]));
            viewport.dispatchEvent(makeTouchEvent('touchmove', [{ clientX: 140, clientY: 360 }]));
        });
        expect(viewport.scrollLeft).toBe(260);
        expect(viewport.scrollTop).toBe(140);

        // If 2-finger touchmove arrives without an earlier 2-finger touchstart, lazy pinch init recovers.
        await act(async () => {
            viewport.dispatchEvent(makeTouchEvent('touchcancel', []));
            viewport.dispatchEvent(makeTouchEvent('touchmove', [
                { clientX: 150, clientY: 400 },
                { clientX: 250, clientY: 400 },
            ]));
            viewport.dispatchEvent(makeTouchEvent('touchmove', [
                { clientX: 100, clientY: 400 },
                { clientX: 300, clientY: 400 },
            ]));
        });
        expect(Number.parseInt(zoomedBox.style.width, 10)).toBeGreaterThan(2000);
    } finally {
        await act(async () => { root.unmount(); });
        host.remove();
    }
});

test('desktop viewer keeps backdrop mounted during multi-step margin pinch, sets oc-dialog-open and app-region-no-drag, traps Tab, and falls back to popup title on untitled gallery items', async () => {
    dom.window.happyDOM.setViewport({ width: 915, height: 412 });
    const host = document.createElement('div');
    const outsideButton = document.createElement('button');
    outsideButton.textContent = 'Outside';
    document.body.append(outsideButton, host);
    const root = createRoot(host);

    const makeTouchEvent = (type: string, touches: Array<{ clientX: number; clientY: number }>) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: touches });
        Object.defineProperty(event, 'changedTouches', { value: touches });
        return event;
    };

    try {
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ToolOutputDialog
                        popup={{
                            open: true,
                            title: 'Page fallback title',
                            content: '',
                            image: {
                                url: wideA,
                                filename: 'first-shot.png',
                                index: 0,
                                gallery: [
                                    { url: wideA, filename: 'first-shot.png' },
                                    { url: wideB },
                                ],
                            },
                        }}
                        onOpenChange={() => {}}
                        isMobile={false}
                    />
                </I18nProvider>,
            );
        });

        expect(document.documentElement.classList.contains('oc-dialog-open')).toBe(true);
        const overlayRoot = document.querySelector<HTMLElement>('.app-region-no-drag.fixed.inset-0');
        expect(overlayRoot).not.toBeNull();

        const img = document.querySelector<HTMLImageElement>('body img');
        const backdrop = document.querySelector<HTMLElement>('.oc-glass-backdrop');
        if (!img || !backdrop) throw new Error('Missing desktop preview elements');
        Object.defineProperty(img, 'naturalWidth', { value: 2400, configurable: true });
        Object.defineProperty(img, 'naturalHeight', { value: 1200, configurable: true });
        await act(async () => { img.dispatchEvent(new Event('load')); });

        // Step to the untitled second gallery item with ArrowRight: header falls back to popup.title.
        expect(document.querySelector('[title="first-shot.png"]')).not.toBeNull();
        await act(async () => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        });
        expect(document.querySelector('[title="Page fallback title"]')).not.toBeNull();

        const img2 = document.querySelector<HTMLImageElement>('body img');
        if (!img2) throw new Error('Missing second image');
        Object.defineProperty(img2, 'naturalWidth', { value: 2400, configurable: true });
        Object.defineProperty(img2, 'naturalHeight', { value: 1200, configurable: true });
        await act(async () => { img2.dispatchEvent(new Event('load')); });

        // Multi-step pinch starting on the backdrop: backdrop stays connected so further spreads keep growing.
        await act(async () => {
            backdrop.dispatchEvent(makeTouchEvent('touchstart', [
                { clientX: 100, clientY: 200 },
                { clientX: 800, clientY: 200 },
            ]));
            backdrop.dispatchEvent(makeTouchEvent('touchmove', [
                { clientX: 80, clientY: 200 },
                { clientX: 820, clientY: 200 },
            ]));
        });
        expect(backdrop.isConnected).toBe(true);
        const box = img2.parentElement;
        if (!(box instanceof HTMLElement)) throw new Error('Missing zoomed box');
        const widthAfterFirstSpread = Number.parseInt(box.style.width, 10);
        await act(async () => {
            backdrop.dispatchEvent(makeTouchEvent('touchmove', [
                { clientX: 10, clientY: 200 },
                { clientX: 890, clientY: 200 },
            ]));
        });
        expect(Number.parseInt(box.style.width, 10)).toBeGreaterThan(widthAfterFirstSpread);

        // Tab cycling stays strictly inside the viewer and never reaches outsideButton.
        for (let i = 0; i < 12; i += 1) {
            await act(async () => {
                window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
            });
            expect(overlayRoot?.contains(document.activeElement)).toBe(true);
        }
        expect(document.activeElement).not.toBe(outsideButton);
    } finally {
        await act(async () => { root.unmount(); });
        outsideButton.remove();
        host.remove();
        expect(document.documentElement.classList.contains('oc-dialog-open')).toBe(false);
    }
});
