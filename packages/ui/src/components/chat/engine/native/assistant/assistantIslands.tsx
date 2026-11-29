import React from 'react';
import { toast } from 'sonner';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { useGuestActions } from '@/hooks/useGuestSurfaces';
import { getContextObligatoryMessages } from '@/lib/contextObligatoryMessages';
import { isVSCodeRuntime } from '@/lib/desktop';
import { buildGuestMessageItem, guestMessageActionsFor } from '@/lib/guests/actions';
import { runGuestAction } from '@/lib/guests/run-action';
import { useI18n } from '@/lib/i18n';
import { lazyWithChunkRecovery } from '@/lib/chunkLoadRecovery';
import { onEachFrame } from '@/lib/timing/onEachFrame';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { setContextObligatoryMessage } from '@/sync/session-actions';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useChatColumnActions } from '../../../chatColumnSession';
import type { ChatMessageEntry } from '../../../lib/turns/types';
import { AssistantMessageBody, type AssistantBodySlots } from '../../../message/body/AssistantMessageBody';
import type { MessageBodyProps, MessageExtraAction } from '../../../message/body/messageBodyProps';
import { MessageSliceContext } from '../../../message/messageSliceContext';
import { TextSelectionMenu } from '../../../message/TextSelectionMenu';
import type { ToolPopupContent } from '../../../message/types';
import { useCopyMessageLink } from '../../../message/useCopyMessageLink';
import { useMessageSelectionEntry } from '../../../messageSelection/useMessageSelectionEntry';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';
import type { AssistantRowValues } from './assistantParts';

type ControlProps = Pick<MessageBodyProps,
    'parts' | 'isMessageCompleted' | 'messageFinish' | 'messageCompletedAt' | 'messageCreatedAt'
    | 'isMobile' | 'alwaysShowActions' | 'hasTouchInput' | 'hasTextContent' | 'onCopyMessage'
    | 'onCopyTurn' | 'onShowPopup' | 'turnGroupingContext' | 'reviewTransferDirection' | 'footerProviderID'
    | 'footerModelName' | 'footerAgentName' | 'footerVariant' | 'errorMessage'
> & {
    sessionId: string;
    messageId: string;
    slice: AssistantRowValues['slice'];
    slots: AssistantBodySlots;
    readMessage: () => ChatMessageEntry;
};

const noToolIds = new Set<string>();
const noop = () => {};

export function AssistantSelectionMenu({ contentRef, messageId }: {
    contentRef: AssistantBodySlots['contentRef'];
    messageId: string;
}) {
    const canReadAloud = useConfigStore((state) => state.showMessageTTSButtons);
    const surface = useChatSurfaceMode();
    return <TextSelectionMenu containerRef={contentRef} readingKey={messageId} canReadAloud={surface !== 'mini-chat' && canReadAloud} />;
}

export function AssistantControls({ sessionId, messageId, slice, slots, readMessage, ...props }: ControlProps) {
    const { t } = useI18n();
    const { focusInput } = useChatColumnActions();
    const onCopyLink = useCopyMessageLink(sessionId, messageId);
    const { onSelectMessages } = useMessageSelectionEntry({
        sessionId, messageId, isUser: false, turnId: props.turnGroupingContext?.turnId, hasTextContent: Boolean(props.hasTextContent),
    });
    const contextPinned = useGlobalSessionsStore((state) =>
        getContextObligatoryMessages(state.entityById.get(sessionId)).some((entry) => entry.id === messageId));
    const [contextPinPending, setPinPending] = React.useState(false);
    const pinRequest = React.useRef(false);
    const togglePin = async () => {
        const createdAt = props.messageCreatedAt;
        if (!sessionId || !createdAt || pinRequest.current) return;
        pinRequest.current = true;
        setPinPending(true);
        try {
            const directory = useSessionUIStore.getState().getDirectoryForSession(sessionId);
            await setContextObligatoryMessage(sessionId, directory, { id: messageId, createdAt, role: 'assistant' }, !contextPinned);
            onEachFrame(() => {
                focusInput();
                return false;
            });
        } catch (error) {
            console.error('[chat-message] failed to update context pin', error);
            toast.error(t('chat.messageBody.actions.contextPinFailed'));
        } finally {
            pinRequest.current = false;
            setPinPending(false);
        }
    };
    const guests = useGuestActions();
    const extraActions = React.useMemo<MessageExtraAction[] | undefined>(() => {
        if (!sessionId || guests.length === 0) return undefined;
        const entries = guestMessageActionsFor(guests, 'assistant');
        if (entries.length === 0) return undefined;
        return entries.map((entry) => ({
            id: `guest:${entry.guest.id}:${entry.action.id}`,
            label: entry.action.label,
            icon: <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} className="size-3.5" />,
            onSelect: () => {
                const sessionTitle = useGlobalSessionsStore.getState().entityById.get(sessionId)?.title ?? null;
                const directory = useSessionUIStore.getState().getDirectoryForSession(sessionId);
                const item = buildGuestMessageItem(entry.action.id, { sessionId, sessionTitle, directory }, readMessage());
                void runGuestAction(entry, item, t);
            },
        }));
    }, [guests, readMessage, sessionId, t]);

    return (
        <MessageSliceContext.Provider value={slice ?? null}>
            <AssistantMessageBody
                {...props}
                sessionId={sessionId}
                messageId={messageId}
                nativeSlots={slots}
                copiedCode={null}
                onCopyCode={noop}
                expandedTools={noToolIds}
                onToggleTool={noop}
                allowAnimation={false}
                streamPhase="completed"
                onCopyLink={onCopyLink}
                contextPinned={contextPinned}
                contextPinPending={contextPinPending}
                onToggleContextPin={!isVSCodeRuntime() && props.messageCreatedAt ? togglePin : undefined}
                extraActions={extraActions}
                onSelectMessages={onSelectMessages}
            />
        </MessageSliceContext.Provider>
    );
}

const ToolOutputDialog = lazyWithChunkRecovery(() => import('../../../message/ToolOutputDialog'));

export function AssistantPopup({ content, isMobile, onOpenChange }: { content: ToolPopupContent; isMobile: boolean; onOpenChange: (open: boolean) => void }) {
    return (
        <React.Suspense fallback={null}>
            <ToolOutputDialog
                popup={content}
                onOpenChange={onOpenChange}
                isMobile={isMobile}
            />
        </React.Suspense>
    );
}
