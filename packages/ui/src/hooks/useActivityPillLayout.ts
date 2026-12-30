import React from 'react';
import { useActivityRow } from './useActivityRow';

interface ActivityPillLayout {
    rail: React.RefObject<HTMLElement | null>;
    layoutKey: string;
    onFit: (doneFits: boolean, folded: number) => void;
}

const EDGES_PX = 6;

const partsOf = (pill: HTMLElement) => {
    const entries = Array.from(pill.querySelectorAll<HTMLElement>('[data-activity-part]'));
    return {
        entries,
        quick: pill.querySelector<HTMLElement>('.oc-activity-quick'),
        arrow: pill.querySelector<HTMLElement>('[data-activity-arrow]'),
        more: pill.querySelector<HTMLElement>('.oc-activity-more'),
        onlyDone: entries.length === 1 && entries[0].dataset.activityPart === 'done',
    };
};

const widthOf = (element: Element) => element.getBoundingClientRect().width;
const contentWidth = (pill: HTMLElement) => Array.from(pill.children).reduce((sum, child) => sum + widthOf(child), EDGES_PX);

const measurePill = (pill: HTMLElement) => {
    const copy = document.importNode(pill, true);
    const { entries, quick, arrow, more } = partsOf(copy);
    copy.removeAttribute('data-compact');
    for (const entry of entries) {
        entry.hidden = false;
        entry.removeAttribute('data-short');
    }
    if (quick) quick.hidden = false;
    if (arrow) arrow.hidden = false;
    if (more) more.hidden = true;
    pill.after(copy);
    const named = entries.map(widthOf);
    for (const entry of entries) entry.setAttribute('data-short', '');
    const icons = entries.map(widthOf);
    const bare = arrow ? widthOf(arrow) : 0;
    if (more) {
        more.textContent = `+${entries.length - 1}`;
        more.hidden = false;
    }
    const sizes = { named, icons, quick: quick ? widthOf(quick) : 0, end: bare + EDGES_PX, more: (arrow ? widthOf(arrow) : 0) - bare };
    copy.remove();
    return sizes;
};

export function useActivityPillLayout({ rail, layoutKey, onFit }: ActivityPillLayout) {
    const row = useActivityRow();
    React.useLayoutEffect(() => {
        const node = rail.current;
        const pill = node?.querySelector<HTMLElement>('.oc-activity-pill');
        if (!node || !pill) return;
        return row.attachPill({
            node,
            measure: () => measurePill(pill),
            draw: (plan, room) => {
                const { entries, quick, arrow, more, onlyDone } = partsOf(pill);
                const focused = pill.contains(document.activeElement) ? document.activeElement : null;
                const folded = Math.max(0, entries.length - plan.kept);
                const worded = plan.named > 0;
                pill.removeAttribute('data-compact');
                entries.forEach((entry, index) => {
                    entry.hidden = index >= plan.kept;
                    entry.toggleAttribute('data-short', index >= plan.named);
                });
                if (quick) quick.hidden = !plan.quick;
                if (more) {
                    more.hidden = !folded;
                    more.textContent = `+${folded}`;
                }
                if (arrow) arrow.hidden = worded && onlyDone;
                const doneFits = plan.quick && onlyDone && !!quick && contentWidth(pill) <= room;
                if (arrow) arrow.hidden = doneFits;
                onFit(doneFits, folded);
                if (worded) {
                    for (let i = Math.min(plan.named, entries.length) - 1; i > 0 && contentWidth(pill) > room; i--) entries[i].setAttribute('data-short', '');
                    if (quick && contentWidth(pill) > room) quick.hidden = true;
                    if (contentWidth(pill) > room) pill.setAttribute('data-compact', '');
                }
                if (focused?.closest('[hidden]')) row.keepFocus();
                const widthPx = Math.min(room, Math.ceil(worded ? contentWidth(pill) : plan.pillWidth));
                pill.style.width = `${widthPx}px`;
                return { widthPx };
            },
        });
    }, [row, rail, onFit]);

    React.useLayoutEffect(() => row.fit(), [row, layoutKey]);
}
