import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { selectConfigAgentsForDirectory } from '@/stores/config/selectors';
import type { IslandHub } from './islandHub';
import type { NativeContext } from './types';
import { useNativeToolRowsEnvironment } from './tools/useNativeToolRowsEnvironment';
import { useNativeUserEnvironment } from './user/userEnvironment';
import { useNativeAssistantEnvironment } from './assistant/assistantEnvironment';
import { useNoticeEnvironment } from './rows/noticeEnvironment';
import { CONVERSATION_ONLY_REWIND_CAPABILITY } from '@/lib/opencode/server-capabilities';
import { useServerCapability } from '@/lib/opencode/useServerCapability';

export const useNativeContext = (hub: IslandHub, sessionId: string, directory: string | undefined): NativeContext => {
    const i18n = useI18n();
    const device = useDeviceInfo();
    const toolRows = useNativeToolRowsEnvironment(sessionId, directory);
    const user = useNativeUserEnvironment(directory, sessionId);
    const assistant = useNativeAssistantEnvironment(sessionId);
    const notices = useNoticeEnvironment();
    const agents = useConfigStore((state) => selectConfigAgentsForDirectory(state, directory ?? null));
    const conversationOnlyRewind = useServerCapability(CONVERSATION_ONLY_REWIND_CAPABILITY, directory);
    const settings = useUIStore(useShallow((state) => ({
        showToolFileIcons: state.showToolFileIcons,
        showReasoningTraces: state.showReasoningTraces,
        collapsibleThinkingBlocks: state.collapsibleThinkingBlocks,
        showSplitAssistantMessageActions: state.showSplitAssistantMessageActions,
        collapsibleUserMessages: state.collapsibleUserMessages,
        userMessageRenderingMode: state.userMessageRenderingMode,
        timeFormatPreference: state.timeFormatPreference,
        stickyUserHeader: state.stickyUserHeader,
    })));
    return React.useMemo<NativeContext>(() => ({
        islands: hub,
        overlays: hub,
        i18n,
        device,
        directory,
        sessionId,
        agents,
        conversationOnlyRewind,
        settings,
        toolRows,
        user,
        assistant,
        notices,
    }), [agents, assistant, conversationOnlyRewind, device, directory, hub, i18n, notices, sessionId, settings, toolRows, user]);
};
