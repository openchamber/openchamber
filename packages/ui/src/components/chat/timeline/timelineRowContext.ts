import type { ChatMessageEntry } from '../lib/turns/types';
import type { ReviewTransferDirection } from '@/lib/reviewFlow';
import type { StreamPhase } from '../message/types';
import type { LiveTailStore } from './liveTailStore';
import type { ToggleTurnActivity } from './types';

export type TimelineRowContextValue = {
    scrollToBottom?: () => void;
    onToggleTurnActivity: ToggleTurnActivity;
    shouldAnimateUserMessage: (message: ChatMessageEntry) => boolean;
    onUserAnimationConsumed: (messageId: string) => void;
    reviewTransferDirection?: ReviewTransferDirection | null;
    streamingTailKey: string | null;
    liveTail: LiveTailStore;
    sessionIsWorking: boolean;
    activeStreamingMessageId: string | null;
    activeStreamingPhase: StreamPhase | null;
};
