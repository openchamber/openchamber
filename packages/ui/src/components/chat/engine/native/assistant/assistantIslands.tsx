import { useConfigStore } from '@/stores/useConfigStore';
import { TextSelectionMenu } from '../../../message/TextSelectionMenu';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';

export function AssistantSelectionMenu({ contentRef, messageId }: {
    contentRef: { current: HTMLDivElement | null };
    messageId: string;
}) {
    const canReadAloud = useConfigStore((state) => state.showMessageTTSButtons);
    const surface = useChatSurfaceMode();
    return <TextSelectionMenu containerRef={contentRef} readingKey={messageId} canReadAloud={surface !== 'mini-chat' && canReadAloud} />;
}
