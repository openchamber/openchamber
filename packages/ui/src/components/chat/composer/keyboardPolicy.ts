import type { FollowUpBehavior } from '@/stores/messageQueueStore';

export interface EnterKeyPolicyInput {
    isMobile: boolean;
    isDesktopExpanded: boolean;
    enterToSend: boolean;
    enterToSendConfigured: boolean;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    returnKeySends?: boolean;
}

const plainEnterSubmits = (
    input: Pick<EnterKeyPolicyInput, 'isMobile' | 'isDesktopExpanded' | 'enterToSend' | 'enterToSendConfigured' | 'returnKeySends'>,
): boolean => {
    if (input.isMobile) return input.returnKeySends === true;
    if (input.isDesktopExpanded) return false;
    return !input.enterToSendConfigured || input.enterToSend;
};

export const shouldSubmitEnter = (input: EnterKeyPolicyInput): boolean => {
    const isCtrlEnter = input.ctrlKey || input.metaKey;
    if (input.isMobile) return isCtrlEnter || (input.returnKeySends === true && !input.shiftKey && !input.altKey);
    if (input.isDesktopExpanded) return isCtrlEnter;

    if (!input.enterToSendConfigured) {
        return !input.shiftKey && (!input.altKey || isCtrlEnter);
    }
    const sendsWithEnter = input.enterToSend && !input.shiftKey && !input.altKey;

    return isCtrlEnter || sendsWithEnter;
};

export const oppositeFollowUpBehavior = (behavior: FollowUpBehavior): FollowUpBehavior =>
    behavior === 'steer' ? 'queue' : 'steer';

export const resolveEffectiveFollowUpBehavior = (
    input: EnterKeyPolicyInput,
    defaultBehavior: FollowUpBehavior,
): FollowUpBehavior => {
    const isCtrlEnter = input.ctrlKey || input.metaKey;
    const useAlternate = plainEnterSubmits(input) ? isCtrlEnter : isCtrlEnter && input.shiftKey;
    return useAlternate ? oppositeFollowUpBehavior(defaultBehavior) : defaultBehavior;
};

export interface EnterModifierState {
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey?: boolean;
}

export const shouldPreserveDeferredEnterShift = (input: {
    isMobile: boolean;
    hasHardwareKeyboard: boolean;
}): boolean => !input.isMobile || input.hasHardwareKeyboard;

export const restoreDeferredEnterModifiers = (
    event: EnterModifierState,
    modifiers: EnterModifierState,
    preserveShift = true,
): void => {
    if ((preserveShift || modifiers.ctrlKey || modifiers.metaKey) && modifiers.shiftKey) {
        Object.defineProperty(event, 'shiftKey', { value: true });
    }
    if (modifiers.ctrlKey) Object.defineProperty(event, 'ctrlKey', { value: true });
    if (modifiers.metaKey) Object.defineProperty(event, 'metaKey', { value: true });
    if (modifiers.altKey) Object.defineProperty(event, 'altKey', { value: true });
};
