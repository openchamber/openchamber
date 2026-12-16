import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { RuntimeAPIs } from '@/lib/api/types';

const page = new Window({ url: 'https://openchamber.test/' });
const saved = { window: globalThis.window, navigator: globalThis.navigator, File: globalThis.File };
Object.assign(globalThis, { window: page, navigator: page.navigator, File: page.File });

const { pictureActionPlan, pictureDisplayName, savedPictureName } = await import('./pictureActions');

type NativeWindow = typeof page & { Capacitor?: unknown; ocPictureSave?: unknown };
// SAFETY: the shells add these two globals to the window; the test adds and removes them itself.
const nativeWindow = page as NativeWindow;
// SAFETY: the test controls the navigator it hands to the module and only adds the one method under test.
const testNavigator = page.navigator as typeof page.navigator & { canShare?: (data: { files: File[] }) => boolean };

afterEach(() => {
    delete nativeWindow.Capacitor;
    delete nativeWindow.ocPictureSave;
    delete testNavigator.canShare;
    registerRuntimeAPIs(null);
});

describe('which picture actions the viewer offers', () => {
    test('a computer downloads through the browser and offers no Share', () => {
        testNavigator.canShare = () => true;
        expect(pictureActionPlan({ handheld: false, svg: false })).toEqual({ download: 'link', share: null });
    });

    test('a phone or tablet browser downloads and shares files when the browser can', () => {
        testNavigator.canShare = () => true;
        expect(pictureActionPlan({ handheld: true, svg: false })).toEqual({ download: 'link', share: 'web' });
        testNavigator.canShare = () => false;
        expect(pictureActionPlan({ handheld: true, svg: false })).toEqual({ download: 'link', share: null });
    });

    test('the iOS app saves to Photos and shares; without the plugin it only shares; an SVG is never saved', () => {
        nativeWindow.Capacitor = { getPlatform: () => 'ios', isNativePlatform: () => true, isPluginAvailable: (name: string) => name === 'PictureSave' };
        expect(pictureActionPlan({ handheld: true, svg: false })).toEqual({ download: 'device', share: 'native' });
        expect(pictureActionPlan({ handheld: true, svg: true })).toEqual({ download: null, share: 'native' });
        nativeWindow.Capacitor = { getPlatform: () => 'ios', isNativePlatform: () => true, isPluginAvailable: () => false };
        expect(pictureActionPlan({ handheld: true, svg: false })).toEqual({ download: null, share: 'native' });
    });

    test('the Android app saves to the Gallery only when its main-frame channel exists', () => {
        nativeWindow.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true };
        expect(pictureActionPlan({ handheld: true, svg: false })).toEqual({ download: null, share: 'native' });
        nativeWindow.ocPictureSave = { postMessage: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined };
        expect(pictureActionPlan({ handheld: true, svg: false })).toEqual({ download: 'device', share: 'native' });
    });

    test('VS Code offers neither', () => {
        // SAFETY: only `runtime.isVSCode` is read by the code under test.
        registerRuntimeAPIs({ runtime: { platform: 'vscode', isDesktop: false, isVSCode: true } } as RuntimeAPIs);
        testNavigator.canShare = () => true;
        expect(pictureActionPlan({ handheld: true, svg: false })).toEqual({ download: null, share: null });
    });
});

describe('how a picture is named', () => {
    test('a name loses bidi overrides and control characters, and a long one is cut', () => {
        expect(pictureDisplayName('invoice\u202Efdp.exe')).toBe('invoicefdp.exe');
        expect(pictureDisplayName('a\u0000b\u200Fc.png')).toBe('abc.png');
        expect(pictureDisplayName(`${'x'.repeat(200)}.png`)?.length).toBe(120);
    });

    test('a missing name or an address is no name, so the viewer says "Image N"', () => {
        expect(pictureDisplayName(undefined)).toBeNull();
        expect(pictureDisplayName('  ')).toBeNull();
        expect(pictureDisplayName('https://example.com/a.png?token=secret')).toBeNull();
        expect(pictureDisplayName('data:image/png;base64,AAAA')).toBeNull();
        expect(pictureDisplayName('notes: draft.png')).toBe('notes: draft.png');
    });

    test('a saved picture keeps its cleaned name and gains an extension from its type', () => {
        expect(savedPictureName('folder/diagram', 'image/png')).toBe('diagram.png');
        expect(savedPictureName('photo\u202E.jpg', 'image/jpeg')).toBe('photo.jpg');
        expect(savedPictureName(undefined, 'image/webp')).toBe('image.webp');
        expect(savedPictureName(undefined, 'image/avif')).toBe('image.avif');
    });
});

afterAll(() => {
    Object.assign(globalThis, saved);
});
