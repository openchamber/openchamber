import { useContext, useMemo } from 'react';
import type { Theme } from '@/types/theme';
import { useGuestActions } from '@/hooks/useGuestSurfaces';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { usePlayMessageTTS } from '@/hooks/useMessageTTS';
import { useActiveReadingKey } from '@/lib/voice/activeReading';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { getContextObligatoryMessages } from '@/lib/contextObligatoryMessages';
import { compileGuestProviderLogos } from '@/lib/guests/provider-logos';
import { useGuestsHere } from '@/lib/guests/machine-scope-context';
import { guestMessageActionsFor } from '@/lib/guests/actions';
import { isVSCodeRuntime } from '@/lib/desktop';
import { filterVisibleAgents } from '@/stores/useAgentsStore';
import { createAgentColorResolver } from '@/lib/agentColors';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useChatColumnActions, useChatSessionSelection } from '../../../chatColumnSession';
import { useSessionProjectRef } from '../../../message/body/useSessionProjectRef';
import { useImageExportTarget } from '../../../message/imageExportTarget';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useGuestLinkRules } from '@/lib/guests/links';
import { useGuestInlineWidgetRules } from '@/lib/guests/inline-widgets';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { useSourceControlDescriptorOf } from '@/lib/source-control/providers/registry';
import { useConfigStore } from '@/stores/useConfigStore';
import { useContextStore } from '@/stores/contextStore';
import { useUIStore } from '@/stores/useUIStore';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';
import { useOpenChatLink } from '../../../useOpenChatLink';
import { useOpenAttachment } from '../../../message/useOpenAttachment';
import { useOpenTurnDiff } from '../../../message/useOpenTurnDiff';
import { useChatGuestScope } from '@/lib/guests/machine-scope-context';
import { useBtwForward } from '@/components/chat/btw/btwForwardContext';

export function useNativeAssistantEnvironment(sessionId: string) {
    const providers = useConfigStore((state) => state.providers);
    const currentAgent = useContextStore((state) => state.currentAgentContext.get(sessionId));
    const savedAgent = useContextStore((state) => state.sessionAgentSelections.get(sessionId));
    const surface = useChatSurfaceMode();
    const theme = useOptionalThemeSystem()?.currentTheme;
    const guestLinks = useGuestLinkRules();
    const inlineWidgets = useGuestInlineWidgetRules();
    const openTurnDiff = useOpenTurnDiff();
    const expandReasoningWhileStreaming = useUIStore((state) => state.expandReasoningWhileStreaming);
    const repositoryUrls = useRepositoryUrlMatcher();
    const openNoticeLink = useOpenChatLink(useEffectiveDirectory() ?? '');
    const openAttachment = useOpenAttachment(undefined);
    const sourceControlDescriptorOf = useSourceControlDescriptorOf();
    const controls = useAssistantActionsEnvironment(sessionId, theme);
    const btwForward = useBtwForward();
    return useMemo(() => ({ providers, currentAgent, savedAgent, surface, theme, guestLinks, inlineWidgets, openTurnDiff, expandReasoningWhileStreaming,
        repositoryUrls, openNoticeLink, openAttachment, sourceControlDescriptorOf, controls, btwForward }),
        [providers, currentAgent, savedAgent, surface, theme, guestLinks, inlineWidgets, openTurnDiff, expandReasoningWhileStreaming,
            repositoryUrls, openNoticeLink, openAttachment, sourceControlDescriptorOf, controls, btwForward]);
}

function useAssistantActionsEnvironment(sessionId: string, theme: Theme | undefined) {
    const session = useGlobalSessionsStore((state) => state.entityById.get(sessionId));
    const pins = useMemo(() => new Set(getContextObligatoryMessages(session).map(({ id }) => id)), [session]);
    const guests = useGuestActions();
    const chatScope = useChatGuestScope();
    const guestActions = useMemo(() => guestMessageActionsFor(guests, 'assistant'), [guests]);
    const installedGuests = useGuestsHere();
    const guestLogos = useMemo(() => compileGuestProviderLogos(installedGuests), [installedGuests]);
    const customIcons = useUIStore((state) => state.customProviderIcons);
    const uploadedLogos = useUIStore((state) => state.customProviderLogos);
    const agents = useConfigStore((state) => state.agents);
    const agentColor = useMemo(() => theme ? createAgentColorResolver(theme, filterVisibleAgents(agents)) : undefined, [theme, agents]);
    const { focusInput } = useChatColumnActions();
    const { sessionId: columnSessionId } = useChatSessionSelection();
    const effectiveDirectory = useEffectiveDirectory();
    const { sessionProjectRef } = useSessionProjectRef({ effectiveDirectory, canUseProjectPlanActions: true });
    const vscode = useContext(RuntimeAPIContext)?.vscode;
    const isVSCode = isVSCodeRuntime();
    const imageExportTarget = useImageExportTarget();
    const showTTS = useConfigStore((state) => state.showMessageTTSButtons);
    const voiceProvider = useConfigStore((state) => state.voiceProvider);
    const activeReadingKey = useActiveReadingKey();
    const playTTS = usePlayMessageTTS();
    return useMemo(() => ({ pins, guestActions, chatScope, guestLogos, customIcons, uploadedLogos, agentColor, focusInput, columnSessionId,
        effectiveDirectory, sessionProjectRef, vscode, isVSCode, imageExportTarget, showTTS, voiceProvider, activeReadingKey, playTTS }),
    [pins, guestActions, chatScope, guestLogos, customIcons, uploadedLogos, agentColor, focusInput, columnSessionId,
        effectiveDirectory, sessionProjectRef, vscode, isVSCode, imageExportTarget, showTTS, voiceProvider, activeReadingKey, playTTS]);
}

export type NativeAssistantEnvironment = ReturnType<typeof useNativeAssistantEnvironment>;
