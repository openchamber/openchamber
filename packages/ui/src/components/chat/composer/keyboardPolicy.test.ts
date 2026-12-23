import { describe, expect, test } from 'bun:test';

import {
    resolveEffectiveFollowUpBehavior,
    restoreDeferredEnterModifiers,
    shouldPreserveDeferredEnterShift,
    shouldSubmitEnter,
    type EnterKeyPolicyInput,
    type EnterModifierState,
} from './keyboardPolicy';
import { getOrderedListContinuationEdit } from './text';

const policy = (overrides: Partial<EnterKeyPolicyInput>): EnterKeyPolicyInput => ({
    isMobile: false,
    isDesktopExpanded: false,
    enterToSend: false,
    enterToSendConfigured: false,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...overrides,
});

const enterPolicyCases: Array<[string, Partial<EnterKeyPolicyInput>, boolean]> = [
        ['mobile default Enter inserts a newline', { isMobile: true }, false],
        ['desktop default Enter sends', {}, true],
        ['desktop default Alt+Enter inserts a newline', { altKey: true }, false],
        ['desktop default Ctrl+Alt+Enter sends', { ctrlKey: true, altKey: true }, true],
        ['desktop focus mode default Enter inserts a newline', { isDesktopExpanded: true }, false],
        ['configured enabled Enter sends on desktop', { enterToSendConfigured: true, enterToSend: true }, true],
        ['configured enabled Alt+Enter inserts a newline', { enterToSendConfigured: true, enterToSend: true, altKey: true }, false],
        ['configured enabled Shift+Enter inserts a newline', { enterToSendConfigured: true, enterToSend: true, shiftKey: true }, false],
        ['configured disabled Enter inserts a newline', { enterToSendConfigured: true, enterToSend: false }, false],
        ['configured disabled Shift+Enter inserts a newline', { enterToSendConfigured: true, enterToSend: false, shiftKey: true }, false],
        ['configured disabled Ctrl+Enter sends', { enterToSendConfigured: true, enterToSend: false, ctrlKey: true }, true],
        ['configured disabled Ctrl+Alt+Enter sends', { enterToSendConfigured: true, enterToSend: false, ctrlKey: true, altKey: true }, true],
        ['configured disabled Cmd+Shift+Enter sends', { enterToSendConfigured: true, enterToSend: false, shiftKey: true, metaKey: true }, true],
        ['configured Ctrl+Enter sends on desktop', { enterToSendConfigured: true, isDesktopExpanded: true, shiftKey: true, ctrlKey: true }, true],
        ['configured Meta+Enter sends on desktop', { enterToSendConfigured: true, isDesktopExpanded: true, shiftKey: true, metaKey: true }, true],
        ['expanded composer Enter inserts a newline when Enter-to-send is enabled', { isDesktopExpanded: true, enterToSendConfigured: true, enterToSend: true }, false],
        ['expanded composer Alt+Enter inserts a newline', { isDesktopExpanded: true, altKey: true }, false],
        ['expanded composer Shift+Enter inserts a newline when Enter-to-send is disabled', { isDesktopExpanded: true, enterToSendConfigured: true, enterToSend: false, shiftKey: true }, false],
        ['expanded composer Ctrl+Enter sends despite Enter-to-send being disabled', { isDesktopExpanded: true, enterToSendConfigured: true, ctrlKey: true }, true],
        ['expanded composer Cmd+Enter sends despite Enter-to-send being enabled', { isDesktopExpanded: true, enterToSendConfigured: true, enterToSend: true, metaKey: true }, true],
        ['mobile expanded Ctrl+Enter sends', { enterToSendConfigured: true, isMobile: true, isDesktopExpanded: true, shiftKey: true, ctrlKey: true }, true],
        ['mobile expanded Meta+Enter sends', { enterToSendConfigured: true, isMobile: true, isDesktopExpanded: true, shiftKey: true, metaKey: true }, true],
        ['mobile return-key send Enter sends', { isMobile: true, returnKeySends: true }, true],
        ['mobile return-key send Alt+Enter inserts a newline', { isMobile: true, returnKeySends: true, altKey: true }, false],
        ['mobile Ctrl+Alt+Enter sends', { isMobile: true, ctrlKey: true, altKey: true }, true],
        ['mobile return-key send Shift+Enter inserts a newline', { isMobile: true, returnKeySends: true, shiftKey: true }, false],
        ['mobile return-key send off keeps Enter a newline', { isMobile: true, returnKeySends: false }, false],
        ['mobile return-key send keeps Ctrl+Enter sending', { isMobile: true, returnKeySends: true, ctrlKey: true }, true],
];

describe('Enter key policy', () => {
    test('mobile requires Ctrl/Cmd to submit regardless of synced settings or Shift', () => {
        for (const enterToSendConfigured of [false, true]) {
            for (const enterToSend of [false, true]) {
                for (const shiftKey of [false, true]) {
                    for (const ctrlKey of [false, true]) {
                        for (const metaKey of [false, true]) {
                            expect(shouldSubmitEnter(policy({
                                isMobile: true,
                                enterToSendConfigured,
                                enterToSend,
                                shiftKey,
                                ctrlKey,
                                metaKey,
                            }))).toBe(ctrlKey || metaKey);
                        }
                    }
                }
            }
        }
    });

    for (const surface of [{}, { isMobile: true }, { isDesktopExpanded: true }]) {
        for (const modifiers of [{}, { ctrlKey: true }, { metaKey: true }, { ctrlKey: true, metaKey: true }]) {
            test(`untouched Shift+Enter requires Ctrl/Cmd and a mobile or expanded composer: ${JSON.stringify({ ...surface, ...modifiers })}`, () => {
                expect(shouldSubmitEnter(policy({ ...surface, ...modifiers, shiftKey: true })))
                    .toBe(Boolean((surface.isMobile || surface.isDesktopExpanded) && (modifiers.ctrlKey || modifiers.metaKey)));
            });
        }
    }

    for (const [name, overrides, expected] of enterPolicyCases) {
        test(name, () => {
        expect(shouldSubmitEnter(policy(overrides))).toBe(expected);
        });
    }
});

describe('Follow-up keyboard behavior', () => {
    const cases: Array<[string, Partial<EnterKeyPolicyInput>, 'steer' | 'queue', 'steer' | 'queue']> = [
        // Standard desktop, unconfigured (plain Enter sends)
        ['default desktop Enter keeps Steer', {}, 'steer', 'steer'],
        ['default desktop Cmd+Enter switches Steer to Queue', { metaKey: true }, 'steer', 'queue'],
        ['default desktop Ctrl+Enter switches Steer to Queue', { ctrlKey: true }, 'steer', 'queue'],
        ['default desktop Enter keeps Queue', {}, 'queue', 'queue'],
        ['default desktop Cmd+Enter switches Queue to Steer', { metaKey: true }, 'queue', 'steer'],
        ['default desktop Ctrl+Enter switches Queue to Steer', { ctrlKey: true }, 'queue', 'steer'],

        // Standard desktop, Send with Enter explicitly enabled
        ['Send-with-Enter Enter keeps Steer', { enterToSendConfigured: true, enterToSend: true }, 'steer', 'steer'],
        ['Send-with-Enter Cmd+Enter switches Steer to Queue', { enterToSendConfigured: true, enterToSend: true, metaKey: true }, 'steer', 'queue'],
        ['Send-with-Enter Ctrl+Enter switches Queue to Steer', { enterToSendConfigured: true, enterToSend: true, ctrlKey: true }, 'queue', 'steer'],

        // Standard desktop, Send with Ctrl/Cmd+Enter
        ['Send-with-Cmd+Enter Cmd+Enter keeps Queue', { enterToSendConfigured: true, enterToSend: false, metaKey: true }, 'queue', 'queue'],
        ['Send-with-Cmd+Enter Ctrl+Enter keeps Steer', { enterToSendConfigured: true, enterToSend: false, ctrlKey: true }, 'steer', 'steer'],
        ['Send-with-Cmd+Enter Cmd+Shift+Enter switches Queue to Steer', { enterToSendConfigured: true, enterToSend: false, metaKey: true, shiftKey: true }, 'queue', 'steer'],
        ['Send-with-Cmd+Enter Ctrl+Shift+Enter switches Steer to Queue', { enterToSendConfigured: true, enterToSend: false, ctrlKey: true, shiftKey: true }, 'steer', 'queue'],

        // Expanded desktop composer (Enter inserts newline, Ctrl/Cmd+Enter is primary send)
        ['expanded desktop Cmd+Enter keeps Queue', { isDesktopExpanded: true, enterToSendConfigured: true, enterToSend: true, metaKey: true }, 'queue', 'queue'],
        ['expanded desktop Cmd+Shift+Enter switches Queue to Steer', { isDesktopExpanded: true, enterToSendConfigured: true, enterToSend: true, metaKey: true, shiftKey: true }, 'queue', 'steer'],
        ['expanded desktop Ctrl+Shift+Enter switches Steer to Queue', { isDesktopExpanded: true, enterToSendConfigured: true, enterToSend: true, ctrlKey: true, shiftKey: true }, 'steer', 'queue'],

        // Mobile hardware keyboard
        ['mobile Return=newline Cmd+Enter keeps Queue', { isMobile: true, returnKeySends: false, metaKey: true }, 'queue', 'queue'],
        ['mobile Return=newline Cmd+Shift+Enter switches Queue to Steer', { isMobile: true, returnKeySends: false, metaKey: true, shiftKey: true }, 'queue', 'steer'],
        ['mobile Return=newline Ctrl+Shift+Enter switches Steer to Queue', { isMobile: true, returnKeySends: false, ctrlKey: true, shiftKey: true }, 'steer', 'queue'],
        ['mobile Return=send Enter keeps Steer', { isMobile: true, returnKeySends: true }, 'steer', 'steer'],
        ['mobile Return=send Cmd+Enter switches Steer to Queue', { isMobile: true, returnKeySends: true, metaKey: true }, 'steer', 'queue'],
        ['mobile Return=send Ctrl+Enter switches Queue to Steer', { isMobile: true, returnKeySends: true, ctrlKey: true }, 'queue', 'steer'],
    ];

    for (const [name, overrides, configured, expected] of cases) {
        test(name, () => {
            expect(resolveEffectiveFollowUpBehavior(policy(overrides), configured)).toBe(expected);
        });
    }
});

const deferredModifierCases: Array<[string, EnterModifierState]> = [
        ['Shift', { shiftKey: true, ctrlKey: false, metaKey: false, altKey: false }],
        ['Ctrl', { shiftKey: false, ctrlKey: true, metaKey: false, altKey: false }],
        ['Meta', { shiftKey: false, ctrlKey: false, metaKey: true, altKey: false }],
        ['Alt', { shiftKey: false, ctrlKey: false, metaKey: false, altKey: true }],
        ['Shift+Ctrl+Meta+Alt', { shiftKey: true, ctrlKey: true, metaKey: true, altKey: true }],
];

describe('deferred Enter modifiers', () => {
    test('Android deferred Enter ignores the synced desktop preference and keeps Ctrl/Cmd', () => {
        for (const enterToSend of [false, true]) {
            for (const modifiers of deferredModifierCases.map(([, value]) => value)) {
                const event = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
                // A soft keyboard's Shift is not restored, because autocapitalization fakes it.
                restoreDeferredEnterModifiers(event, modifiers, false);
                expect(shouldSubmitEnter(policy({
                    isMobile: true,
                    enterToSendConfigured: true,
                    enterToSend,
                    ...event,
                }))).toBe(modifiers.ctrlKey || modifiers.metaKey);
            }
        }
    });

    for (const modifiers of [{ shiftKey: true, ctrlKey: true, metaKey: false }, { shiftKey: true, ctrlKey: false, metaKey: true }]) {
        test(`mobile deferred Ctrl/Cmd submits even with Shift: ${JSON.stringify(modifiers)}`, () => {
            const event = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
            restoreDeferredEnterModifiers(event, modifiers, true);
            expect(shouldSubmitEnter(policy({ isMobile: true, ...event }))).toBe(true);
        });
    }

    for (const [name, modifiers] of deferredModifierCases) {
        test(`preserves ${name}`, () => {
        const event = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

        restoreDeferredEnterModifiers(event, modifiers);

        expect(event).toEqual(modifiers);
        });
    }

    test('does not restore iOS auto-capitalization as Shift', () => {
        const event = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

        restoreDeferredEnterModifiers(event, { shiftKey: true, ctrlKey: false, metaKey: false }, false);

        expect(event).toEqual({ shiftKey: false, ctrlKey: false, metaKey: false, altKey: false });
    });

    test('return-key send submits the soft keyboard even when the real Enter reported Shift', () => {
        // iOS autocapitalization reports a phantom Shift at sentence
        // starts; with only a soft keyboard, the Send keycap must send.
        const event = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

        restoreDeferredEnterModifiers(event, { shiftKey: true, ctrlKey: false, metaKey: false }, false);

        expect(shouldSubmitEnter(policy({ isMobile: true, returnKeySends: true, ...event }))).toBe(true);
    });

    test('return-key send keeps a hardware Shift+Enter newline', () => {
        // A hardware keyboard's Shift is real, so it is restored.
        const event = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

        restoreDeferredEnterModifiers(event, { shiftKey: true, ctrlKey: false, metaKey: false }, true);

        expect(shouldSubmitEnter(policy({ isMobile: true, returnKeySends: true, ...event }))).toBe(false);
    });

    test('return-key send cannot strip a Shift already on the synthetic Enter', () => {
        // iOS carries stashed modifiers through the re-dispatch, so the
        // synthetic event already holds the real hardware Shift.
        const event = { shiftKey: true, ctrlKey: false, metaKey: false, altKey: false };

        restoreDeferredEnterModifiers(event, { shiftKey: true, ctrlKey: false, metaKey: false }, false);

        expect(shouldSubmitEnter(policy({ isMobile: true, returnKeySends: true, ...event }))).toBe(false);
    });

    test('deferred Ctrl/Cmd+Shift+Enter preserves Shift even when soft-keyboard Shift suppression is active', () => {
        for (const modifiers of [
            { shiftKey: true, ctrlKey: true, metaKey: false, altKey: false },
            { shiftKey: true, ctrlKey: false, metaKey: true, altKey: false },
        ]) {
            const event = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
            restoreDeferredEnterModifiers(event, modifiers, false);

            expect(event.shiftKey).toBe(true);
            expect(resolveEffectiveFollowUpBehavior(policy({ isMobile: true, returnKeySends: false, ...event }), 'queue')).toBe('steer');
            expect(resolveEffectiveFollowUpBehavior(policy({ isMobile: true, returnKeySends: false, ...event }), 'steer')).toBe('queue');
        }
    });

    test('return-key send keeps deferred Ctrl+Enter submitting', () => {
        const event = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

        restoreDeferredEnterModifiers(event, { shiftKey: true, ctrlKey: true, metaKey: false }, false);

        expect(shouldSubmitEnter(policy({ isMobile: true, returnKeySends: true, ...event }))).toBe(true);
    });

    describe('Shift+Enter in a numbered list on mobile', () => {
        const deferredShiftEnter = (hasHardwareKeyboard: boolean) => {
            const event = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
            restoreDeferredEnterModifiers(
                event,
                { shiftKey: true, ctrlKey: false, metaKey: false },
                shouldPreserveDeferredEnterShift({ isMobile: true, hasHardwareKeyboard }),
            );
            return event;
        };

        for (const returnKeySends of [false, true]) {
            test(`a hardware keyboard continues the list without sending, returnKeySends=${returnKeySends}`, () => {
                const event = deferredShiftEnter(true);

                expect(event.shiftKey).toBe(true);
                expect(shouldSubmitEnter(policy({ isMobile: true, enterToSendConfigured: true, returnKeySends, ...event }))).toBe(false);
                expect(getOrderedListContinuationEdit('1. item', 7, 7)?.insert).toBe('\n2. ');
            });
        }

        test('a soft keyboard phantom Shift stays out of both Return modes', () => {
            const event = deferredShiftEnter(false);

            expect(event.shiftKey).toBe(false);
            expect(shouldSubmitEnter(policy({ isMobile: true, enterToSendConfigured: true, returnKeySends: false, ...event }))).toBe(false);
            expect(shouldSubmitEnter(policy({ isMobile: true, enterToSendConfigured: true, returnKeySends: true, ...event }))).toBe(true);
        });

        test('desktop always keeps the deferred Shift', () => {
            expect(shouldPreserveDeferredEnterShift({ isMobile: false, hasHardwareKeyboard: false })).toBe(true);
        });
    });
});
