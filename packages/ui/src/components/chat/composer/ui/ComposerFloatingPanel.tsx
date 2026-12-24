import React from 'react';
import { cn } from '@/lib/utils';
import { GlassPopupMotion } from './GlassPopupMotion';
import { publishFloatingPanelClearance, readFloatingPanelTailReserve, withdrawFloatingPanelClearance } from '../state/composerInsetReaders';

interface ComposerFloatingPanelProps {
    header: React.ReactNode;
    children?: React.ReactNode;
    compact?: boolean;
    role?: 'dialog' | 'region';
    ariaLabel?: string;
    maxHeight?: number;
    holdReserve?: boolean;
}

interface FloatingPanelEntry {
    clearance: number;
    tailReserve: number;
}

const mountedPanels = new WeakMap<HTMLElement, FloatingPanelEntry[]>();

export function ComposerFloatingPanel({ header, children, compact = false, role, ariaLabel, maxHeight, holdReserve = false }: ComposerFloatingPanelProps) {
    const panelRef = React.useRef<HTMLDivElement | null>(null);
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
        column.setAttribute('data-floating-panel', 'true');
        let reserve = holdReserveRef.current ? readFloatingPanelTailReserve(column) : 0;
        const update = () => {
            if (!panels.includes(entry)) return;
            const gap = Number.parseFloat(getComputedStyle(panel).marginBottom) || 0;
            const clearance = Math.ceil(panel.getBoundingClientRect().height + gap);
            reserve = holdReserveRef.current ? Math.max(reserve, clearance) : clearance;
            entry.clearance = clearance;
            entry.tailReserve = reserve;
            if (panels[panels.length - 1] === entry) {
                publishFloatingPanelClearance(column, { clearance, tailReserve: reserve });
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
                column.removeAttribute('data-floating-panel');
                withdrawFloatingPanelClearance(column);
                return;
            }
            if (active) {
                const remaining = panels[panels.length - 1];
                publishFloatingPanelClearance(column, { clearance: remaining.clearance, tailReserve: remaining.tailReserve });
            }
        };
    }, []);

    return (
        <div ref={panelRef} data-floating-panel-root="true" className="chat-input-column absolute bottom-full inset-s-0 inset-e-0 z-30 mb-3" role={role} aria-label={ariaLabel}>
            <GlassPopupMotion className="origin-bottom rounded-xl">
            <div className={cn('oc-glass-popover oc-glass-floating w-full min-w-0 overflow-hidden rounded-xl', maxHeight !== undefined && 'flex flex-col')} style={{ maxHeight }}>
                <div className={cn('flex shrink-0 items-center gap-2 px-3', compact ? 'min-h-8 py-0' : 'py-1.5')}>
                    {header}
                </div>
                {children}
            </div>
            </GlassPopupMotion>
        </div>
    );
}
