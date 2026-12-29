import React from 'react';
import { publishFloatingPanelClearance, readFloatingPanelTailReserve, withdrawFloatingPanelClearance } from '../state/composerInsetReaders';

interface FloatingPanelEntry {
    clearance: number;
    tailReserve: number;
}

const mountedPanels = new WeakMap<HTMLElement, FloatingPanelEntry[]>();

export function usePanelClearance(panelRef: React.RefObject<HTMLDivElement | null>, holdReserve: boolean, activity = false) {
    const holdReserveRef = React.useRef(holdReserve);
    holdReserveRef.current = holdReserve;

    React.useLayoutEffect(() => {
        const panel = panelRef.current;
        const column = panel?.closest<HTMLElement>('[data-composer-bound]');
        if (!panel || !column) return;
        const panels = mountedPanels.get(column) ?? [];
        mountedPanels.set(column, panels);
        const entry: FloatingPanelEntry = { clearance: 0, tailReserve: 0 };
        panels.push(entry);
        let reserve = holdReserveRef.current ? readFloatingPanelTailReserve(column) : 0;
        const update = () => {
            if (!panels.includes(entry)) return;
            const gap = Number.parseFloat(getComputedStyle(panel).marginBottom) || 0;
            const clearance = Math.ceil(panel.getBoundingClientRect().height + gap);
            reserve = holdReserveRef.current ? Math.max(reserve, clearance) : clearance;
            entry.clearance = activity ? 0 : clearance;
            entry.tailReserve = reserve;
            if (panels[panels.length - 1] === entry) {
                publishFloatingPanelClearance(column, { ...entry });
            }
        };
        update();
        const observer = globalThis.ResizeObserver ? new ResizeObserver(update) : null;
        observer?.observe(panel, { box: 'border-box' });
        return () => {
            observer?.disconnect();
            const index = panels.indexOf(entry);
            if (index === -1) return;
            const active = index === panels.length - 1;
            panels.splice(index, 1);
            if (panels.length === 0) {
                mountedPanels.delete(column);
                withdrawFloatingPanelClearance(column);
                return;
            }
            if (active) {
                const remaining = panels[panels.length - 1];
                publishFloatingPanelClearance(column, { clearance: remaining.clearance, tailReserve: remaining.tailReserve });
            }
        };
    }, [panelRef, activity]);
}

