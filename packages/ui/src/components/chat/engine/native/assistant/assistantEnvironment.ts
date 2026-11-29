import { useMemo } from 'react';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useGuestLinkRules } from '@/lib/guests/links';
import { useConfigStore } from '@/stores/useConfigStore';
import { useContextStore } from '@/stores/contextStore';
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
    return useMemo(() => ({ providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff }),
        [providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff]);
}

export type NativeAssistantEnvironment = ReturnType<typeof useNativeAssistantEnvironment>;
