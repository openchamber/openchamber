import { useCallback } from 'react';
import type { GuestActionEntry } from '@/lib/guests/actions';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { MobileSheetRow } from '@/components/ui/MobileSheetList';
import { pressOnAnchor } from '../overlayDismiss';
import { onNextFrame } from '@/lib/timing/onNextFrame';

export type UserAction = {
    id: string;
    label: string;
    icon: IconName | GuestActionEntry;
    disabled?: boolean;
    run: () => void;
};

type Props = {
    anchor: HTMLButtonElement;
    sheet: boolean;
    title: string;
    timestamp: string | null;
    actions: UserAction[];
    close: (restoreFocus: boolean) => void;
    initialItem: 'first' | 'last' | undefined;
};

export function UserActionOverlay({ anchor, sheet, title, timestamp, actions, close, initialItem }: Props) {
    const focusInitialItem = useCallback((popup: HTMLDivElement | null) => {
        if (!popup || !initialItem) return;
        return onNextFrame(() => {
            if (!popup.contains(document.activeElement) && document.activeElement !== anchor) return;
            const items = popup.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])');
            (initialItem === 'first' ? items[0] : items[items.length - 1])?.focus();
        });
    }, [anchor, initialItem]);
    const icon = (action: UserAction) => typeof action.icon === 'string'
        ? <Icon name={action.icon} className="h-4 w-4" />
        : <GuestIcon icon={action.icon.icon} iconSrc={action.icon.iconSrc} className="size-3.5" />;

    if (sheet) return (
        <MobileOverlayPanel open title={title} onClose={() => close(true)}>
            {timestamp ? (
                <div className="mb-1 flex items-center gap-2.5 border-b border-edge-muted px-2 pb-2 typography-meta text-muted-foreground">
                    <Icon name="time" className="size-4" />
                    <span>{timestamp}</span>
                </div>
            ) : null}
            {actions.map((action) => (
                <MobileSheetRow key={action.id} disabled={action.disabled}
                    leading={<span className="flex size-4 flex-shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4">{icon(action)}</span>}
                    onClick={() => { close(true); action.run(); }}>
                    {action.label}
                </MobileSheetRow>
            ))}
        </MobileOverlayPanel>
    );

    const menuId = anchor.getAttribute('aria-controls') ?? undefined;
    return (
        <DropdownMenu open onOpenChange={(open, details) => {
            if (open) return;
            if (pressOnAnchor(anchor, details)) return;
            const active = document.activeElement;
            const focusInMenu = active === document.body || Boolean(menuId && document.getElementById(menuId)?.contains(active));
            close(details.reason !== 'focus-out' && (details.reason !== 'outside-press' || focusInMenu));
        }}>
            <DropdownMenuContent anchor={anchor} align="end" aria-labelledby={anchor.id || undefined} aria-label={anchor.id ? undefined : title} finalFocus={false}
                ref={focusInitialItem}
                id={menuId}
                onKeyDownCapture={(event) => {
                    if (event.key !== 'Tab') return;
                    event.stopPropagation();
                    close(true);
                }}
                onPointerDown={(event) => event.stopPropagation()}>
                {actions.map((action) => (
                    <DropdownMenuItem key={action.id} className="typography-meta" disabled={action.disabled} onSelect={action.run}>
                        <span className="flex size-4 shrink-0 items-center justify-center">{icon(action)}</span>
                        {action.label}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
