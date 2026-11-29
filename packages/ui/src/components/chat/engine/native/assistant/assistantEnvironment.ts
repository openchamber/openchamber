import { useMemo } from 'react';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useGuestLinkRules } from '@/lib/guests/links';
import { useSourceControlDescriptorOf } from '@/lib/source-control/providers/registry';
import { useConfigStore } from '@/stores/useConfigStore';
import { useContextStore } from '@/stores/contextStore';
import { useUIStore } from '@/stores/useUIStore';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';
import { useOpenAttachment } from '../../../message/useOpenAttachment';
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
    const openAttachment = useOpenAttachment(undefined);
    const sourceControlDescriptorOf = useSourceControlDescriptorOf();
    return useMemo(() => ({ providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff, expandReasoningWhileStreaming,
        openAttachment, sourceControlDescriptorOf }),
        [providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff, expandReasoningWhileStreaming,
            openAttachment, sourceControlDescriptorOf]);
}

export type NativeAssistantEnvironment = ReturnType<typeof useNativeAssistantEnvironment>;
