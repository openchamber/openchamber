import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useActivityPillLayout } from '@/hooks/useActivityPillLayout';
import { useReportActivityCard } from '@/hooks/useActivityRow';
import { ComposerPromptReadOnlyContext } from '@/lib/dictation/composerRecording';
import { useActivityCardDismiss, useActivityCardRoom, useActivitySectionInView } from '@/hooks/useActivityCard';
import { FormDockModeContext } from '../../formsInChat';
import { useShownSession } from '../../column/useShownSession';
import { useMobileAutocompleteMaxHeight } from '../../useMobileAutocompleteMaxHeight';
import { useStableHandler } from '../input/useStableHandler';
import { ActivityDisclosure, Registry } from './activityDisclosure';
import './sessionActivity.css';

const order = ['permission', 'question', 'folder', 'trust', 'machine', 'reverted', 'queue', 'goal', 'review', 'done', 'offer', 'watch', 'wait', 'jobs', 'setup', 'create', 'space', 'agent'] as const;
type Kind = typeof order[number];
type Entry = {
    kind: Kind;
    icon: IconName;
    label: string;
    title?: string;
    color?: string;
    count?: number;
    groupAction?: React.ReactNode;
    attention?: string;
    requestKeys?: string[];
    quick?: React.ReactNode;
    children: React.ReactNode;
};
export type RegisterActivity = (item: Entry) => () => void;

export function ActivityItem(props: Entry) {
    const register = React.useContext(Registry);
    React.useLayoutEffect(() => register?.(props), [register, props]);
    return register ? null : <>{props.children}</>;
}

export function SessionActivity({ enabled, children }: React.PropsWithChildren<{ enabled: boolean }>) {
    const { session, early } = useShownSession();
    const scope = JSON.stringify([getRuntimeKey(), session.directory, session.sessionId]);
    const [registered, setItems] = React.useState<(Entry & { scope: string })[]>([]);
    const register = React.useCallback<RegisterActivity>((entry) => {
        const count = entry.requestKeys?.length;
        const scoped = count && count > 1
            ? { ...entry, scope, count, label: `${entry.label} · ${count}` }
            : { ...entry, scope };
        setItems(previous => [...previous, scoped].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)));
        return () => setItems(previous => previous.filter(item => item !== scoped));
    }, [scope]);
    const items = React.useMemo(() => registered.filter(item => item.scope === scope), [registered, scope]);
    const behindReadOnlyBanner = React.useContext(ComposerPromptReadOnlyContext);
    return (
        <Registry.Provider value={enabled ? register : null}>
            {children}
            {enabled && !behindReadOnlyBanner && registered.length > 0 && (
                <ActivityPanel items={items} segments={items.length ? items : registered} early={early} />
            )}
        </Registry.Provider>
    );
}

function isRequest(item: Entry) {
    return item.kind === 'permission' || item.kind === 'question';
}

function isGrouped(item: Entry) {
    return (item.count ?? 1) > 1;
}

function Mark({ item }: { item: Entry }) {
    return <Icon name={item.icon} aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" style={{ color: item.color }} />;
}

function ActivityPanel({ items, segments, early }: { items: Entry[]; segments: Entry[]; early: boolean }) {
    const { t } = useI18n();
    const id = React.useId();
    const card = React.useRef<HTMLDivElement>(null);
    const anchor = React.useRef<HTMLDivElement>(null);
    const rail = React.useRef<HTMLDivElement>(null);
    const arrow = React.useRef<HTMLButtonElement>(null);
    const switching = !items.length;
    const first = segments[0];
    const onlyDone = segments.length === 1 && first.kind === 'done';
    const [doneFits, setDoneFits] = React.useState(false);
    const [folded, setFolded] = React.useState(0);
    const quickOnly = onlyDone && doneFits;
    const urgent = items.find(item => item.attention);
    const [open, setOpen] = React.useState(Boolean(urgent));
    useMobileAutocompleteMaxHeight(card, open && !switching, undefined, undefined, 'activity');
    const readingHistory = React.useContext(FormDockModeContext) === 'reading';
    useActivityCardRoom(anchor, open && !switching && !quickOnly, readingHistory && items.some(item => item.kind === 'question'));
    const [expanded, setExpanded] = React.useState<Kind[]>(urgent ? [urgent.kind] : []);
    const [target, setTarget] = React.useState<Kind | null>(urgent?.kind ?? null);
    const [current, setCurrent] = React.useState<Kind | null>(urgent?.kind ?? null);
    const reveal = React.useCallback((kind: Kind) => {
        setOpen(true);
        setCurrent(kind);
        setExpanded(prev => prev.includes(kind) ? prev : [...prev, kind]);
        setTarget(kind);
    }, []);
    const attention = urgent?.attention;
    const urgentKind = urgent?.kind;
    const requestKeys = urgent?.requestKeys;
    const lastUrgent = React.useRef({ kind: urgentKind, attention, requestKeys });
    React.useLayoutEffect(() => {
        const previous = lastUrgent.current;
        lastUrgent.current = { kind: urgentKind, attention, requestKeys };
        setExpanded(open => open.every(k => items.some(item => item.kind === k))
            ? open : open.filter(k => items.some(item => item.kind === k)));
        if (switching) {
            setOpen(false);
            setTarget(null);
            setCurrent(null);
            return;
        }
        if (previous.kind === urgentKind && previous.attention === attention
            && !requestKeys?.some(key => !previous.requestKeys?.includes(key))) return;
        if (urgentKind) reveal(urgentKind);
        else if (previous.kind && target === previous.kind && !expanded.some(kind => kind !== target)) {
            setOpen(false);
            setTarget(null);
        }
    }, [attention, urgentKind, requestKeys, reveal, expanded, target, switching, items]);

    const layoutKey = JSON.stringify(segments.map(item => [item.kind, item.label, item.count, Boolean(item.quick)]));
    const onFit = React.useCallback((fits: boolean, foldedCount: number) => {
        setDoneFits(fits);
        setFolded(foldedCount);
        if (fits) setOpen(false);
    }, []);
    useActivityPillLayout({ rail, layoutKey, onFit });
    useActivitySectionInView(card, open ? target : null, items);

    const toggle = (kind: Kind) => {
        if (!expanded.includes(kind)) return reveal(kind);
        if (current === kind) setCurrent(null);
        setTarget(null);
        setExpanded(prev => prev.filter(k => k !== kind));
    };
    const close = React.useCallback(() => {
        if (card.current?.contains(document.activeElement)) arrow.current?.focus({ preventScroll: true });
        setOpen(false);
    }, []);
    const hide = React.useCallback(() => setOpen(false), []);
    useActivityCardDismiss(anchor, { open, onEscape: close, onOutside: hide });
    const toggleCard = useStableHandler(() => {
        if (open) close();
        else if (expanded.length) setOpen(true);
        else reveal(first.kind);
    });
    const hasCard = !switching && !quickOnly;
    useReportActivityCard({ id, present: hasCard, open, toggle: toggleCard });
    const quick = segments.find(item => item.quick);
    const activeSegment = open && current && expanded.includes(current) ? current : null;
    const surface = 'oc-glass-floating border border-black/[0.06] dark:border-white/[0.08]';
    return (
        <div ref={anchor} data-inline-picker-host="" className="chat-input-column oc-activity-anchor absolute inset-x-0 bottom-full z-20 pointer-events-none">
            <div className="relative flex flex-col-reverse items-end">
                <div ref={rail} className="oc-activity-rail" inert={switching}>
                    <div className={`oc-activity-pill oc-surface-floating ${surface} pointer-events-auto`} role="group" aria-label={t('chat.activity.title')}>
                        {segments.map(item => (
                            <button type="button" key={item.kind} data-activity-part={item.kind} className="oc-control-focus"
                                disabled={quickOnly} title={item.label} aria-label={item.label}
                                aria-expanded={quickOnly ? undefined : open && (expanded.includes(item.kind) || (!isRequest(item) && !isGrouped(item)))}
                                aria-current={activeSegment === item.kind ? 'true' : undefined}
                                aria-controls={quickOnly ? undefined : `${id}-${item.kind}`} onClick={() => activeSegment === item.kind ? close() : reveal(item.kind)}>
                                <Mark item={item} />
                                <span key={item.label} className="truncate">{item.label}</span>
                                {isGrouped(item) && <small>{item.count}</small>}
                            </button>
                        ))}
                        {quick && <div className="oc-activity-quick" inert={early}>{quick.quick}</div>}
                        <button type="button" ref={arrow} data-activity-arrow="" aria-label={folded ? t('chat.activity.titleMore', { count: folded }) : t('chat.activity.title')} aria-controls={id} aria-expanded={open}
                            className="oc-control-focus" onClick={toggleCard}>
                            <small dir="ltr" className="oc-activity-more" hidden />
                            <Icon name="arrow-up-s" className="size-3.5" />
                        </button>
                    </div>
                </div>
                {hasCard && <div ref={card} id={id} inert={!open}
                    className={`oc-activity-card oc-glass-popover ${surface} pointer-events-auto`} onWheel={() => setTarget(null)} onTouchStart={() => setTarget(null)}>
                    {items.map(item => {
                        const active = expanded.includes(item.kind);
                        const grouped = isGrouped(item);
                        const name = `${id}-${item.kind}`;
                        return (
                            <div key={item.kind} data-section={item.kind} id={name}
                                onClickCapture={item.kind === 'watch' ? () => setTarget(null) : undefined}>
                                {isRequest(item) ? (
                                    <ActivityDisclosure.Provider value={{ open, expanded: active, toggle: () => toggle(item.kind), reveal: () => reveal(item.kind) }}>
                                        {item.children}
                                    </ActivityDisclosure.Provider>
                                ) : <>
                                    {grouped && <div className="oc-activity-header">
                                        <button type="button" className="oc-activity-heading oc-control-focus" aria-expanded={active}
                                            aria-controls={`${name}-body`} onClick={() => toggle(item.kind)}>
                                            <Mark item={item} />
                                            <span dir="auto" className="min-w-0 truncate oc-ui-start-align" title={item.title ?? item.label}>{item.title ?? item.label}</span>
                                            {item.title !== undefined && item.count !== undefined && <span className="col-start-4 typography-micro tabular-nums text-muted-foreground">{item.count}</span>}
                                            <Icon name="arrow-right-s" className="col-start-5 size-3.5 rtl:rotate-180" />
                                        </button>
                                        {active && item.groupAction && <div className="oc-activity-group-action">{item.groupAction}</div>}
                                    </div>}
                                    <div id={`${name}-body`} className="oc-activity-fold" data-open={!grouped || active} inert={(grouped && !active) || (early && ['queue', 'offer'].includes(item.kind))}>
                                        <div className="overflow-hidden min-h-0">{item.children}</div>
                                    </div>
                                </>}
                            </div>
                        );
                    })}
                </div>}
            </div>
        </div>
    );
}
