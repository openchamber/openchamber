import React from 'react';
import { useChatActionUnavailable } from '@/components/connection/connectionRecovery';
import { Icon } from '@/components/icon/Icon';
import { StopIcon } from '@/components/icons/StopIcon';
import { useActivityCardDismiss } from '@/hooks/useActivityCard';
import { useActivityRow, useGiveWayToActivityCard, useReportModelNamedBelow } from '@/hooks/useActivityRow';
import { useBackLayerDismiss } from '@/hooks/useBackLayerDismiss';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { SessionDetails } from './SessionDetails';
import { useSessionNames } from './useReadOnlySessionMeta';
import './readOnlyPhoneNotice.css';

export const ReadOnlyPhoneNotice: React.FC<{
    sessionId: string | null;
    directory: string | undefined;
    folderInBanner: boolean;
    archivedSpace: boolean;
    text: string;
    onStop?: () => void;
    action?: React.ReactNode;
    recording?: React.ReactNode;
}> = ({ sessionId, directory, folderInBanner, archivedSpace, text, onStop, action, recording }) => {
    const { t } = useI18n();
    const { keepFocusOf } = useActivityRow();
    const offline = useChatActionUnavailable();
    const id = React.useId();
    const { agentName, modelName } = useSessionNames({ sessionId, directory, childrenOnly: false });
    useReportModelNamedBelow(modelName ? sessionId : null);
    const anchor = React.useRef<HTMLDivElement>(null);
    const toggle = React.useRef<HTMLButtonElement>(null);
    const attachToggle = React.useCallback((node: HTMLButtonElement | null) => {
        toggle.current = node;
        return keepFocusOf(node);
    }, [keepFocusOf]);
    const [openedFor, setOpenedFor] = React.useState<string | null>(null);
    if (openedFor !== null && openedFor !== sessionId) setOpenedFor(null);
    const open = Boolean(agentName || modelName) && openedFor !== null && openedFor === sessionId;
    const hide = React.useCallback(() => setOpenedFor(null), []);
    const close = React.useCallback(() => {
        if (anchor.current?.querySelector('[data-session-details]')?.contains(document.activeElement)) toggle.current?.focus({ preventScroll: true });
        setOpenedFor(null);
    }, []);
    const closeFromWindow = () => {
        toggle.current?.focus({ preventScroll: true });
        setOpenedFor(null);
    };
    useActivityCardDismiss(anchor, { open, onEscape: close, onOutside: hide });
    useGiveWayToActivityCard(close);
    useBackLayerDismiss(open, close);

    const offlineNote = onStop && offline ? t('connection.unavailable.reconnectToStop') : null;
    const hasActions = Boolean(action || onStop);
    const line = agentName || modelName ? (
        <>
            <span className="flex min-w-0 overflow-clip whitespace-nowrap">
                {agentName ? <span dir="auto" className="min-w-0 truncate text-foreground">{agentName}</span> : null}
                {modelName ? (
                    <span className={cn('flex min-w-0 overflow-clip', agentName && 'shrink-[1000000]')}>
                        {agentName ? <span className="shrink-0 whitespace-pre">{' · '}</span> : null}
                        <span dir="auto" className="min-w-0 truncate">{modelName}</span>
                    </span>
                ) : null}
            </span>
            <Icon name="information" className={cn('size-3.5 shrink-0', open && 'text-foreground')} aria-hidden="true" />
        </>
    ) : null;

    return (
        <div className="relative z-30">
            <div ref={keepFocusOf} data-composer-transient="" data-readonly-notice="" className="chat-input-column text-[length:var(--text-ui-label)] text-muted-foreground">
                {recording ? <div ref={keepFocusOf} className="flex min-h-11 min-w-0 items-center gap-1.5 ps-1.5 pe-2 text-[length:var(--text-micro)]">{recording}</div> : null}
                <div className="flex min-h-12 flex-wrap items-center ps-1.5 pe-3.5 pt-1">
                    <div className="flex min-w-0 flex-auto items-start gap-3 py-1 leading-5">
                        <span className="flex h-5 shrink-0 items-center"><Icon name="lock" className="size-4" aria-hidden="true" /></span>
                        <div className="oc-readonly-words min-w-0 flex-auto [overflow-wrap:anywhere]">
                            {line ? (
                                <div ref={anchor}>
                                    <button
                                        type="button"
                                        ref={attachToggle}
                                        id={`${id}-names`}
                                        data-session-details-toggle=""
                                        onClick={() => setOpenedFor(open ? null : sessionId)}
                                        aria-expanded={open}
                                        aria-describedby={`${id}-opens`}
                                        aria-controls={open ? id : undefined}
                                        className="oc-control-focus relative min-h-0! cursor-pointer rounded-sm outline-none touch-manipulation after:absolute after:inset-x-0 after:-top-2 after:-bottom-3.5 flex w-full min-w-0 items-center gap-1.5 text-start text-[length:var(--text-ui-label)] leading-5"
                                    >
                                        {line}
                                    </button>
                                    <span id={`${id}-opens`} hidden>{t('chat.permissionCard.showDetails')}</span>
                                    {open && sessionId ? (
                                        <SessionDetails id={id} namesId={`${id}-names`} sessionId={sessionId} directory={directory} folderInBanner={folderInBanner} archivedSpace={archivedSpace} onClose={closeFromWindow} />
                                    ) : null}
                                </div>
                            ) : null}
                            <div data-readonly-reason="" className={line ? 'text-[length:var(--text-micro)] leading-snug' : undefined} data-beside-actions={hasActions ? text : undefined}>
                                <div>{text}</div>
                            </div>
                            {offlineNote ? <div id={`${id}-offline`} className="text-[length:var(--text-micro)] leading-snug">{offlineNote}</div> : null}
                        </div>
                    </div>
                    {hasActions ? (
                        <div className={cn('ms-auto flex h-12 max-w-full min-w-0 items-center gap-1 self-end empty:hidden [&>span]:min-w-0 [&>span]:shrink', !onStop && '-me-2.5')}>
                            {action}
                            {onStop ? (
                                <button
                                    type="button"
                                    ref={keepFocusOf}
                                    onClick={onStop}
                                    disabled={offline}
                                    className="oc-control-focus flex size-8 shrink-0 cursor-pointer items-center justify-end rounded-md outline-none disabled:cursor-not-allowed disabled:opacity-50"
                                    aria-label={t('chat.chatInput.actions.stopGeneratingAria')}
                                    aria-describedby={offlineNote ? `${id}-offline` : undefined}
                                >
                                    <span className="oc-action-disc size-7" data-idle="">
                                        <StopIcon className="size-4 text-[var(--status-error)]" />
                                    </span>
                                </button>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
};
