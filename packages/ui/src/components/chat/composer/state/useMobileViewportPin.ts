
import React from 'react';

import { isCapacitorApp, isIPadDevice } from '@/lib/platform';
import type { ComposerEditorHandle } from '../editor/ComposerEditor';
import { getComposerBoundTop, getPinnedComposerVisibleHeight, observeComposerBoundStrips } from '../editor/heightLimit';
import { MOBILE_COMPOSER_BOUND_GAP_PX } from '../input/composerInputLimits';

const isAndroidBrowser = (): boolean => /Android/i.test(navigator.userAgent);

// external: #4326 iPad standalone Safari can reopen the keyboard without revealing the field or firing a viewport resize.
const isIPadHomeScreenApp = (): boolean => (
    isIPadDevice() && window.matchMedia?.('(display-mode: standalone)').matches === true
);

export interface MobileViewportPinOptions {
    isMobile: boolean;
    isFullscreen: boolean;
    isDraftScreen: boolean;
    isFocused: boolean;
    formRef: React.RefObject<HTMLFormElement | null>;
    editorRef: React.RefObject<ComposerEditorHandle | null>;
}

function releaseForm(form: HTMLFormElement): void {
    form.style.position = '';
    form.style.left = '';
    form.style.right = '';
    form.style.width = '';
    form.style.top = '';
    form.style.height = '';
    form.style.zIndex = '';
    form.style.background = '';
}

// external: #5072 Silent keyboard changes require measurement, but per-frame polling keeps a settled page rendering.
const SETTLE_MS = 1000;
const IDLE_CHECK_MS = 250;

interface PinTracker {
    wake: () => void;
    stop: () => void;
}

function createPinTracker(measure: () => boolean): PinTracker {
    let running = false;
    let frame = 0;
    let check: number | undefined;
    let activeUntil = 0;

    const stop = () => {
        running = false;
        cancelAnimationFrame(frame);
        window.clearTimeout(check);
    };
    const tick = (now = performance.now()) => {
        if (measure()) activeUntil = now + SETTLE_MS;
        if (!running) return;
        if (now < activeUntil) frame = requestAnimationFrame(tick);
        else check = window.setTimeout(tick, IDLE_CHECK_MS);
    };
    const wake = () => {
        stop();
        running = true;
        activeUntil = performance.now() + SETTLE_MS;
        tick();
    };
    return { wake, stop };
}

function listenForPinMoves(form: HTMLFormElement, vv: VisualViewport, wake: () => void, slot?: Element): () => void {
    const resize = new ResizeObserver(wake);
    resize.observe(form);
    if (slot) resize.observe(slot);
    form.addEventListener('focusin', wake);
    form.addEventListener('pointerdown', wake);
    vv.addEventListener('resize', wake);
    vv.addEventListener('scroll', wake);
    window.addEventListener('resize', wake);
    return () => {
        resize.disconnect();
        form.removeEventListener('focusin', wake);
        form.removeEventListener('pointerdown', wake);
        vv.removeEventListener('resize', wake);
        vv.removeEventListener('scroll', wake);
        window.removeEventListener('resize', wake);
    };
}

const MIN_ROWS_HEIGHT_PX = 44;

interface RowsBound {
    apply: (form: HTMLFormElement, editor: ComposerEditorHandle | null) => boolean;
    release: () => void;
}

function createRowsBound(vv: VisualViewport): RowsBound {
    let rows: HTMLElement | null = null;
    let boundEditor: ComposerEditorHandle | null = null;
    let lastVisible: number | undefined;
    let lastBesideEditor: number | undefined;

    const releaseRows = () => {
        if (!rows) return;
        rows.style.maxHeight = '';
        rows.style.overflowY = '';
        rows = null;
    };
    return {
        apply: (form, editor) => {
            const next = form.querySelector<HTMLElement>('[data-composer-rows]');
            if (next !== rows) releaseRows();
            rows = next;
            const scroller = editor?.getScrollDOM();
            if (!rows || !editor || !scroller) return false;

            const visible = getPinnedComposerVisibleHeight({
                viewportTop: vv.offsetTop,
                viewportHeight: vv.height,
                layoutHeight: document.documentElement.clientHeight,
                boundTop: getComposerBoundTop(form.closest('[data-composer-bound]')),
            });
            const rowsHeight = Math.max(MIN_ROWS_HEIGHT_PX, Math.floor(visible - (form.offsetHeight - rows.offsetHeight)));
            const besideEditor = rows.scrollHeight - scroller.offsetHeight;
            const maxHeight = `${rowsHeight}px`;
            const changed = visible !== lastVisible || besideEditor !== lastBesideEditor || rows.style.maxHeight !== maxHeight;
            lastVisible = visible;
            lastBesideEditor = besideEditor;
            rows.style.maxHeight = maxHeight;
            rows.style.overflowY = 'auto';
            boundEditor = editor;
            editor.setHeightBound(rowsHeight - besideEditor - MOBILE_COMPOSER_BOUND_GAP_PX);
            if (changed) editor.revealCaret();
            return true;
        },
        release: () => {
            releaseRows();
            boundEditor?.setHeightBound(null);
        },
    };
}

export function useMobileViewportPin(options: MobileViewportPinOptions): void {
    const { isMobile, isFullscreen, isDraftScreen, isFocused, formRef, editorRef } = options;

    React.useLayoutEffect(() => {
        if (!isMobile || !isFullscreen || isCapacitorApp()) return;
        const vv = window.visualViewport;
        const form = formRef.current;
        const editor = editorRef.current;
        if (!vv || !form) return;

        document.documentElement.classList.add('oc-browser-kb-fullscreen');

        const apply = () => {
            const top = Math.max(0, Math.floor(vv.offsetTop));
            const layoutHeight = document.documentElement.clientHeight;
            form.style.position = 'fixed';
            form.style.left = '0';
            form.style.right = '0';
            form.style.top = `${top}px`;
            form.style.height = `${Math.floor(Math.min(vv.height, layoutHeight - top))}px`;
            form.style.zIndex = '40';
            form.style.background = 'var(--background)';
        };

        apply();
        vv.addEventListener('resize', apply);
        vv.addEventListener('scroll', apply);
        window.addEventListener('resize', apply);
        window.addEventListener('scroll', apply, true);

        return () => {
            vv.removeEventListener('resize', apply);
            vv.removeEventListener('scroll', apply);
            window.removeEventListener('resize', apply);
            window.removeEventListener('scroll', apply, true);
            document.documentElement.classList.remove('oc-browser-kb-fullscreen');
            releaseForm(form);
            requestAnimationFrame(() => {
                if (editor?.isFocused()) {
                    editor.getScrollDOM()?.scrollIntoView({ block: 'nearest' });
                }
            });
        };
    }, [editorRef, formRef, isFullscreen, isMobile]);

    React.useLayoutEffect(() => {
        if (!isMobile || isCapacitorApp()) return;
        if (isFullscreen || !isFocused) return;
        if (!isDraftScreen && !isAndroidBrowser()) return;
        const vv = window.visualViewport;
        const form = formRef.current;
        const slot = form?.closest('[data-composer-slot]');
        if (!vv || !form || !slot) return;
        const welcome = isDraftScreen ? slot.parentElement?.querySelector<HTMLElement>('.oc-draft-center') : null;

        let lastLeft: number | undefined;
        let lastWidth: number | undefined;
        let lastTop = Number.NaN;
        const rowsBound = isAndroidBrowser() ? createRowsBound(vv) : null;
        const tracker = createPinTracker(() => {
            const rect = slot.getBoundingClientRect();
            const vvLeft = vv.offsetLeft;
            const left = Math.ceil(Math.max(rect.left, vvLeft));
            const width = Math.floor(Math.min(rect.right, vvLeft + vv.width)) - left;
            const hasBounds = width > 0;
            const pinning = lastWidth === undefined;
            if (pinning && !hasBounds) return false;

            const layoutBottom = document.documentElement.clientHeight;
            const vvBottom = vv.offsetTop + vv.height;
            if (pinning) {
                form.style.position = 'fixed';
                form.style.zIndex = '40';
                form.style.background = 'var(--background)';
            }
            if (hasBounds) {
                if (left !== lastLeft) {
                    lastLeft = left;
                    form.style.left = `${left}px`;
                }
                if (width !== lastWidth) {
                    lastWidth = width;
                    form.style.width = `${width}px`;
                }
            }
            const bounded = rowsBound?.apply(form, editorRef.current) ?? false;
            const bottomAligned = Math.floor(Math.min(vvBottom, layoutBottom) - form.offsetHeight);
            const top = bounded ? bottomAligned : Math.max(0, bottomAligned);
            if (top === lastTop) return false;
            lastTop = top;
            if (welcome) {
                const available = Math.max(0, top - welcome.getBoundingClientRect().top);
                welcome.style.maxHeight = `${available}px`;
            }
            form.style.top = `${top}px`;
            return true;
        });
        const stopListening = listenForPinMoves(form, vv, tracker.wake, slot);
        const stopWatchingStrips = rowsBound
            ? observeComposerBoundStrips(form.closest('[data-composer-bound]'), tracker.wake)
            : null;
        tracker.wake();

        return () => {
            stopWatchingStrips?.();
            stopListening();
            tracker.stop();
            rowsBound?.release();
            if (welcome) welcome.style.maxHeight = '';
            if (lastWidth !== undefined) releaseForm(form);
        };
    }, [editorRef, formRef, isDraftScreen, isFocused, isFullscreen, isMobile]);

    React.useLayoutEffect(() => {
        if (isCapacitorApp() || !isIPadHomeScreenApp()) return;
        if (isMobile && (isFullscreen || isDraftScreen)) return;
        const vv = window.visualViewport;
        const form = formRef.current;
        if (!vv || !form) return;

        let lift = 0;
        const setLift = (next: number): boolean => {
            if (next === lift) return false;
            lift = next;
            form.style.top = next > 0 ? `${-next}px` : '';
            return true;
        };
        const tracker = createPinTracker(() => {
            if (!form.contains(document.activeElement)) {
                tracker.stop();
                return setLift(0);
            }
            const visibleBottom = Math.min(vv.offsetTop + vv.height, document.documentElement.clientHeight);
            const rect = form.getBoundingClientRect();
            const covered = Math.max(0, Math.ceil(rect.bottom + lift - visibleBottom));
            const fits = rect.top + lift - covered >= vv.offsetTop;
            return setLift(fits ? covered : 0);
        });
        const stopListening = listenForPinMoves(form, vv, tracker.wake);
        tracker.wake();

        return () => {
            stopListening();
            tracker.stop();
            form.style.top = '';
        };
    }, [formRef, isDraftScreen, isFullscreen, isMobile]);
}
