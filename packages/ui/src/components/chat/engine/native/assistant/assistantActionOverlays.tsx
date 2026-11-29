import type { ReactElement } from 'react';
import { Icon } from '@/components/icon/Icon';
import { ArrowsMerge } from '@/components/icons/ArrowsMerge';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { AskOtherModelsDialog } from '@/components/multirun/AskOtherModelsDialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { MobileSheetRow } from '@/components/ui/MobileSheetList';
import type { Session } from '@/lib/opencode/model';
import { buildFooterSheetActions, type FooterSheetAction } from '../../../message/body/useFooterSheetActions';
import type { I18nValue } from '../types';
import type { NativeAssistantEnvironment } from './assistantEnvironment';
import { pressOnAnchor } from '../overlayDismiss';
import { ForkDialog, PlanDialog, type DialogArgs } from './AssistantActionDialogs';

type Environment = NativeAssistantEnvironment['controls'];
type ActionParams = Omit<Parameters<typeof buildFooterSheetActions>[0], 'extraActions'>;
type MenuKind = 'branch' | 'more' | 'guests' | 'sheet';
export type MenuOpenKey = 'ArrowDown' | 'ArrowUp';

export function assistantActionOverlay(kind: MenuKind, anchor: HTMLElement, close: (restore?: boolean) => void, key: MenuOpenKey | undefined, data: {
    t: I18nValue['t']; timestamp: string | null;
    actions: ActionParams;
    guests: Environment['guestActions']; runGuest: (entry: Environment['guestActions'][number]) => void;
    canAsk: boolean; canMultiRun: boolean; ask: () => void; multiRun: () => void;
}): ReactElement {
    const { t, timestamp } = data;
    const extraActions = data.guests.map((entry) => ({
        id: `guest:${entry.guest.id}:${entry.action.id}`,
        label: entry.action.label,
        icon: <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} className="size-3.5" />,
        onSelect: () => data.runGuest(entry),
    }));
    const actions = buildFooterSheetActions({ ...data.actions, extraActions }, t);
    if (kind === 'sheet') return (
        <MobileOverlayPanel open onClose={close} title={t('chat.messageBody.actions.moreActions')}>
            {timestamp ? (
                <div className="mb-1 flex items-center gap-2.5 border-b border-edge-muted px-2 pb-2 typography-meta text-muted-foreground">
                    <Icon name="time" className="size-4" /><span>{timestamp}</span>
                </div>
            ) : null}
            {actions.map((action) => (
                <MobileSheetRow key={action.id} disabled={action.disabled}
                    leading={<span className="flex size-4 flex-shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4">{action.icon}</span>}
                    onClick={() => { action.onSelect(); close(); }}>
                    {action.label}
                </MobileSheetRow>
            ))}
        </MobileOverlayPanel>
    );
    const multiRunItems: FooterSheetAction[] = [];
    if (data.canAsk) multiRunItems.push({ id: 'ask', label: t('chat.messageBody.actions.askOtherModels'), icon: <ArrowsMerge className="h-3.5 w-3.5" />, onSelect: data.ask });
    if (data.canMultiRun) multiRunItems.push({ id: 'multirun', label: t('chat.messageBody.actions.startNewMultiRun'), icon: <ArrowsMerge className="h-3.5 w-3.5" />, onSelect: data.multiRun });
    const items = kind === 'branch' ? [...actions.filter(({ id }) => id === 'fork-from-here' || id === 'fork'), ...multiRunItems]
        : kind === 'guests' ? extraActions : actions.filter((action) => !action.onPointerRow);
    return (
        <DropdownMenu defaultOpen onOpenChange={(open, details) => {
            if (open || pressOnAnchor(anchor, details)) return;
            close(details.reason !== 'outside-press' && details.reason !== 'focus-out');
        }}>
            <DropdownMenuContent anchor={anchor} align="end" finalFocus={false} aria-label={anchor.getAttribute('aria-label') ?? undefined}
                ref={(popup) => {
                    if (!popup?.id || anchor.getAttribute('aria-controls') === popup.id) return;
                    anchor.setAttribute('aria-controls', popup.id);
                    if (key) queueMicrotask(() => {
                        if (!popup.isConnected) return;
                        const items = popup.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])');
                        items[key === 'ArrowUp' ? items.length - 1 : 0]?.focus({ preventScroll: true });
                    });
                }} onPointerDown={(event) => event.stopPropagation()}>
                {items.map((action: FooterSheetAction) => (
                    <DropdownMenuItem key={action.id} className="typography-meta" disabled={action.disabled}
                        onSelect={() => { action.onSelect(); close(); }}>
                        {kind === 'branch' ? action.icon : kind === 'guests' ? (
                            <span className="flex items-center gap-2 min-w-0">
                                <span className="flex size-4 shrink-0 items-center justify-center">{action.icon}</span>
                                <span className="truncate">{action.label}</span>
                            </span>
                        ) : <span className="flex size-4 shrink-0 items-center justify-center">{action.icon}</span>}
                        {kind === 'guests' ? null : action.label}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function assistantActionDialog(kind: 'fork' | 'plan' | { session: Session; turnId: string }, args: DialogArgs) {
    if (kind === 'fork') return <ForkDialog {...args} />;
    if (kind === 'plan') return <PlanDialog {...args} />;
    return <AskOtherModelsDialog open session={kind.session} turnUserMessageId={kind.turnId} onOpenChange={(open) => { if (!open) args.close(); }} />;
}
