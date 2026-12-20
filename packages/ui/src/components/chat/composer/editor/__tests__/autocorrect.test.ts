import { describe, expect, test } from 'bun:test';

import { composerAutoCorrect, defaultEditorAutoCorrect, type ComposerAutoCorrect } from '../autocorrect';

const platform = (overrides: Partial<Navigator>): Navigator => ({
    maxTouchPoints: 0,
    platform: '',
    userAgent: '',
    vendor: '',
    ...overrides,
} as Navigator);

const codeMirrorKeepsDoubleSpacePeriod = (
    autoCorrect: ComposerAutoCorrect,
): boolean => autoCorrect !== 'off';

const affectedPlatforms: Array<[string, Navigator]> = [
    ['macOS', platform({ platform: 'MacIntel' })],
    ['iPhone', platform({
        platform: 'iPhone',
        userAgent: 'Mozilla/5.0 Mobile/15E148 Safari/604.1',
        vendor: 'Apple Computer, Inc.',
    })],
    ['iPadOS touch detection', platform({
        maxTouchPoints: 5,
        userAgent: 'Mozilla/5.0 Version/17.4 Safari/605.1.15',
        vendor: 'Apple Computer, Inc.',
    })],
    ['Android', platform({
        platform: 'Linux armv8l',
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
    })],
];

const unaffectedPlatforms: Array<[string, Navigator]> = [
    ['Linux', platform({ platform: 'Linux x86_64' })],
];

describe('composerAutoCorrect', () => {
    for (const [name, navigator] of affectedPlatforms) {
        test(`preserves the ${name} platform period without enabling autocorrect`, () => {
            const autoCorrect = composerAutoCorrect({ isMobile: false, navigator });

            expect(autoCorrect.toLowerCase()).toBe('off');
            // @codemirror/view 6.39.13 reverts the native period only for exact "off".
            expect(codeMirrorKeepsDoubleSpacePeriod(autoCorrect)).toBe(true);
        });
    }

    for (const [name, navigator] of unaffectedPlatforms) {
        test(`leaves desktop correction off on ${name}`, () => {
            expect(composerAutoCorrect({ isMobile: false, navigator })).toBe('off');
        });
    }

    test('keeps correction on for Windows, where off drops an accepted text suggestion', () => {
        expect(composerAutoCorrect({
            isMobile: false,
            navigator: platform({
                platform: 'Win32',
                userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0',
            }),
        })).toBe('on');
    });

    test('uses CodeMirror platform detection rather than a macOS user agent', () => {
        expect(composerAutoCorrect({
            isMobile: false,
            navigator: platform({
                platform: 'Linux x86_64',
                userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
            }),
        })).toBe('off');
    });

    test('preserves the existing mobile autocorrect policy', () => {
        expect(composerAutoCorrect({
            isMobile: true,
            navigator: platform({ platform: 'Win32' }),
        })).toBe('on');
    });
});

describe('defaultEditorAutoCorrect', () => {
    test('turns correction on for fields without a policy on Windows', () => {
        expect(defaultEditorAutoCorrect(platform({ platform: 'Win32' }))).toBe('on');
    });

    for (const [name, navigator] of [...affectedPlatforms, ...unaffectedPlatforms]) {
        test(`keeps CodeMirror's off on ${name}`, () => {
            expect(defaultEditorAutoCorrect(navigator)).toBe('off');
        });
    }
});
