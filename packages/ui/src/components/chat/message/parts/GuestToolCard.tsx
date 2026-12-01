import React from 'react';
import type { GuestTone } from '@openchamber/sdk';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { toast } from '@/components/ui';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { openGuestWithItem } from '@/lib/guests/dialog-store';
import { useGuestScopeStore } from '@/lib/guests/folders';
import { guestPackageIconSrc, resolveGuestIconName } from '@/lib/guests/icon';
import { guestPanelOpensHere } from '@/lib/guests/phone';
import { useGuestsStore } from '@/lib/guests/store';
import { useI18n } from '@/lib/i18n';
import type { GuestToolCardResult, GuestToolCardView } from '@/lib/guests/tool-presentation';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { cn } from '@/lib/utils';

import { guestPanelHiddenHere } from '../../markdown/guestLinkClick';
import { ChatExternalLink } from './ChatExternalLink';

const STATUS_TONE_CLASS = {
    neutral: 'oc-tile-inset text-muted-foreground',
    info: 'bg-[var(--status-info-background)] text-[var(--status-info-text)]',
    success: 'bg-[var(--status-success-background)] text-[var(--status-success-text)]',
    warning: 'bg-[var(--status-warning-background)] text-[var(--status-warning-text)]',
    error: 'bg-[var(--status-error-background)] text-[var(--status-error-text)]',
} satisfies Record<GuestTone, string>;

type CardOpener = {
    icon: IconName;
    iconSrc: string | undefined;
    open: (value: string) => void;
};

const useCardOpener = (guestId: string, tool: string): CardOpener | null => {
    const { t } = useI18n();
    const guest = useGuestsStore((state) => state.guests.find((entry) => entry.id === guestId));
    const scopePaths = useGuestScopeStore((state) => state.paths);
    const directory = useEffectiveDirectory() ?? '';
    return React.useMemo(() => {
        if (!guest || !guestPanelOpensHere(guest) || guestPanelHiddenHere(guest, scopePaths) !== null) return null;
        return {
            icon: resolveGuestIconName(guest.icon),
            iconSrc: guestPackageIconSrc(guest.id, guest.icon, getRuntimeUrlResolver().authenticatedAsset),
            open: (value) => {
                if (!openGuestWithItem(guest, { kind: 'tool', tool, value }, directory)) {
                    toast.info(t('chat.guestLink.noProject', { name: guest.name }));
                }
            },
        };
    }, [directory, guest, scopePaths, t, tool]);
};

const stopPointer = (event: React.PointerEvent) => event.stopPropagation();

const StatusBadge: React.FC<{ status: NonNullable<GuestToolCardView['status']> }> = ({ status }) => (
    <span
        dir="auto"
        className={cn('max-w-[45%] shrink-0 truncate rounded px-1.5 py-0.5 typography-micro font-medium', STATUS_TONE_CLASS[status.tone])}
        title={status.text}
    >
        {status.text}
    </span>
);

const SingleCard: React.FC<{ card: GuestToolCardView; opener: CardOpener | null }> = ({ card, opener }) => {
    const open = card.open;
    const hasOpen = opener !== null && open !== null;
    const hasHeader = card.label !== null || card.status !== null;
    const hasBody = card.title !== null || card.fields.length > 0 || card.link !== null || hasOpen;

    return (
        <div className="oc-tile w-full max-w-[560px] overflow-hidden rounded-lg">
            {hasHeader ? (
                <div className={cn('flex items-center gap-2 px-3 py-2', hasBody && 'border-b border-edge')}>
                    <span dir="auto" className="min-w-0 flex-1 truncate oc-ui-start-align font-mono typography-code text-muted-foreground" title={card.label ?? undefined}>
                        {card.label}
                    </span>
                    {card.status ? <StatusBadge status={card.status} /> : null}
                </div>
            ) : null}
            {hasBody ? (
                <div className="flex flex-col gap-3 px-3 py-3">
                    {card.title !== null ? (
                        <div dir="auto" className="oc-ui-start-align typography-ui-label font-semibold text-foreground [overflow-wrap:anywhere]">{card.title}</div>
                    ) : null}
                    {card.fields.length > 0 ? (
                        <dl className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-4 gap-y-2.5">
                            {card.fields.map((field, index) => (
                                <div key={index} className="min-w-0">
                                    <dt dir="auto" className="truncate oc-ui-start-align typography-micro uppercase tracking-[0.12em] text-muted-foreground">{field.label}</dt>
                                    <dd dir="auto" className="oc-ui-start-align typography-meta text-foreground [overflow-wrap:anywhere]">{field.value}</dd>
                                </div>
                            ))}
                        </dl>
                    ) : null}
                    {card.link || hasOpen ? (
                        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                            {opener && open ? (
                                <button
                                    type="button"
                                    className="inline-flex max-w-full items-center gap-1 typography-meta text-primary hover:underline"
                                    onPointerDown={stopPointer}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        opener.open(open.value);
                                    }}
                                >
                                    <GuestIcon icon={opener.icon} iconSrc={opener.iconSrc} className="size-3 shrink-0" />
                                    <span dir="auto" className="truncate">{open.label}</span>
                                </button>
                            ) : null}
                            {card.link ? (
                                <ChatExternalLink
                                    href={card.link.url}
                                    title={card.link.url}
                                    className="inline-flex max-w-full items-center gap-1 typography-meta text-primary hover:underline"
                                    onPointerDown={stopPointer}
                                >
                                    <span dir="auto" className="truncate">{card.link.label}</span>
                                    <Icon name="external-link" className="h-3 w-3 shrink-0" />
                                </ChatExternalLink>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
};

const ListRow: React.FC<{ row: GuestToolCardView; last: boolean; opener: CardOpener | null }> = ({ row, last, opener }) => {
    const field = row.fields[0];
    const fieldTitle = field ? `${field.label}: ${field.value}` : undefined;
    const fieldLeads = row.title === null && field !== undefined;
    const open = row.open;
    return (
        <li className={cn('flex items-center gap-3 px-3 py-2', !last && 'border-b border-edge')}>
            {row.label !== null ? (
                <span dir="auto" className="max-w-[35%] shrink-0 truncate font-mono typography-code text-muted-foreground" title={row.label}>{row.label}</span>
            ) : null}
            <span dir="auto" className="min-w-0 flex-1 truncate oc-ui-start-align typography-meta text-foreground" title={fieldLeads ? fieldTitle : row.title ?? undefined}>
                {fieldLeads ? field.value : row.title}
            </span>
            {field && !fieldLeads ? (
                <span
                    dir="auto"
                    className="hidden max-w-[30%] shrink-0 truncate typography-meta text-muted-foreground @[420px]:inline"
                    title={fieldTitle}
                >
                    {field.value}
                </span>
            ) : null}
            {row.status ? <StatusBadge status={row.status} /> : null}
            {opener && open ? (
                <HoverTooltip label={open.label}>
                    <button
                        type="button"
                        aria-label={`${open.label}: ${row.label ?? row.title ?? field?.value ?? open.value}`}
                        className="-my-1 inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
                        onPointerDown={stopPointer}
                        onClick={(event) => {
                            event.stopPropagation();
                            opener.open(open.value);
                        }}
                    >
                        <GuestIcon icon={opener.icon} iconSrc={opener.iconSrc} className="size-3.5" />
                    </button>
                </HoverTooltip>
            ) : null}
        </li>
    );
};

export const GuestToolCard: React.FC<{ result: GuestToolCardResult; guestId: string; tool: string }> = ({ result, guestId, tool }) => {
    const { t } = useI18n();
    const opener = useCardOpener(guestId, tool);
    if (result.kind === 'card') return <SingleCard card={result.card} opener={opener} />;

    return (
        <div className="@container flex w-full flex-col gap-1">
            <ul className="oc-tile overflow-hidden rounded-lg">
                {result.rows.map((row, index) => (
                    <ListRow key={index} row={row} last={index === result.rows.length - 1} opener={opener} />
                ))}
            </ul>
            {result.hidden > 0 ? (
                <div className="typography-micro text-muted-foreground">
                    {t('chat.toolPart.moreRows', { count: result.hidden })}
                </div>
            ) : null}
        </div>
    );
};
