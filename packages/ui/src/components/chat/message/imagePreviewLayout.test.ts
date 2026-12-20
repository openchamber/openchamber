import { describe, expect, test } from 'bun:test';

import { cardFrameBudget, getCardLayout, getImagePreviewLayout, titleRowFitsScaleControls } from './imagePreviewLayout';

const desktop = { width: 1407, height: 900 };
const phone = { width: 360, height: 844 };

describe('getImagePreviewLayout', () => {
    test('keeps a small picture at its natural size and gives the header room', () => {
        expect(getImagePreviewLayout({ width: 64, height: 64 }, desktop, false)).toEqual({
            width: 64,
            height: 64,
            columnWidth: 240,
        });
    });

    test('keeps a badge at its natural size instead of stretching it to the dialog', () => {
        expect(getImagePreviewLayout({ width: 88, height: 24 }, desktop, false)).toEqual({
            width: 88,
            height: 24,
            columnWidth: 240,
        });
    });

    test('fits a large picture inside the window without growing it', () => {
        expect(getImagePreviewLayout({ width: 2000, height: 1000 }, desktop, false)).toEqual({
            width: 1055,
            height: 528,
            columnWidth: 1055,
        });
    });

    test('keeps the header usable on a phone', () => {
        expect(getImagePreviewLayout({ width: 88, height: 24 }, phone, true)).toEqual({
            width: 88,
            height: 24,
            columnWidth: 240,
        });
    });

    test('uses the viewport box before the picture has loaded', () => {
        expect(getImagePreviewLayout(null, desktop, false)).toEqual({
            width: 1055,
            height: 675,
            columnWidth: 1055,
        });
    });
});

const chrome = { header: 32, strip: 80, safeTop: 0, safeBottom: 0 };

describe('getCardLayout', () => {
    test('the card frame ends above the thumbnail strip and the bottom safe area', () => {
        expect(cardFrameBudget(900, 80, 34)).toBe(786);
        const layout = getCardLayout({ width: 1440, height: 12000 }, { width: 1407, height: 600 }, { ...chrome, safeBottom: 34 }, true);
        expect(layout.top + chrome.header + layout.frame.height).toBeLessThanOrEqual(600 - 80 - 34 - 16);
    });

    test('a small picture keeps its natural size under a title row as wide as the full frame', () => {
        const layout = getCardLayout({ width: 64, height: 64 }, desktop, chrome, false);
        expect(layout.picture).toEqual({ width: 64, height: 64 });
        expect(layout.frame).toEqual({ width: 64, height: 64 });
        expect(layout.columnWidth).toBe(1055);
    });

    test('zooming keeps the title row where it was and grows the frame down to the strip', () => {
        const fit = getCardLayout({ width: 64, height: 64 }, desktop, chrome, false);
        const zoomed = getCardLayout({ width: 64, height: 64 }, desktop, chrome, true);
        expect(zoomed.top).toBe(fit.top);
        expect(zoomed.frame.width).toBe(1055);
        expect(zoomed.top + chrome.header + zoomed.frame.height).toBe(900 - 80 - 16);
    });

    test('a picture that already fills the frame height keeps its frame height when zoomed', () => {
        const fit = getCardLayout({ width: 1440, height: 12000 }, desktop, chrome, false);
        const zoomed = getCardLayout({ width: 1440, height: 12000 }, desktop, chrome, true);
        expect(zoomed.frame.height).toBe(fit.picture.height);
        expect(zoomed.top).toBe(fit.top);
    });

    test('a tablet gets three quarters of the window, as a computer does', () => {
        const tablet = { width: 820, height: 1180 };
        const layout = getCardLayout({ width: 2880, height: 1800 }, tablet, chrome, false);
        expect(layout.picture.width).toBe(615);
    });
});

describe('titleRowFitsScaleControls', () => {
    test('a wide card shows the percent and Fit, a 300 px VS Code panel hides them', () => {
        expect(titleRowFitsScaleControls(1055, 1)).toBe(true);
        expect(titleRowFitsScaleControls(225, 1)).toBe(false);
        expect(titleRowFitsScaleControls(225, 0)).toBe(false);
    });
});
