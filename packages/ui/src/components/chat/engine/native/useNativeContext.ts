import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import type { IslandHub } from './islandHub';
import type { NativeContext } from './types';
import { useNativeToolRowsEnvironment } from './tools/useNativeToolRowsEnvironment';
import { useNativeUserEnvironment } from './user/userEnvironment';
import { useNativeAssistantEnvironment } from './assistant/assistantEnvironment';
import { useNoticeEnvironment } from './rows/noticeEnvironment';
import { FormDockModeContext } from '../../formsInChat';

export const useNativeContext = (hub: IslandHub, sessionId: string, directory: string | undefined): NativeContext => {
    const i18n = useI18n();
    const device = useDeviceInfo();
    const toolRows = useNativeToolRowsEnvironment(directory);
    const user = useNativeUserEnvironment(directory);
    const assistant = useNativeAssistantEnvironment(sessionId);
    const notices = useNoticeEnvironment();
    const formsInChat = React.useContext(FormDockModeContext) === 'in-chat';
    const settings = useUIStore(useShallow((state) => ({
        showToolFileIcons: state.showToolFileIcons,
        showReasoningTraces: state.showReasoningTraces,
        showLiveActivityPreview: state.showLiveActivityPreview,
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
        formsInChat,
        settings,
        toolRows,
        user,
        assistant,
        notices,
    }), [assistant, device, directory, formsInChat, hub, i18n, notices, sessionId, settings, toolRows, user]);
};
