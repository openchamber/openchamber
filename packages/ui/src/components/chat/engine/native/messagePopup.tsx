import { Suspense } from 'react';
import { lazyWithChunkRecovery } from '@/lib/chunkLoadRecovery';
import { useUIStore } from '@/stores/useUIStore';
import type { ToolPopupContent } from '../../message/types';
import type { OverlayHandle } from './islandHub';
import type { NativeContext } from './types';

const ToolOutputDialog = lazyWithChunkRecovery(() => import('../../message/ToolOutputDialog'));

export function createMessagePopup(row: HTMLElement) {
    let context: NativeContext | undefined;
    let overlay: OverlayHandle | undefined;
    let content: ToolPopupContent | undefined;
    let returnFocus: HTMLElement | undefined;
    let animateEntry = false;
    let previousKind: 'image' | 'mermaid' | 'document' | 'tool' | undefined;

    const release = () => {
        const handle = overlay;
        overlay = undefined;
        content = undefined;
        returnFocus = undefined;
        handle?.close();
    };
    const onOpenChangeComplete = (open: boolean) => {
        if (!open && !content?.open) release();
    };
    const onOpenChange = (open: boolean) => {
        if (!content?.open || open) return;
        content = { ...content, open: false };
        useUIStore.getState().setImagePreviewOpen(false);
        if (context) overlay?.update(render(content, context.device.isMobile));
    };
    const render = (popup: ToolPopupContent, isMobile: boolean) => (
        <Suspense fallback={null}>
            <ToolOutputDialog popup={popup} isMobile={isMobile} onOpenChange={onOpenChange}
                onOpenChangeComplete={onOpenChangeComplete} returnFocus={returnFocus} animateEntry={animateEntry} />
        </Suspense>
    );

    return {
        show(popup: ToolPopupContent, trigger?: HTMLElement) {
            if (!popup.open || !context?.overlays || !row.isConnected) return;
            returnFocus = trigger && row.contains(trigger) ? trigger : undefined;
            const kind = popup.image ? 'image' : popup.mermaid ? 'mermaid' : popup.document ? 'document' : 'tool';
            if (!overlay) animateEntry = previousKind === kind;
            previousKind = kind;
            content = popup;
            const dialog = render(popup, context.device.isMobile);
            if (overlay) overlay.update(dialog);
            else overlay = context.overlays.open(row, dialog);
            useUIStore.getState().setImagePreviewOpen(true);
        },
        update(next: NativeContext) {
            if (content && context?.device.isMobile !== next.device.isMobile) {
                overlay?.update(render(content, next.device.isMobile));
            }
            context = next;
        },
        dispose() {
            context = undefined;
            previousKind = undefined;
            if (content?.open) useUIStore.getState().setImagePreviewOpen(false);
            release();
        },
    };
}
