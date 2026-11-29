import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import type { IslandHub } from './islandHub';
import type { NativeContext } from './types';

export const useNativeContext = (hub: IslandHub, sessionId: string, directory: string | undefined): NativeContext => {
    const i18n = useI18n();
    const device = useDeviceInfo();
    const settings = useUIStore(useShallow((state) => ({
        showToolFileIcons: state.showToolFileIcons,
        showReasoningTraces: state.showReasoningTraces,
        collapsibleUserMessages: state.collapsibleUserMessages,
        userMessageRenderingMode: state.userMessageRenderingMode,
        timeFormatPreference: state.timeFormatPreference,
    })));
    return React.useMemo<NativeContext>(() => ({
        islands: hub,
        i18n,
        device,
        directory,
        sessionId,
        settings,
    }), [device, directory, hub, i18n, sessionId, settings]);
};
