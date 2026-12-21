import React from 'react';
import { useUIStore } from '@/stores/useUIStore';
import type { useChatTurnNavigation } from '../hooks/useChatTurnNavigation';

const CHAT_NAVIGATION_IGNORED_TARGET_SELECTOR = [
    'a[href]',
    'button',
    'input',
    'select',
    'textarea',
    '[contenteditable="true"]',
    '[role="button"]',
    '[role="combobox"]',
    '[role="dialog"]',
    '[role="listbox"]',
    '[role="menu"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[role="textbox"]',
    '[data-radix-popper-content-wrapper]',
].join(',');

const isHTMLElement = (target: EventTarget | null): target is HTMLElement => {
    return target instanceof HTMLElement;
};

export const shouldIgnoreChatNavigationTarget = (target: EventTarget | null): boolean => {
    if (!isHTMLElement(target)) {
        return false;
    }

    return Boolean(target.closest(CHAT_NAVIGATION_IGNORED_TARGET_SELECTOR));
};

const shouldIgnoreChatNavigationForFocus = (activeElement: Element | null, scrollContainer: HTMLElement | null): boolean => {
    if (typeof document === 'undefined') {
        return true;
    }

    if (!activeElement || activeElement === document.body || activeElement === document.documentElement) {
        return true;
    }

    if (shouldIgnoreChatNavigationTarget(activeElement)) {
        return true;
    }

    return !scrollContainer?.contains(activeElement);
};

const hasBlockingChatOverlay = (): boolean => {
    const {
        isAboutDialogOpen,
        isCommandPaletteOpen,
        isFileContentSearchOpen,
        isHelpDialogOpen,
        isProjectActionsDialogOpen,
        isImagePreviewOpen,
        runOverviewKey,
        isSessionSwitcherOpen,
        isSettingsDialogOpen,
    } = useUIStore.getState();

    return isAboutDialogOpen
        || isCommandPaletteOpen
        || isFileContentSearchOpen
        || isHelpDialogOpen
        || isProjectActionsDialogOpen
        || isImagePreviewOpen
        || runOverviewKey !== null
        || isSessionSwitcherOpen
        || isSettingsDialogOpen;
};

export const useChatKeyboardNavigation = ({
    currentSessionId,
    isDesktopExpandedInput,
    navigation,
    scrollRef,
}: {
    currentSessionId: string | null;
    isDesktopExpandedInput: boolean;
    navigation: ReturnType<typeof useChatTurnNavigation>;
    scrollRef: React.RefObject<HTMLDivElement | null>;
}): void => {
    React.useEffect(() => {
        if (typeof window === 'undefined' || !currentSessionId || isDesktopExpandedInput) {
            return;
        }

        const handleChatTurnKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing) {
                return;
            }

            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
                return;
            }

            if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
                return;
            }

            if (hasBlockingChatOverlay()) {
                return;
            }

            const scrollContainer = scrollRef.current;
            if (shouldIgnoreChatNavigationForFocus(document.activeElement, scrollContainer)) {
                return;
            }

            if (shouldIgnoreChatNavigationTarget(event.target)) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            const offset = event.key === 'ArrowUp' ? -1 : 1;
            void navigation.scrollByTurnOffset(offset, { resumePastEnd: false });
        };

        document.addEventListener('keydown', handleChatTurnKeyDown);
        return () => {
            document.removeEventListener('keydown', handleChatTurnKeyDown);
        };
    }, [currentSessionId, isDesktopExpandedInput, navigation, scrollRef]);
};
