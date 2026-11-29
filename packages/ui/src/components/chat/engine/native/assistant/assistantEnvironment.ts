import { useMemo } from 'react';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useGuestLinkRules } from '@/lib/guests/links';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { useConfigStore } from '@/stores/useConfigStore';
import { useContextStore } from '@/stores/contextStore';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';
import { useOpenChatLink } from '../../../useOpenChatLink';
import { useOpenTurnDiff } from '../../../message/useOpenTurnDiff';

export function useNativeAssistantEnvironment(sessionId: string) {
    const providers = useConfigStore((state) => state.providers);
    const currentAgent = useContextStore((state) => state.currentAgentContext.get(sessionId));
    const savedAgent = useContextStore((state) => state.sessionAgentSelections.get(sessionId));
    const surface = useChatSurfaceMode();
    const theme = useOptionalThemeSystem()?.currentTheme;
    const guestLinks = useGuestLinkRules();
    const openTurnDiff = useOpenTurnDiff();
    const repositoryUrls = useRepositoryUrlMatcher();
    const openNoticeLink = useOpenChatLink(useEffectiveDirectory() ?? '');
    return useMemo(() => ({ providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff, repositoryUrls, openNoticeLink }),
        [providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff, repositoryUrls, openNoticeLink]);
}

export type NativeAssistantEnvironment = ReturnType<typeof useNativeAssistantEnvironment>;
