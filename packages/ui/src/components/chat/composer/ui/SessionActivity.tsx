import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { hasOpenDropdown } from '@/hooks/keyboard-shortcut-dom';
import { useShownSession } from '../../column/useShownSession';
import { useMobileAutocompleteMaxHeight } from '../../useMobileAutocompleteMaxHeight';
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
    grouped?: boolean;
    attention?: string;
    requestKeys?: string[];
    quick?: React.ReactNode;
    children: React.ReactNode;
};
export type RegisterActivity = (item: Entry) => () => void;

// The row owns its subscriptions and actions. Only rows that actually have
// content contribute to the panel. Full-screen editors keep them inline.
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
    return (
        <Registry.Provider value={enabled ? register : null}>
            {children}
            {enabled && registered.length > 0 && (
                <ActivityPanel items={items} segments={items.length ? items : registered} early={early} />
            )}
        </Registry.Provider>
    );
}

function isRequest(item: Entry) {
    return item.kind === 'permission' || item.kind === 'question';
}

function isGrouped(item: Entry) {
    return item.grouped ?? (item.count ?? 1) > 1;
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
    // Rows register in layout effects. During the handoff keep only the inert
    // pill in place so matching segments reconcile before the next paint.
    const switching = !items.length;
    const first = segments[0];
    const onlyDone = segments.length === 1 && first.kind === 'done';
    const [doneFits, setDoneFits] = React.useState(false);
    const quickOnly = onlyDone && doneFits;
    const urgent = items.find(item => item.attention);
    const [open, setOpen] = React.useState(Boolean(urgent));
    useMobileAutocompleteMaxHeight(card, open && !switching, undefined, undefined, 'activity');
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
    }, [attention, urgentKind, requestKeys, reveal, expanded, target, switching]);
    React.useLayoutEffect(() => {
        setExpanded(previous => previous.every(k => items.some(item => item.kind === k))
            ? previous : previous.filter(k => items.some(item => item.kind === k)));
    }, [items]);

    // The status lives in a sibling layer. Follow the actual pill through
    // width transitions without measuring or resizing the rail itself.
    React.useLayoutEffect(() => {
        const pill = rail.current?.querySelector<HTMLElement>('.oc-activity-pill');
        const slot = pill?.closest<HTMLElement>('[data-composer-slot]');
        if (!pill || !slot || !globalThis.ResizeObserver) return;
        const observer = new ResizeObserver(([entry]) => {
            const width = entry.borderBoxSize[0]?.inlineSize ?? pill.offsetWidth;
            slot.style.setProperty('--oc-activity-pill-width', `${width}px`);
        });
        observer.observe(pill, { box: 'border-box' });
        return () => {
            observer.disconnect();
            slot.style.removeProperty('--oc-activity-pill-width');
        };
    }, []);

    const layoutKey = JSON.stringify(segments.map(item => [item.kind, item.label, item.count, Boolean(item.quick)]));
    React.useLayoutEffect(() => {
        const box = rail.current;
        const pill = box?.querySelector<HTMLElement>('.oc-activity-pill');
        if (!box || !pill) return;
        const parts = Array.from(pill.querySelectorAll<HTMLElement>('[data-activity-part]'));
        const quick = pill.querySelector<HTMLElement>('.oc-activity-quick');
        const disclosure = arrow.current;
        const fit = () => {
            const available = box.clientWidth;
            if (!available) return;
            pill.removeAttribute('data-compact');
            for (const part of parts) part.removeAttribute('data-short');
            quick?.removeAttribute('hidden');
            const width = () => Array.from(pill.children).reduce((sum, child) => sum + child.getBoundingClientRect().width, 6);
            if (disclosure) disclosure.hidden = onlyDone;
            const fits = onlyDone && !!quick && width() <= available;
            if (disclosure) disclosure.hidden = fits;
            setDoneFits(fits);
            if (fits) setOpen(false);
            for (let i = parts.length - 1; i > 0 && width() > available; i--) parts[i].setAttribute('data-short', '');
            if (width() > available) quick?.setAttribute('hidden', '');
            if (width() > available) pill.setAttribute('data-compact', '');
            pill.style.width = `${Math.min(available, Math.ceil(width()))}px`;
        };
        fit();
        const observer = globalThis.ResizeObserver && new ResizeObserver(fit);
        observer?.observe(box);
        return () => observer?.disconnect();
    }, [layoutKey, onlyDone]);

    React.useLayoutEffect(() => {
        const scroller = card.current;
        if (!scroller || !open || !target) return;
        const section = scroller.querySelector<HTMLElement>(`[data-section="${target}"]`);
        if (!section) return;
        const show = () => {
            const top = section.offsetTop - 5;
            const bottom = top + section.offsetHeight + 10;
            if (top < scroller.scrollTop || section.offsetHeight > scroller.clientHeight) scroller.scrollTop = top;
            else if (bottom > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = bottom - scroller.clientHeight;
        };
        show();
        const observer = globalThis.ResizeObserver && new ResizeObserver(show);
        for (const child of scroller.children) observer?.observe(child);
        return () => observer?.disconnect();
    }, [target, open, items]);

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
    React.useEffect(() => {
        const column = anchor.current?.closest<HTMLElement>('[data-composer-bound]') ?? anchor.current;
        if (!open || !column) return;
        const escape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || hasOpenDropdown()) return;
            event.preventDefault();
            event.stopPropagation();
            close();
        };
        const outside = (event: MouseEvent) => {
            if (event.target instanceof Node && !anchor.current?.contains(event.target)) setOpen(false);
        };
        column.addEventListener('keydown', escape);
        document.addEventListener('click', outside, true);
        return () => {
            column.removeEventListener('keydown', escape);
            document.removeEventListener('click', outside, true);
        };
    }, [open, close]);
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
                                {item.count !== undefined && <small>{item.count}</small>}
                            </button>
                        ))}
                        {quick && <div className="oc-activity-quick" inert={early}>{quick.quick}</div>}
                        <button type="button" ref={arrow} aria-label={t('chat.activity.title')} aria-controls={id} aria-expanded={open}
                            className="oc-control-focus" onClick={() => open ? close() : expanded.length ? setOpen(true) : reveal(first.kind)}>
                            <Icon name="arrow-up-s" className="size-3.5" />
                        </button>
                    </div>
                </div>
                {!switching && !quickOnly && <div ref={card} id={id} inert={!open}
                    className={`oc-activity-card oc-glass-popover ${surface} pointer-events-auto`} onWheel={() => setTarget(null)} onTouchStart={() => setTarget(null)}>
                    {items.map(item => {
                        const active = expanded.includes(item.kind);
                        const grouped = isGrouped(item);
                        const name = `${id}-${item.kind}`;
                        return (
                            <div key={item.kind} data-section={item.kind} id={name}>
                                {isRequest(item) ? (
                                    <ActivityDisclosure.Provider value={{ open, expanded: active, toggle: () => toggle(item.kind), reveal: () => reveal(item.kind) }}>
                                        {item.children}
                                    </ActivityDisclosure.Provider>
                                ) : <>
                                    {grouped && <button type="button" className="oc-activity-heading oc-control-focus" aria-expanded={active}
                                        aria-controls={`${name}-body`} onClick={() => toggle(item.kind)}>
                                        <Mark item={item} />
                                        <span dir="auto" className="min-w-0 flex-1 truncate oc-ui-start-align">{item.title ?? item.label}</span>
                                        {item.count !== undefined && <span className="typography-micro tabular-nums text-muted-foreground">{item.count}</span>}
                                        <Icon name="arrow-right-s" className="size-3.5 rtl:rotate-180" />
                                    </button>}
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
