import { describe, expect, test } from 'bun:test';

import {
    actualSizeView,
    classifyDrag,
    clampOffset,
    clampScale,
    dismissProgress,
    doubleTapView,
    fitScale,
    fitView,
    isAtFit,
    frameCenterPoint,
    normalizeView,
    reanchorView,
    releaseDrag,
    resistScale,
    resizeView,
    stepIndex,
    stepScale,
    zoomAround,
    zoomRange,
    type ImageView,
    type Point,
} from './imageViewerMath';

const screenshot = { width: 2880, height: 1800 };
const fullPage = { width: 1440, height: 12000 };
const icon = { width: 64, height: 64 };
const phone = { width: 390, height: 844 };
const card = { width: 1055, height: 675 };

const pictureAt = (view: ImageView, frameFocal: Point): Point => ({
    x: (frameFocal.x - view.x) / view.scale,
    y: (frameFocal.y - view.y) / view.scale,
});

describe('fitting a picture into the frame', () => {
    test('contains a large picture and never grows a small one', () => {
        expect(fitScale(screenshot, card)).toBeCloseTo(0.366, 3);
        expect(fitScale(fullPage, phone)).toBeCloseTo(844 / 12000, 6);
        expect(fitScale(icon, card)).toBe(1);
        expect(fitScale({ width: 0, height: 0 }, card)).toBe(1);
    });

    test('zooms from fit to eight times fit, or to actual size when that is larger', () => {
        expect(zoomRange(0.5)).toEqual({ min: 0.5, max: 4 });
        expect(zoomRange(1)).toEqual({ min: 1, max: 8 });
        expect(zoomRange(0.05)).toEqual({ min: 0.05, max: 1 });
    });

    test('a picture counts as fitted within one percent of fit, and Fit centres it', () => {
        expect(isAtFit(0.5, 0.5)).toBe(true);
        expect(isAtFit(0.504, 0.5)).toBe(true);
        expect(isAtFit(0.51, 0.5)).toBe(false);
        expect(fitView(screenshot, card)).toEqual({ scale: fitScale(screenshot, card), x: 0, y: 0 });
        expect(clampScale(0.1, zoomRange(0.5))).toBe(0.5);
        expect(clampScale(5, zoomRange(0.5))).toBe(4);
    });

    test('a fitted picture stays between the phone bars and safe areas, centered in the space they leave', () => {
        const insets = { top: 90, right: 0, bottom: 84, left: 0 };
        const fitted = fitView(fullPage, phone, insets);
        expect(fitted.scale).toBeCloseTo((phone.height - insets.top - insets.bottom) / fullPage.height, 9);
        expect(phone.height / 2 + fitted.y - (fullPage.height * fitted.scale) / 2).toBeCloseTo(insets.top, 9);
        expect(phone.height / 2 + fitted.y + (fullPage.height * fitted.scale) / 2).toBeCloseTo(phone.height - insets.bottom, 9);
        const wide = fitView(screenshot, phone, insets);
        expect(wide.scale).toBeCloseTo(phone.width / screenshot.width, 9);
        expect(phone.height / 2 + wide.y).toBeCloseTo(insets.top + (phone.height - insets.top - insets.bottom) / 2, 9);
    });

    test('resists a pinch below fit and stops at the top of the range', () => {
        const range = zoomRange(0.5);
        const below = resistScale(0.25, range);
        expect(below).toBeGreaterThan(0.25);
        expect(below).toBeLessThan(0.5);
        expect(resistScale(0.4, range)).toBeGreaterThan(below);
        expect(resistScale(0.75, range)).toBe(0.75);
        expect(resistScale(9, range)).toBe(4);
    });
});

describe('keeping the picture in the frame', () => {
    test('a zoomed picture pans to each edge and no further', () => {
        const view = { scale: 1, x: 5000, y: -5000 };
        const clamped = clampOffset(view, screenshot, card);
        expect(clamped.x).toBe((2880 - 1055) / 2);
        expect(clamped.y).toBe(-(1800 - 675) / 2);
    });

    test('a picture smaller than the frame stays where it was zoomed, inside the frame', () => {
        expect(clampOffset({ scale: 1, x: 40, y: -40 }, icon, card)).toEqual({ scale: 1, x: 40, y: -40 });
        expect(clampOffset({ scale: 1, x: 5000, y: -5000 }, icon, card)).toEqual({ scale: 1, x: (1055 - 64) / 2, y: -(675 - 64) / 2 });
    });

    test('a picture under the phone bar and strip pans far enough to clear both', () => {
        const insets = { top: 56, right: 0, bottom: 72, left: 0 };
        const view = { scale: 0.5, x: 0, y: 0 };
        const height = fullPage.height * 0.5;
        const top = clampOffset({ ...view, y: 1e6 }, fullPage, phone, insets);
        expect(phone.height / 2 + top.y - height / 2).toBe(56);
        const bottom = clampOffset({ ...view, y: -1e6 }, fullPage, phone, insets);
        expect(phone.height / 2 + bottom.y + height / 2).toBe(phone.height - 72);
    });

    test('a fitted picture that fits beside the bar moves clear of it and stays put otherwise', () => {
        const insets = { top: 56, right: 0, bottom: 72, left: 0 };
        const tall = { width: 300, height: 800 };
        const range = [clampOffset({ scale: 1, x: 0, y: -1e6 }, tall, phone, insets).y, clampOffset({ scale: 1, x: 0, y: 1e6 }, tall, phone, insets).y];
        expect(range[0]).toBeLessThanOrEqual(0);
        expect(range[1]).toBeGreaterThanOrEqual(0);
        const small = clampOffset({ scale: 1, x: 0, y: 1e6 }, { width: 300, height: 200 }, phone, insets);
        expect(phone.height / 2 + small.y + 100).toBe(phone.height - 72);
    });

    test('a zoomed picture in the card pans its side edges clear of the round arrows', () => {
        const arrows = { top: 0, right: 64, bottom: 0, left: 64 };
        const view = { scale: 1, x: 1e6, y: 0 };
        const start = clampOffset(view, screenshot, card, arrows);
        expect(card.width / 2 + start.x - screenshot.width / 2).toBe(64);
        const end = clampOffset({ ...view, x: -1e6 }, screenshot, card, arrows);
        expect(card.width / 2 + end.x + screenshot.width / 2).toBe(card.width - 64);
    });
});

describe('zooming around a point', () => {
    test('the point under the fingers stays under them', () => {
        const view = { scale: 0.4, x: 30, y: -20 };
        const focal = { x: 120, y: -80 };
        const before = pictureAt(view, focal);
        const zoomed = zoomAround(view, 1.3, focal);
        const after = pictureAt(zoomed, focal);
        expect(after.x).toBeCloseTo(before.x, 9);
        expect(after.y).toBeCloseTo(before.y, 9);
    });

    test('a client point reads relative to the frame centre', () => {
        expect(frameCenterPoint({ x: 600, y: 500 }, { left: 100, top: 100, width: 800, height: 600 })).toEqual({ x: 100, y: 100 });
    });

    test('the picture stays where it was on screen when the card grows to the full frame', () => {
        const view = { scale: 1, x: 0, y: 0 };
        const fitted = { left: 671, top: 418, width: 64, height: 64 };
        const grown = { left: 176, top: 418, width: 1055, height: 400 };
        const moved = reanchorView(view, fitted, grown);
        expect(grown.left + grown.width / 2 + moved.x).toBe(fitted.left + fitted.width / 2);
        expect(grown.top + grown.height / 2 + moved.y).toBe(fitted.top + fitted.height / 2);
    });

    test('a double tap goes from fit to three times fit at the pointer, and back to fit', () => {
        const fit = fitScale(screenshot, card);
        const focal = { x: -300, y: -200 };
        const zoomed = doubleTapView({ scale: fit, x: 0, y: 0 }, screenshot, card, focal);
        expect(zoomed.scale).toBeCloseTo(fit * 3, 9);
        const before = pictureAt({ scale: fit, x: 0, y: 0 }, focal);
        const after = pictureAt(zoomed, focal);
        expect(after.x).toBeCloseTo(before.x, 9);
        expect(after.y).toBeCloseTo(before.y, 9);
        expect(doubleTapView(zoomed, screenshot, card, focal)).toEqual({ scale: fit, x: 0, y: 0 });
    });

    test('1:1 shows the picture at actual size from its top-left corner, below the bar', () => {
        const insets = { top: 56, right: 0, bottom: 72, left: 0 };
        const view = actualSizeView(screenshot, phone, insets);
        expect(view.scale).toBe(1);
        expect(phone.width / 2 + view.x - screenshot.width / 2).toBe(0);
        expect(phone.height / 2 + view.y - screenshot.height / 2).toBe(56);
        expect(actualSizeView(icon, phone)).toEqual({ scale: 1, x: 0, y: 0 });
    });

    test('the zoom buttons step through the range and stop at its ends', () => {
        const range = zoomRange(0.37);
        expect(stepScale(0.37, 1, range)).toBe(0.5);
        expect(stepScale(0.5, -1, range)).toBe(0.37);
        expect(stepScale(0.37, -1, range)).toBe(0.37);
        expect(stepScale(2.5, 1, range)).toBeCloseTo(2.96, 9);
        expect(stepScale(2.96, 1, range)).toBeCloseTo(2.96, 9);
    });

    test('a zoom that falls below the newly available fit normalizes to fit while a real zoom keeps its scale and pan bounds', () => {
        const natural = { width: 1000, height: 4000 };
        const shownInsets = { top: 90, right: 0, bottom: 84, left: 0 };
        const oldFit = fitView(natural, phone, shownInsets).scale;
        const newFit = fitView(natural, phone).scale;
        expect(oldFit).toBeCloseTo(0.1675, 4);
        expect(newFit).toBeCloseTo(0.211, 3);
        expect(normalizeView({ scale: 0.184, x: 0, y: 3 }, natural, phone)).toBeNull();
        expect(normalizeView(null, natural, phone, shownInsets)).toBeNull();
        const zoomed = { scale: 0.5, x: 1e6, y: 1e6 };
        const kept = normalizeView(zoomed, natural, phone, shownInsets);
        expect(kept?.scale).toBe(0.5);
        expect(phone.height / 2 + (kept?.y ?? 0) - (natural.height * 0.5) / 2).toBeCloseTo(shownInsets.top, 9);
        const hidden = normalizeView(zoomed, natural, phone);
        expect(hidden?.scale).toBe(0.5);
        expect(phone.height / 2 + (hidden?.y ?? 0) - (natural.height * 0.5) / 2).toBeCloseTo(0, 9);
        const tooLarge = normalizeView({ scale: 1.5, x: 90, y: 60 }, natural, phone, shownInsets);
        expect(tooLarge?.scale).toBeCloseTo(1.34, 9);
        expect(tooLarge?.x).toBeCloseTo((90 * 1.34) / 1.5, 9);
        expect(tooLarge?.y).toBeCloseTo((60 * 1.34) / 1.5, 9);
    });

    test('a window resize keeps the inspected point in the centre and clamps the scale to the new range', () => {
        const from = { width: 1055, height: 675 };
        const to = { width: 1500, height: 900 };
        const view = { scale: 2, x: 400, y: -300 };
        const before = pictureAt(view, { x: 0, y: 0 });
        const resized = resizeView(view, screenshot, from, to);
        const after = pictureAt(resized, { x: 0, y: 0 });
        expect(after.x).toBeCloseTo(before.x, 9);
        expect(after.y).toBeCloseTo(before.y, 9);

        const narrow = resizeView({ scale: 0.3, x: 0, y: 0 }, screenshot, { width: 400, height: 300 }, card);
        expect(narrow.scale).toBeCloseTo(fitScale(screenshot, card), 9);
        const fitted = resizeView({ scale: fitScale(screenshot, from), x: 0, y: 0 }, screenshot, from, to);
        expect(fitted).toEqual({ scale: fitScale(screenshot, to), x: 0, y: 0 });
    });
});

describe('one-finger gestures', () => {
    test('a move picks paging or closing at fit, and panning when zoomed', () => {
        expect(classifyDrag(3, 2, true)).toBeNull();
        expect(classifyDrag(-40, 6, true)).toBe('page');
        expect(classifyDrag(4, 40, true)).toBe('dismiss');
        expect(classifyDrag(4, -40, true)).toBe('pan');
        expect(classifyDrag(-40, 6, false)).toBe('pan');
        expect(classifyDrag(4, 40, false)).toBe('pan');
    });

    test('a release pages past a quarter of the width or on a flick, and springs back at the ends', () => {
        const both = { previous: true, next: true };
        expect(releaseDrag('page', { x: -120, y: 0 }, { x: -0.1, y: 0 }, phone, both)).toBe('next');
        expect(releaseDrag('page', { x: 120, y: 0 }, { x: 0.1, y: 0 }, phone, both)).toBe('previous');
        expect(releaseDrag('page', { x: -50, y: 0 }, { x: -0.1, y: 0 }, phone, both)).toBe('return');
        expect(releaseDrag('page', { x: -50, y: 0 }, { x: -0.9, y: 0 }, phone, both)).toBe('next');
        expect(releaseDrag('page', { x: -200, y: 0 }, { x: -0.9, y: 0 }, phone, { previous: true, next: false })).toBe('return');
    });

    test('a swipe down closes when released far or flicked, and returns when released near', () => {
        const both = { previous: true, next: true };
        expect(releaseDrag('dismiss', { x: 0, y: 220 }, { x: 0, y: 0.1 }, phone, both)).toBe('dismiss');
        expect(releaseDrag('dismiss', { x: 0, y: 60 }, { x: 0, y: 0.1 }, phone, both)).toBe('return');
        expect(releaseDrag('dismiss', { x: 0, y: 60 }, { x: 0, y: 1.2 }, phone, both)).toBe('dismiss');
        expect(releaseDrag('pan', { x: 0, y: 400 }, { x: 0, y: 2 }, phone, both)).toBe('return');
    });

    test('the background fades as the picture is pulled down, fully at half the screen', () => {
        expect(dismissProgress(0, 844)).toBe(0);
        expect(dismissProgress(211, 844)).toBe(0.5);
        expect(dismissProgress(900, 844)).toBe(1);
        expect(dismissProgress(-50, 844)).toBe(0);
    });

    test('stepping stops at the first and the last picture', () => {
        expect(stepIndex(0, -1, 5)).toBeNull();
        expect(stepIndex(0, 1, 5)).toBe(1);
        expect(stepIndex(4, 1, 5)).toBeNull();
        expect(stepIndex(0, 1, 1)).toBeNull();
    });
});
