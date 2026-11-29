import React from 'react';

import { useConfigStore } from '@/stores/useConfigStore';
import { TextSelectionMenu } from '../../message/TextSelectionMenu';
import { useChatSurfaceMode } from '../../useChatSurfaceMode';

export function TranscriptSelectionMenu({ scroller, sessionKey }: { scroller: HTMLElement | null; sessionKey: string }) {
    const containerRef = React.useMemo(() => ({ current: scroller }), [scroller]);
    const canReadAloud = useConfigStore((state) => state.showMessageTTSButtons);
    const surface = useChatSurfaceMode();
    if (!scroller) return null;
    return <TextSelectionMenu containerRef={containerRef} readingKey={sessionKey} answerSelection
        canReadAloud={surface !== 'mini-chat' && canReadAloud} />;
}
