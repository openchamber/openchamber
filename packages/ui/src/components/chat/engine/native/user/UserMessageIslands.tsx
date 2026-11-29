import React from 'react';
import { toast } from 'sonner';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { useGuestActions } from '@/hooks/useGuestSurfaces';
import { useClipboardTextCopy } from '@/hooks/useClipboardTextCopy';
import { usePublishNativeValue } from '@/hooks/usePublishNativeValue';
import { getContextObligatoryMessages } from '@/lib/contextObligatoryMessages';
import { isVSCodeRuntime } from '@/lib/desktop';
import { buildGuestMessageItem, guestMessageActionsFor } from '@/lib/guests/actions';
import { runGuestAction } from '@/lib/guests/run-action';
import { useI18n } from '@/lib/i18n';
import { lazyWithChunkRecovery } from '@/lib/chunkLoadRecovery';
import type { Session } from '@/lib/opencode/model';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSnippetsStore } from '@/stores/useSnippetsStore';
import { useUIStore } from '@/stores/useUIStore';
import { setContextObligatoryMessage } from '@/sync/session-actions';
import { useSessionSelector } from '@/sync/sync-context';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useChatColumnActions } from '../../../chatColumnSession';
import { UserMessageBody } from '../../../message/body/UserMessageBody';
import type { ToolPopupContent } from '../../../message/types';
import type { UserMessageInput } from './userMessage';

const ToolOutputDialog = lazyWithChunkRecovery(() => import('../../../message/ToolOutputDialog'));
const NO_PARTS: UserMessageInput['message']['parts'] = [];
export type PopupRef = React.RefObject<((content: ToolPopupContent) => void) | null>;

export function UserMessageActions({
    message, text, createdAt, historyActionsLocked, pending, isMobile, alwaysShowActions,
    hasTouchInput, selectMessages, popupRef,
}: {
    message: UserMessageInput['message'];
    text: string;
    createdAt: number | null;
    historyActionsLocked: boolean;
    pending: boolean;
    isMobile: boolean;
    alwaysShowActions: boolean;
    hasTouchInput: boolean;
    selectMessages?: () => void;
    popupRef: PopupRef;
}) {
    const { t } = useI18n();
    const { id, sessionID: sessionId } = message.info;
    const { focusInput } = useChatColumnActions();
    const pinned = useGlobalSessionsStore((state) => getContextObligatoryMessages(state.entityById.get(sessionId)).some((entry) => entry.id === id));
    const [pinPending, setPinPending] = React.useState(false);
    const pinInFlight = React.useRef(false);
    const { copy, copied } = useClipboardTextCopy(text);

    const togglePin = React.useCallback(async () => {
        if (!sessionId || !createdAt || pinInFlight.current) return;
        pinInFlight.current = true;
        setPinPending(true);
        try {
            const directory = useSessionUIStore.getState().getDirectoryForSession(sessionId);
            await setContextObligatoryMessage(sessionId, directory, { id, createdAt, role: 'user' }, !pinned);
            onNextFrame(focusInput);
        } catch (error) {
            console.error('[chat-message] failed to update context pin', error);
            toast.error(t('chat.messageBody.actions.contextPinFailed'));
        } finally {
            pinInFlight.current = false;
            setPinPending(false);
        }
    }, [createdAt, focusInput, id, pinned, sessionId, t]);

    const guestActions = useGuestActions();
    const extraActions = React.useMemo(() => sessionId ? guestMessageActionsFor(guestActions, 'user').map((entry) => ({
        id: `guest:${entry.guest.id}:${entry.action.id}`,
        label: entry.action.label,
        icon: <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} className="size-3.5" />,
        onSelect: () => {
            const sessionTitle = useGlobalSessionsStore.getState().entityById.get(sessionId)?.title ?? null;
            const directory = useSessionUIStore.getState().getDirectoryForSession(sessionId);
            void runGuestAction(entry, buildGuestMessageItem(entry.action.id, { sessionId, sessionTitle, directory }, message), t);
        },
    })) : [], [guestActions, message, sessionId, t]);

    const [popup, setPopup] = React.useState<ToolPopupContent | null>(null);
    const showPopup = React.useCallback((content: ToolPopupContent) => {
        setPopup(content);
        useUIStore.getState().setImagePreviewOpen(true);
    }, []);
    React.useImperativeHandle(popupRef, () => showPopup, [showPopup]);
    const setPopupOpen = React.useCallback((open: boolean) => {
        setPopup((previous) => previous && { ...previous, open });
        useUIStore.getState().setImagePreviewOpen(open);
    }, []);

    return (
        <>
            <UserMessageBody
                parts={NO_PARTS}
                isPending={pending}
                messageCreatedAt={createdAt}
                isMobile={isMobile}
                alwaysShowActions={alwaysShowActions}
                hasTouchInput={hasTouchInput}
                hasTextContent={text.length > 0}
                onCopyMessage={copy}
                copiedMessage={copied}
                onSaveAsSnippet={() => useSnippetsStore.getState().openQuickCreate({ content: text })}
                onSelectMessages={selectMessages}
                onShowPopup={showPopup}
                onRevert={historyActionsLocked ? undefined : () => {
                    if (sessionId && id) useSessionUIStore.getState().revertToMessage(sessionId, id);
                }}
                onFork={historyActionsLocked ? undefined : () => {
                    if (sessionId && id) useSessionUIStore.getState().forkFromMessage(sessionId, id);
                }}
                contextPinned={pinned}
                contextPinPending={pinPending}
                onToggleContextPin={!historyActionsLocked && !isVSCodeRuntime() && createdAt ? togglePin : undefined}
                userMessagePart="actions"
                extraActions={extraActions}
            />
            {popup && (
                <React.Suspense fallback={null}>
                    <ToolOutputDialog popup={popup} onOpenChange={setPopupOpen} isMobile={isMobile} />
                </React.Suspense>
            )}
        </>
    );
}

const selectTitle = (session: Session | undefined) => session?.title?.trim() || undefined;

export function PromptOriginTitle({ sessionId, onTitle }: {
    sessionId: string;
    onTitle: (title: string | undefined) => void;
}) {
    const title = useSessionSelector(sessionId, undefined, selectTitle);
    usePublishNativeValue(title, onTitle);
    return null;
}
