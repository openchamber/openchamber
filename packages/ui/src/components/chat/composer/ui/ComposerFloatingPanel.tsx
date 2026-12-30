import React from 'react';
import { cn } from '@/lib/utils';
import { GlassPopupMotion } from './GlassPopupMotion';
import { ActivityDisclosure } from './activityDisclosure';
import { usePanelClearance } from '@/hooks/usePanelClearance';
import { useMobileAutocompleteMaxHeight } from '../../useMobileAutocompleteMaxHeight';

interface ComposerFloatingPanelProps {
    header: React.ReactNode;
    children?: React.ReactNode;
    compact?: boolean;
    role?: 'dialog' | 'region';
    ariaLabel?: string;
    maxHeight?: number;
    holdReserve?: boolean;
    request?: boolean;
}

export function ComposerFloatingPanel({ header, children, compact = false, role, ariaLabel, maxHeight, holdReserve = false, request = false }: ComposerFloatingPanelProps) {
    const panelRef = React.useRef<HTMLDivElement | null>(null);
    const disclosure = React.useContext(ActivityDisclosure);
    usePanelClearance(panelRef, holdReserve);
    const room = useMobileAutocompleteMaxHeight(panelRef, request && !disclosure, Number.MAX_SAFE_INTEGER, 0, 'request');
    const height = maxHeight ?? room;
    const requestClass = request ? 'oc-request' : undefined;
    if (disclosure) return (
        <div role={role} aria-label={ariaLabel} className={requestClass}>
            <div className="flex min-h-8 items-center gap-2 px-2">{header}</div>
            <div className="oc-activity-fold" data-open={disclosure.expanded} inert={!disclosure.expanded}>
                <div className="min-h-0 overflow-hidden">{children}</div>
            </div>
        </div>
    );

    return (
        <div ref={panelRef} data-floating-panel-root="true" className="chat-input-column absolute bottom-full inset-s-0 inset-e-0 z-30 mb-3" role={role} aria-label={ariaLabel}>
            <GlassPopupMotion className="origin-bottom rounded-xl">
            <div className={cn('oc-glass-popover oc-glass-floating w-full min-w-0 overflow-hidden rounded-xl', height !== undefined && 'flex flex-col', requestClass, request && 'overscroll-contain')} style={{ maxHeight: height }} inert={request && height === 0}>
                <div className={cn('flex shrink-0 items-center gap-2 px-3', compact ? 'min-h-8 py-0' : 'py-1.5')}>
                    {header}
                </div>
                {children}
            </div>
            </GlassPopupMotion>
        </div>
    );
}
