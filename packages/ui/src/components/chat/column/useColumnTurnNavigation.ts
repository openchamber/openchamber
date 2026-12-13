import React from 'react';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useChatTurnNavigation } from '../hooks/useChatTurnNavigation';
import type { useChatSurfaceMode } from '../useChatSurfaceMode';
import type { useChatTimelineController } from '../hooks/useChatTimelineController';
import { useChatKeyboardNavigation } from './chatKeyboardNavigation';
import { usePromptRail } from './usePromptRail';

type ColumnTurnNavigation = ReturnType<typeof usePromptRail> & {
    navigation: ReturnType<typeof useChatTurnNavigation>;
    handlePromptNavigatorSelect: (turnId: string) => void;
    canLoadEarlierPrompts: boolean;
    showPromptNavigator: boolean;
};

export const useColumnTurnNavigation = ({
    pinned,
    isMobile,
    chatSurfaceMode,
    isDesktopExpandedInput,
    currentSessionId,
    timelineController,
    scrollRef,
}: {
    pinned: boolean;
    isMobile: boolean;
    chatSurfaceMode: ReturnType<typeof useChatSurfaceMode>;
    isDesktopExpandedInput: boolean;
    currentSessionId: string | null;
    timelineController: ReturnType<typeof useChatTimelineController>;
    scrollRef: React.RefObject<HTMLDivElement | null>;
}): ColumnTurnNavigation => {
    const promptNavigatorEnabled = useUIStore((state) => state.promptNavigatorEnabled);
    const sessionPromptsAreOwn = useGlobalSessionsStore((state) => (
        currentSessionId ? isOperatorChildSession(state.entityById.get(currentSessionId)) : false
    ));
    const promptRail = usePromptRail({
        renderedMessages: timelineController.renderedMessages,
        turnIds: timelineController.turnIds,
        activeTurnId: timelineController.activeTurnId,
        sessionPromptsAreOwn,
    });
    const navigation = useChatTurnNavigation({
        sessionId: currentSessionId,
        turnIds: timelineController.turnIds,
        activeTurnId: timelineController.activeTurnId,
        promptTurnIds: promptRail.promptTurnIds,
        scrollToTurn: timelineController.scrollToTurn,
        scrollToMessage: timelineController.scrollToMessage,
        resumeToBottom: timelineController.resumeToBottomInstant,
    });
    const handlePromptNavigatorSelect = React.useCallback((turnId: string) => {
        void navigation.scrollToTurnId(turnId, { behavior: 'auto' });
    }, [navigation]);
    const canLoadEarlierPrompts = timelineController.historySignals.canLoadEarlier;
    const showPromptNavigator = !isMobile
        && chatSurfaceMode !== 'mini-chat'
        && !isDesktopExpandedInput
        && promptNavigatorEnabled
        && timelineController.turnIds.length >= 2;

    React.useEffect(() => {
        if (!showPromptNavigator && !pinned) {
            useUIStore.getState().setPromptNavigatorPanelOpen(false);
        }
    }, [pinned, showPromptNavigator]);

    useChatKeyboardNavigation({ currentSessionId, isDesktopExpandedInput, navigation, scrollRef });

    return { ...promptRail, navigation, handlePromptNavigatorSelect, canLoadEarlierPrompts, showPromptNavigator };
};
