import { useMemo } from 'react';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useGuestLinkRules } from '@/lib/guests/links';
import { useConfigStore } from '@/stores/useConfigStore';
import { useContextStore } from '@/stores/contextStore';
import { useUIStore } from '@/stores/useUIStore';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';
import { useOpenTurnDiff } from '../../../message/useOpenTurnDiff';

export function useNativeAssistantEnvironment(sessionId: string) {
    const providers = useConfigStore((state) => state.providers);
    const currentAgent = useContextStore((state) => state.currentAgentContext.get(sessionId));
    const savedAgent = useContextStore((state) => state.sessionAgentSelections.get(sessionId));
    const surface = useChatSurfaceMode();
    const theme = useOptionalThemeSystem()?.currentTheme;
    const guestLinks = useGuestLinkRules();
    const openTurnDiff = useOpenTurnDiff();
    const expandReasoningWhileStreaming = useUIStore((state) => state.expandReasoningWhileStreaming);
    return useMemo(() => ({ providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff, expandReasoningWhileStreaming }),
        [providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff, expandReasoningWhileStreaming]);
}

export type NativeAssistantEnvironment = ReturnType<typeof useNativeAssistantEnvironment>;
