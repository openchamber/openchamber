import { describe, expect, test } from 'bun:test';

import { getImagePreviewLayout } from './imagePreviewLayout';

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
