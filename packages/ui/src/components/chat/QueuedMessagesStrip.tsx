import React, { memo } from 'react';
import {
    DndContext,
    MouseSensor,
    TouchSensor,
    useSensor,
    useSensors,
    closestCenter,
    type DragEndEvent,
    type DragStartEvent,
} from '@dnd-kit/core';
import {
    SortableContext,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { getMessageQueueKey, useMessageQueueStore, type MessageQueueTarget, type PendingQueueDrag, type QueuedMessage } from '@/stores/messageQueueStore';
import { useUIStore } from '@/stores/useUIStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useAgentColors } from '@/hooks/useAgentColors';
import { agentLabel } from '@/lib/agentLabel';
import { useI18n } from '@/lib/i18n';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui';
import { useDeviceInfo } from '@/lib/device';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { getQueuedMessagePreview } from '@/lib/messages/queuedMessagePreview';
import { withAttachmentChips } from './message/parts/attachmentCitationChips';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

const ROW_ACTION_CLASS = 'shrink-0 text-muted-foreground hover:bg-transparent hover:text-foreground';

const QueuedMessageAgentBadge: React.FC<{ agentName: string }> = ({ agentName }) => {
    const { t } = useI18n();
    const getAgentColor = useAgentColors();
    const knownAgent = useConfigStore((state) => state.agents.find((agent) => agent.name === agentName));
    const label = agentLabel(knownAgent ?? { name: agentName, displayName: '' });
    const { color } = getAgentColor(agentName);

    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <span className="flex min-w-0 max-w-[40%] shrink items-center gap-1.5 typography-ui-label font-medium" style={{ color }}>
                    <Icon name="ai-agent" className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{label}</span>
                </span>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>
                {t('chat.queuedMessage.sendsAsAgent', { agent: label })}
            </TooltipContent>
        </Tooltip>
    );
};

interface QueuedMessageRowProps {
    message: QueuedMessage;
    target: MessageQueueTarget;
    composerAgentName: string | null | undefined;
    onEdit: (message: QueuedMessage, held: boolean) => void;
    onSend: (message: QueuedMessage) => void;
    held: boolean;
    lead: React.ReactNode;
}

const QueuedMessageRow: React.FC<QueuedMessageRowProps> = ({ message, target, composerAgentName, onEdit, onSend, held, lead }) => {
    const { t } = useI18n();
    const removeFromQueue = useMessageQueueStore((state) => state.removeFromQueue);
    const updateQueuedItem = useMessageQueueStore((state) => state.updateQueuedItem);
    const isSending = useMessageQueueStore((state) => state.sendingIds[getMessageQueueKey(target)]?.includes(message.id) ?? false);
    const [updating, setUpdating] = React.useState(false);
    const pauseLabel = t(message.paused ? 'chat.queuedMessage.unpause' : 'chat.queuedMessage.pause');
    const firstLine = getQueuedMessagePreview(message);
    const capturedAgentName = message.sendConfig?.agent;
    const attachmentCount = message.attachments?.length ?? 0;
    const attachmentFilenames = React.useMemo(
        () => (message.attachments ?? []).map((file) => file.filename),
        [message.attachments],
    );
    const togglePause = async () => {
        setUpdating(true);
        try {
            await updateQueuedItem(target, message.id, { paused: !message.paused });
        } catch {
            toast.error(t('chat.queuedMessage.toast.updateFailed'));
        } finally {
            setUpdating(false);
        }
    };

    return (
        <>
            {lead}
            {message.goal ? (
                <span
                    role="img"
                    className="flex shrink-0 text-[var(--status-info)]"
                    title={t('chat.queuedMessage.goal')}
                    aria-label={t('chat.queuedMessage.goal')}
                >
                    <Icon name="target-fill" className="size-3.5" aria-hidden="true" />
                </span>
            ) : null}
            <span dir="auto" className="oc-ui-start-align min-w-0 flex-1 truncate text-sm text-foreground">
                {firstLine ? withAttachmentChips(firstLine, attachmentFilenames, `queued-${message.id}`) : t('chat.queuedMessage.empty')}
                {attachmentCount > 0 && (
                    <span className="ms-1 text-muted-foreground">{t('chat.queuedMessage.attachments', { count: attachmentCount })}</span>
                )}
            </span>
            {capturedAgentName && capturedAgentName !== composerAgentName ? (
                <QueuedMessageAgentBadge agentName={capturedAgentName} />
            ) : null}
            {!message.scheduledTask ? (
                <>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={pauseLabel}
                                disabled={isSending || updating}
                                onClick={() => void togglePause()}
                                onMouseDown={(event) => event.preventDefault()}
                                className={cn(ROW_ACTION_CLASS, 'max-md:min-h-9 max-md:min-w-9', message.paused && 'text-[var(--status-warning)]')}
                            >
                                <Icon name={message.paused ? 'play' : 'pause'} className="size-3.5" aria-hidden="true" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top" sideOffset={6}>{pauseLabel}</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={isSending || updating}
                                onClick={() => onEdit(message, held)}
                                onMouseDown={(event) => event.preventDefault()}
                                className={ROW_ACTION_CLASS}
                            >
                                <Icon name="edit" className="size-3.5" aria-hidden="true" />
                                {t('chat.queuedMessage.edit')}
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top" sideOffset={6}>{t(held ? 'chat.queuedMessage.editHeld' : 'contextTooltips.chat.queueEdit')}</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={held || isSending || updating}
                                onClick={() => onSend(message)}
                                onMouseDown={(event) => event.preventDefault()}
                                className={ROW_ACTION_CLASS}
                            >
                                <Icon name="send-plane" className="size-3.5" aria-hidden="true" />
                                {t('chat.queuedMessage.send')}
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top" sideOffset={6}>{t('contextTooltips.chat.queueSend')}</TooltipContent>
                    </Tooltip>
                </>
            ) : null}
            <Tooltip>
                <TooltipTrigger asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeFromQueue(target, message.id)}
                        onMouseDown={(event) => event.preventDefault()}
                        aria-label={t('chat.queuedMessage.removeAria')}
                        className={ROW_ACTION_CLASS}
                    >
                        <Icon name="close" className="size-4" aria-hidden="true" />
                    </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{t('chat.queuedMessage.removeAria')}</TooltipContent>
            </Tooltip>
        </>
    );
};

const ROW_CLASS = 'flex oc-composer-row min-w-0 items-center gap-2 ps-3 pe-1.5';

const SortableQueuedMessageRow = memo((props: Omit<QueuedMessageRowProps, 'lead'>) => {
    const { t } = useI18n();
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.message.id });

    return (
        <div
            ref={setNodeRef}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            className={cn(ROW_CLASS, isDragging && 'relative z-10 opacity-60')}
        >
            <QueuedMessageRow
                {...props}
                lead={(
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <button
                                type="button"
                                {...attributes}
                                {...listeners}
                                className="flex size-3.5 flex-shrink-0 cursor-grab touch-none select-none items-center justify-center text-muted-foreground hover:text-foreground active:cursor-grabbing"
                                aria-label={t('chat.queuedMessage.reorderAria')}
                            >
                                <Icon name="draggable" className="size-3.5" aria-hidden="true" />
                            </button>
                        </TooltipTrigger>
                        <TooltipContent side="top" sideOffset={6}>{t('chat.queuedMessage.reorderAria')}</TooltipContent>
                    </Tooltip>
                )}
            />
        </div>
    );
});

SortableQueuedMessageRow.displayName = 'SortableQueuedMessageRow';

interface QueuedMessagesStripProps {
    target: MessageQueueTarget | null;
    composerAgentName: string | null | undefined;
    onEditMessage: (messageId: string) => void;
    onSendMessage: (messageId: string) => void;
}

const EMPTY_QUEUE: QueuedMessage[] = [];

function QueuedMessageEditor({ target, message, onClose }: {
    target: MessageQueueTarget;
    message: QueuedMessage;
    onClose: () => void;
}) {
    const { t } = useI18n();
    const { isMobile } = useDeviceInfo();
    const [text, setText] = React.useState(message.text);
    const [saving, setSaving] = React.useState(false);
    const save = async () => {
        setSaving(true);
        try {
            await useMessageQueueStore.getState().updateQueuedItem(target, message.id, { text, previousText: message.text });
            onClose();
        } catch {
            toast.error(t('chat.queuedMessage.toast.updateFailed'));
            setSaving(false);
        }
    };
    const close = () => { if (!saving) onClose(); };
    const title = t('chat.queuedMessage.editHeld');
    const description = t('chat.queuedMessage.editHeldDescription');
    const field = (
        <Textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={saving}
            maxLength={200_000}
            aria-label={title}
        />
    );
    const actions = (
        <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={close}>{t('dialog.common.actions.cancel')}</Button>
            <Button type="button" disabled={saving || text === message.text} onClick={() => void save()}>{t('settings.common.actions.saveChanges')}</Button>
        </DialogFooter>
    );
    if (isMobile) {
        return (
            <MobileOverlayPanel open title={title} onClose={close} footer={actions}>
                <p className="mb-3 text-sm text-muted-foreground">{description}</p>
                {field}
            </MobileOverlayPanel>
        );
    }
    return (
        <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
            <DialogContent showCloseButton={false}>
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </DialogHeader>
                {field}
                {actions}
            </DialogContent>
        </Dialog>
    );
}

export const QueuedMessagesStrip = memo(({ target, composerAgentName, onEditMessage, onSendMessage }: QueuedMessagesStripProps) => {
    const { t } = useI18n();
    const expanded = useUIStore((state) => state.messageQueueExpanded);
    const setMessageQueueExpanded = useUIStore((state) => state.setMessageQueueExpanded);
    const listId = React.useId();
    const queueKey = target ? getMessageQueueKey(target) : null;
    const [editing, setEditing] = React.useState<{ queueKey: string; message: QueuedMessage } | null>(null);
    if (editing && editing.queueKey !== queueKey) setEditing(null);
    const queuedMessages = useMessageQueueStore(
        React.useCallback(
            (state) => {
                if (!queueKey) return EMPTY_QUEUE;
                return state.queuedMessages[queueKey] ?? EMPTY_QUEUE;
            },
            [queueKey]
        )
    );
    const reorderQueue = useMessageQueueStore((state) => state.reorderQueue);
    const dragList = React.useRef<HTMLElement | null>(null);
    const activeDrag = React.useRef<{ event: Event; pending?: PendingQueueDrag } | undefined>(undefined);
    const bindDragList = React.useCallback((node: HTMLElement | null) => {
        dragList.current = node;
        if (!node) activeDrag.current = undefined;
    }, []);

    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    );

    const handleDragStart = React.useCallback(({ active, activatorEvent }: DragStartEvent) => {
        if (!target || !(activatorEvent.target instanceof Node) || !dragList.current?.contains(activatorEvent.target)) return;
        activeDrag.current = undefined;
        const id = String(active.id);
        const item = useMessageQueueStore.getState().capturePendingQueueItem(target, id);
        activeDrag.current = { event: activatorEvent, pending: item ? { id, item } : undefined };
    }, [target]);

    const handleDragEnd = React.useCallback((event: DragEndEvent) => {
        const { active, activatorEvent, over } = event;
        const start = activeDrag.current;
        if (!start || start.event !== activatorEvent) return;
        activeDrag.current = undefined;
        if (!over || active.id === over.id || !target) return;
        reorderQueue(target, String(active.id), String(over.id), start.pending);
    }, [target, reorderQueue]);

    const handleEdit = React.useCallback((message: QueuedMessage, held: boolean) => {
        if (held && queueKey) setEditing({ queueKey, message });
        else onEditMessage(message.id);
    }, [onEditMessage, queueKey]);

    const handleSend = React.useCallback((message: QueuedMessage) => {
        onSendMessage(message.id);
    }, [onSendMessage]);

    if (!target) return null;
    const checkpoint = queuedMessages.findIndex((message) => message.paused);

    const queue = queuedMessages.length === 1 ? (
        <div role="group" className={cn(ROW_CLASS, 'border-b border-edge')} aria-label={t('chat.queuedMessage.title')}>
            <QueuedMessageRow
                message={queuedMessages[0]}
                target={target}
                composerAgentName={composerAgentName}
                onEdit={handleEdit}
                onSend={handleSend}
                held={checkpoint === 0}
                lead={<Icon name="time" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            />
        </div>
    ) : queuedMessages.length > 1 ? (
        <div role="group" className="border-b border-edge" aria-label={t('chat.queuedMessage.title')}>
            <div className="flex oc-composer-row items-center ps-3 pe-3">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setMessageQueueExpanded(!expanded)}
                            onMouseDown={(event) => event.preventDefault()}
                            aria-expanded={expanded}
                            aria-controls={expanded ? listId : undefined}
                            className="min-w-0 flex-1 shrink justify-start gap-2 px-0 text-sm font-normal normal-case text-muted-foreground hover:!bg-transparent hover:text-foreground has-[>svg]:px-0"
                        >
                            <Icon name="time" className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="min-w-0 flex-1 truncate text-start">
                                {t('chat.queuedMessage.title')} {queuedMessages.length}
                            </span>
                            {checkpoint >= 0 ? (
                                <span className="flex items-center gap-1">
                                    <Icon name="pause" className="size-3.5 text-[var(--status-warning)]" aria-hidden="true" />
                                    {t('chat.queuedMessage.paused')}
                                </span>
                            ) : null}
                            <Icon name={expanded ? 'arrow-up-s' : 'arrow-down-s'} className="size-4 shrink-0" aria-hidden="true" />
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>{t(expanded ? 'contextTooltips.chat.queueHide' : 'contextTooltips.chat.queueShow')}</TooltipContent>
                </Tooltip>
            </div>
            {expanded ? (
                <DndContext
                    key={queueKey}
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                    onDragCancel={({ activatorEvent }) => {
                        if (activeDrag.current?.event === activatorEvent) activeDrag.current = undefined;
                    }}
                >
                    <SortableContext
                        items={queuedMessages.map((m) => m.id)}
                        strategy={verticalListSortingStrategy}
                    >
                        <ScrollableOverlay ref={bindDragList} id={listId} outerClassName="max-h-40" className="overscroll-contain" disableHorizontal>
                            {queuedMessages.map((message, index) => (
                                <SortableQueuedMessageRow
                                    key={message.id}
                                    message={message}
                                    target={target}
                                    composerAgentName={composerAgentName}
                                    onEdit={handleEdit}
                                    onSend={handleSend}
                                    held={checkpoint >= 0 && index >= checkpoint}
                                />
                            ))}
                        </ScrollableOverlay>
                    </SortableContext>
                </DndContext>
            ) : null}
        </div>
    ) : null;
    return (
        <>
            {queue}
            {editing?.queueKey === queueKey && (
                <QueuedMessageEditor key={editing.message.id} target={target} message={editing.message} onClose={() => setEditing(null)} />
            )}
        </>
    );
});

QueuedMessagesStrip.displayName = 'QueuedMessagesStrip';
