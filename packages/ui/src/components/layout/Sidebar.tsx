import React from 'react';
import { cn } from '@/lib/utils';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { holdLayoutAnimation, LAYOUT_ANIMATION_EASING } from '@/lib/layoutAnimation';
import { useLayoutAnimationMs } from '@/hooks/useLayoutAnimationMs';
import { useSidebarSpring } from '@/hooks/useSidebarSpring';
import type { SidebarPeek } from './useSidebarPeek';

const SIDEBAR_CONTENT_WIDTH = 280;
const SIDEBAR_MIN_WIDTH = 264;
const SIDEBAR_MAX_WIDTH = 500;

interface SidebarProps {
    isOpen: boolean;
    isMobile: boolean;
    children: React.ReactNode;
    topBar?: React.ReactNode;
    peek?: SidebarPeek;
    hideContent?: boolean;
    railWidth?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, isMobile, children, topBar, peek, hideContent, railWidth = 0 }) => {
    const { t, direction } = useI18n();
    const sidebarWidth = useUIStore((state) => state.sidebarWidth);
    const setSidebarWidth = useUIStore((state) => state.setSidebarWidth);
    const [isResizing, setIsResizing] = React.useState(false);
    const startXRef = React.useRef(0);
    const startWidthRef = React.useRef(sidebarWidth || SIDEBAR_CONTENT_WIDTH);
    const resizingWidthRef = React.useRef<number | null>(null);
    const activeResizePointerIDRef = React.useRef<number | null>(null);
    const releaseResizeHoldRef = React.useRef<(() => void) | null>(null);
    const sidebarRef = React.useRef<HTMLDivElement | null>(null);
    const asideRef = React.useRef<HTMLElement | null>(null);
    const titlebarOverlayRef = React.useRef<HTMLElement | null>(null);
    const peekOverlayRef = peek?.overlayRef;
    const hover = peek?.state && !isOpen ? peek.overlayHandlers : undefined;
    const setAsideRef = React.useCallback((element: HTMLElement | null) => {
        asideRef.current = element;
        if (peekOverlayRef) peekOverlayRef.current = element;
        if (!element || !hover) return;
        element.addEventListener('pointerenter', hover.onPointerEnter);
        element.addEventListener('pointerleave', hover.onPointerLeave);
        return () => {
            element.removeEventListener('pointerenter', hover.onPointerEnter);
            element.removeEventListener('pointerleave', hover.onPointerLeave);
            asideRef.current = null;
            if (peekOverlayRef) peekOverlayRef.current = null;
        };
    }, [hover, peekOverlayRef]);

    const clampSidebarWidth = React.useCallback((value: number) => {
        return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, value));
    }, []);

    const getTitlebarOverlay = React.useCallback(() => {
        const cached = titlebarOverlayRef.current;
        if (cached?.isConnected) {
            return cached;
        }

        const overlay = document.querySelector<HTMLElement>('[data-titlebar-left-controls]');
        titlebarOverlayRef.current = overlay;
        return overlay;
    }, []);

    const applyLiveWidth = React.useCallback((nextWidth: number) => {
        const sidebar = sidebarRef.current;
        if (!sidebar) {
            return;
        }

        sidebar.style.width = `${nextWidth}px`;
        sidebar.style.minWidth = `${nextWidth}px`;
        sidebar.style.maxWidth = `${nextWidth}px`;
        sidebar.style.setProperty('--oc-left-sidebar-width', `${nextWidth}px`);
        const overlay = getTitlebarOverlay();
        if (overlay) {
            overlay.style.setProperty('--oc-left-sidebar-width', `${nextWidth}px`);
        }
    }, [getTitlebarOverlay]);

    React.useEffect(() => {
        if (isMobile && isResizing) {
            setIsResizing(false);
        }
    }, [isMobile, isResizing]);

    React.useEffect(() => {
        if (!isResizing) {
            resizingWidthRef.current = null;
            activeResizePointerIDRef.current = null;
            releaseResizeHoldRef.current?.();
            releaseResizeHoldRef.current = null;
        }
    }, [isResizing]);

    React.useEffect(() => {
        if (!isOpen && isResizing) setIsResizing(false);
    }, [isOpen, isResizing]);

    React.useEffect(() => () => {
        releaseResizeHoldRef.current?.();
        releaseResizeHoldRef.current = null;
    }, []);

    const openWidth = Math.min(
        SIDEBAR_MAX_WIDTH,
        Math.max(SIDEBAR_MIN_WIDTH, sidebarWidth || SIDEBAR_CONTENT_WIDTH)
    );
    const appliedWidth = isOpen ? openWidth : railWidth;
    const currentWidth = isResizing ? (resizingWidthRef.current ?? appliedWidth) : appliedWidth;
    const publishedWidth = isResizing ? currentWidth : openWidth;

    React.useEffect(() => {
        document.documentElement.style.setProperty('--oc-left-sidebar-width', `${publishedWidth}px`);
        const overlay = titlebarOverlayRef.current;
        if (!isResizing && overlay) {
            overlay.style.removeProperty('--oc-left-sidebar-width');
        }
    }, [publishedWidth, isResizing]);

    const [contentSkipped, setContentSkipped] = React.useState(!isOpen);
    if (isOpen && contentSkipped) {
        setContentSkipped(false);
    }
    const layoutAnimationMs = useLayoutAnimationMs();
    const peekState = !isOpen && peek ? peek.state : false;
    const peeking = peekState !== false;
    const markContentSkipped = React.useCallback(() => setContentSkipped(true), []);
    const sidebarSpring = useSidebarSpring({
        sidebarRef,
        asideRef,
        isOpen,
        isMobile,
        isResizing,
        peeking,
        openWidth,
        closedWidth: railWidth,
        layoutAnimationMs,
        onSettledClosed: markContentSkipped,
    });

    if (isMobile) {
        return null;
    }

    const handlePointerDown = (event: React.PointerEvent) => {
        if (!isOpen) {
            return;
        }

        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // ignore
        }

        sidebarSpring.snapForDragStart(appliedWidth);
        activeResizePointerIDRef.current = event.pointerId;
        setIsResizing(true);
        startXRef.current = event.clientX;
        startWidthRef.current = appliedWidth;
        resizingWidthRef.current = appliedWidth;
        applyLiveWidth(appliedWidth);
        releaseResizeHoldRef.current?.();
        releaseResizeHoldRef.current = holdLayoutAnimation();
        event.preventDefault();
    };

    const handlePointerMove = (event: React.PointerEvent) => {
        if (isMobile || !isResizing || activeResizePointerIDRef.current !== event.pointerId) {
            return;
        }

        const delta = (event.clientX - startXRef.current) * (direction === 'rtl' ? -1 : 1);
        const nextWidth = clampSidebarWidth(startWidthRef.current + delta);
        if (resizingWidthRef.current === nextWidth) {
            return;
        }

        resizingWidthRef.current = nextWidth;
        applyLiveWidth(nextWidth);
    };

    const handlePointerEnd = (event: React.PointerEvent) => {
        if (activeResizePointerIDRef.current !== event.pointerId || isMobile) {
            return;
        }

        try {
            event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
            // ignore
        }

        const finalWidth = clampSidebarWidth(resizingWidthRef.current ?? appliedWidth);
        activeResizePointerIDRef.current = null;
        resizingWidthRef.current = null;
        setIsResizing(false);
        setSidebarWidth(finalWidth);
        releaseResizeHoldRef.current?.();
        releaseResizeHoldRef.current = null;
    };

    const railInset = `calc(100% - ${railWidth}px)`;
    const railStyle = railWidth ? {
        '--oc-rail-clip': direction === 'rtl' ? `inset(0 0 0 ${railInset})` : `inset(0 ${railInset} 0 0)`,
        '--oc-rail-duration': `${peek?.animationMs ?? 0}ms`,
        '--oc-rail-easing': LAYOUT_ANIMATION_EASING,
    } : undefined;
    const peekAnimation = !railWidth && peeking && peek && peek.animationMs > 0
        ? `oc-sidebar-peek-${peekState} ${peek.animationMs}ms ${LAYOUT_ANIMATION_EASING} forwards`
        : undefined;
    const isClosing = !railWidth && !isOpen && !contentSkipped && !peeking;
    const skipAside = !railWidth && contentSkipped && !peeking;

    return (
        <>
        <div
            ref={sidebarRef}
            data-left-sidebar=""
            data-theme-part="sidebar"
            className={cn(
                'relative flex h-full bg-sidebar',
                !peeking && 'overflow-hidden',
            )}
            style={{
                ['--oc-left-sidebar-width' as string]: `${publishedWidth}px`,
                overflowX: peeking ? undefined : 'clip',
            }}
        >
            <aside
                ref={setAsideRef}
                data-session-rail={railWidth && !isOpen ? '' : undefined}
                data-sidebar-peek={peeking ? peekState : undefined}
                className={cn(
                    'flex h-full shrink-0 flex-col',
                    peeking
                        ? 'absolute inset-s-0 top-0 z-[25] bg-sidebar shadow-xl'
                        : 'relative z-10',
                    isResizing && 'pointer-events-none',
                    skipAside && 'pointer-events-none select-none'
                )}
                style={{
                    width: railWidth && !isOpen && !peeking ? '100%' : 'var(--oc-left-sidebar-width)',
                    overflowX: 'hidden',
                    contentVisibility: skipAside ? 'hidden' : undefined,
                    animation: peekAnimation,
                    ...railStyle,
                    // SAFETY: a CSS custom property, which `CSSProperties` has no key for.
                    ['--oc-peek-offset' as string]: direction === 'rtl' ? '100%' : '-100%',
                }}
                inert={skipAside || undefined}
                onAnimationEnd={peeking && !railWidth ? peek?.overlayHandlers.onAnimationEnd : undefined}
                onTransitionEnd={peeking && railWidth && peekState === 'out' ? (event) => {
                    if (event.propertyName === 'clip-path' && event.target === event.currentTarget) peek?.overlayHandlers.onRailSettled();
                } : undefined}
            >
                {isClosing ? <div className="absolute inset-0 z-50" aria-hidden="true" /> : null}
                {topBar}
                <ScrollableOverlay outerClassName={cn('overlay-scrollbar-wrapper--no-gutter flex-1 min-h-0', hideContent && 'hidden!')} disableHorizontal>
                    <ErrorBoundary>{children}</ErrorBoundary>
                </ScrollableOverlay>
            </aside>
        </div>
        {isOpen && (
            <div
                className={cn(
                    'oc-sidebar-resize relative z-20 shrink-0 cursor-col-resize touch-none after:absolute after:inset-y-0 after:inset-s-0 after:w-[3px] after:rounded-full after:transition-colors hover:after:bg-[var(--interactive-border)]/80',
                    isResizing && 'after:bg-[var(--interactive-border)]'
                )}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onLostPointerCapture={handlePointerEnd}
                role="separator"
                aria-orientation="vertical"
                aria-label={t('sidebar.resize.leftPanelAria')}
            />
        )}
        </>
    );
};
