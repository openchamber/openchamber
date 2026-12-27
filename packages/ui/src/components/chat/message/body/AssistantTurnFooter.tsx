import React from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { isElectronShell } from '@/lib/desktopRuntime';
import { attachFooterMenu, compactFooterMenu, footerMenuKey, type MenuOpenKey } from './compactFooterMenu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { MobileSheetRow } from '@/components/ui/MobileSheetList';
import { Icon } from '@/components/icon/Icon';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import type { TurnGroupingContext } from '../../lib/turns/types';
import { useI18n } from '@/lib/i18n';
import { agentLabelById } from '@/lib/agentLabel';
import { useChatTranscriptDirectory } from '@/components/chat/chatColumnSession';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { AgentModelIcon } from './AgentModelIcon';
import { MESSAGE_FOOTER_CONTAINER_STYLE } from './messageBodyStyles';
import { TurnChangedFilePills } from './TurnChangedFilePills';
import type { FooterSheetAction } from './useFooterSheetActions';

function CompactFooterActions({ label, actions, timestamp, sheetOpen, openSheet }: {
    timestamp: string | null;
    label: string;
    actions: FooterSheetAction[];
    sheetOpen: boolean;
    openSheet: () => void;
}) {
    const [menu, setMenu] = React.useState<{ anchor: HTMLButtonElement; key?: MenuOpenKey } | null>(null);
    const desktop = isElectronShell();
    const close = () => {
        menu?.anchor.removeAttribute('aria-controls');
        setMenu(null);
    };
    return <>
        <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            aria-label={label}
            aria-haspopup={desktop ? (sheetOpen ? 'dialog' : 'menu') : undefined}
            aria-expanded={desktop ? !!menu || sheetOpen : undefined}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
                const key = desktop && footerMenuKey(event.nativeEvent);
                if (!key) return;
                event.preventDefault();
                event.stopPropagation();
                setMenu({ anchor: event.currentTarget, key });
            }}
            onClick={(event) => {
                event.stopPropagation();
                if (menu) close();
                else if (compactFooterMenu(event.nativeEvent) === 'sheet') openSheet();
                else setMenu({ anchor: event.currentTarget, key: event.detail === 0 ? 'ArrowDown' : undefined });
            }}
            data-message-action-group="true"
        >
            <Icon name="more" className="h-3.5 w-3.5" />
        </Button>
        {menu ? (
            <DropdownMenu defaultOpen onOpenChange={(open) => { if (!open) close(); }}>
                <DropdownMenuContent anchor={menu.anchor} align="end" aria-label={label} finalFocus={{ current: menu.anchor }}
                    ref={(popup) => attachFooterMenu(menu.anchor, popup, menu.key)} onPointerDown={(event) => event.stopPropagation()}>
                    {timestamp ? <div className="px-2 py-1 typography-meta text-muted-foreground">{timestamp}</div> : null}
                    {actions.map((action) => (
                        <DropdownMenuItem key={action.id} className="typography-meta" disabled={action.disabled} onSelect={action.onSelect}>
                            <span className="flex size-4 shrink-0 items-center justify-center">{action.icon}</span>
                            {action.label}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
        ) : null}
    </>;
}

export const AssistantTurnFooter = ({
    footerFactsRef,
    footerModelName,
    footerProviderID,
    footerAgentName,
    footerEffortLabel,
    turnDurationText,
    footerTimestamp,
    alwaysShowMessageActions,
    isTouchContext,
    actionSheetOpen,
    setActionSheetOpen,
    actionButtons,
    isMiniChatSurface,
    isLastAssistantInTurn,
    hasStopFinish,
    turnGroupingContext,
    footerSheetActions,
}: {
    footerFactsRef: React.RefObject<HTMLDivElement | null>;
    footerModelName: string | undefined;
    footerProviderID: string | null | undefined;
    footerAgentName: string | undefined;
    footerEffortLabel: string | null;
    turnDurationText: string | undefined;
    footerTimestamp: string | null;
    alwaysShowMessageActions: boolean;
    isTouchContext: boolean;
    actionSheetOpen: boolean;
    setActionSheetOpen: (open: boolean) => void;
    actionButtons: React.ReactNode;
    isMiniChatSurface: boolean;
    isLastAssistantInTurn: boolean;
    hasStopFinish: boolean;
    turnGroupingContext: TurnGroupingContext | undefined;
    footerSheetActions: FooterSheetAction[];
}) => {
    const { t } = useI18n();
    const directory = useChatTranscriptDirectory();
    const agents = useConfigStore((state) => selectConfigAgentsForDirectory(state, directory));
    const footerAgentLabel = footerAgentName ? agentLabelById(agents, footerAgentName, t) : undefined;
    const facts = <>
        {footerModelName ? (
            <span className="flex min-w-0 shrink items-center gap-1.5">
                {footerProviderID ? (
                    <ProviderLogo
                        providerId={footerProviderID}
                        alt=""
                        fallback={<AgentModelIcon agentName={footerAgentName} />}
                        tint
                        className="size-[0.8125rem] flex-shrink-0 text-muted-foreground [&:is(img)]:grayscale [&:is(img)]:opacity-60"
                    />
                ) : (
                    <AgentModelIcon agentName={footerAgentName} />
                )}
                <span data-fact-model className="truncate">{footerModelName}</span>
                {footerEffortLabel ? <span data-fact-priority="0" className="-ms-0.5 shrink-0">/ {footerEffortLabel}</span> : null}
            </span>
        ) : null}
        {footerAgentLabel ? (
            <span data-fact-priority="1" className="message-footer__fact">
                <span className="opacity-60" aria-hidden>·</span>
                {footerAgentLabel}
            </span>
        ) : null}
        {turnDurationText ? (
            <Tooltip>
                <TooltipTrigger asChild>
                    <span className="message-footer__fact tabular-nums">
                        {footerModelName || footerAgentName ? <span className="opacity-60" aria-hidden>·</span> : null}
                        {turnDurationText}
                    </span>
                </TooltipTrigger>
                {footerTimestamp ? <TooltipContent sideOffset={6}>{footerTimestamp}</TooltipContent> : null}
            </Tooltip>
        ) : null}
    </>;
    const touchActions = alwaysShowMessageActions || isTouchContext;
    const sheet = (
        <MobileOverlayPanel
            open={actionSheetOpen}
            onClose={() => setActionSheetOpen(false)}
            title={t('chat.messageBody.actions.moreActions')}
        >
            {footerTimestamp ? (
                <div className="mb-1 flex items-center gap-2.5 border-b border-edge-muted px-2 pb-2 typography-meta text-muted-foreground">
                    <Icon name="time" className="size-4" />
                    <span>{footerTimestamp}</span>
                </div>
            ) : null}
            {footerSheetActions.map((action) => (
                <MobileSheetRow
                    key={action.id}
                    disabled={action.disabled}
                    leading={<span className="flex size-4 flex-shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4">{action.icon}</span>}
                    onClick={() => {
                        setActionSheetOpen(false);
                        action.onSelect();
                    }}
                >
                    {action.label}
                </MobileSheetRow>
            ))}
        </MobileOverlayPanel>
    );
    return (
        <div data-message-footer="" className="mt-2 mb-1 flex flex-col gap-y-1.5" style={MESSAGE_FOOTER_CONTAINER_STYLE}>
            <div className="flex items-center gap-3">
                <div ref={footerFactsRef} className="message-footer__facts whitespace-nowrap typography-meta text-muted-foreground">
                    {facts}
                </div>
                {touchActions ? (
                    <CompactFooterActions label={t('chat.messageBody.actions.moreActions')} actions={footerSheetActions}
                        timestamp={footerTimestamp} sheetOpen={actionSheetOpen} openSheet={() => setActionSheetOpen(true)} />
                ) : (
                    <div className={TURN_ACTION_GROUP_CLASS} data-message-action-group="true">
                        {actionButtons}
                    </div>
                )}
            </div>
            {!isMiniChatSurface && isLastAssistantInTurn && hasStopFinish ? (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <TurnChangedFilePills
                        files={turnGroupingContext?.changedFiles}
                        turnId={turnGroupingContext?.snapshotTurnId}
                        isLatestTurn={turnGroupingContext?.isLatestTurn === true}
                    />
                </div>
            ) : null}
            {sheet}
        </div>
    );
};

export const TURN_ACTION_GROUP_CLASS = 'flex shrink-0 items-center gap-1.5 pointer-events-none opacity-0 transition-opacity duration-150 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 group-hover/message:pointer-events-auto group-hover/message:opacity-100 has-[[data-popup-open]]:pointer-events-auto has-[[data-popup-open]]:opacity-100 [&_button]:!size-[1.625rem] [&_svg]:!size-[0.8125rem]';
