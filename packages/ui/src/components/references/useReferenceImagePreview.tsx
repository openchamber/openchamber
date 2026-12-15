import * as React from 'react';

import { pictureSourceOf } from '@/components/chat/message/imagePreviewSource';
import type { ToolPopupContent } from '@/components/chat/message/types';
import { usePreviewableImageTargets } from '@/hooks/usePreviewableImageTargets';
import { lazyWithChunkRecovery } from '@/lib/chunkLoadRecovery';
import { useDeviceInfo } from '@/lib/device';

const ToolOutputDialog = lazyWithChunkRecovery(() => import('@/components/chat/message/ToolOutputDialog'));

const MARKDOWN_IMAGE_SELECTOR = '[data-markdown-content] img:not([aria-hidden="true"])';

const isPreviewable = (image: HTMLImageElement): boolean => (
    !image.closest('a') && image.complete && image.naturalWidth > 0
);

type ImageGallery = NonNullable<ToolPopupContent['image']>;

export const imageGalleryAt = (target: EventTarget | null, scope: HTMLElement): ImageGallery | null => {
    if (!(target instanceof HTMLImageElement) || !target.matches(MARKDOWN_IMAGE_SELECTOR) || !isPreviewable(target)) return null;
    const images = Array.from(scope.querySelectorAll<HTMLImageElement>(MARKDOWN_IMAGE_SELECTOR)).filter(isPreviewable);
    const gallery = images.map((image) => ({ ...pictureSourceOf(image.currentSrc || image.src), filename: image.alt.trim() || undefined }));
    const index = images.indexOf(target);
    const selected = gallery[index];
    return selected ? { ...selected, gallery, index } : null;
};

const CLOSED: ToolPopupContent = { open: false, title: '', content: '' };

export const useReferenceImagePreview = () => {
    const { isMobile } = useDeviceInfo();
    const [popup, setPopup] = React.useState<ToolPopupContent>(CLOSED);
    const [mounted, setMounted] = React.useState(false);

    const open = React.useCallback((target: EventTarget | null, scope: HTMLElement): boolean => {
        const image = imageGalleryAt(target, scope);
        if (!image) return false;
        setMounted(true);
        setPopup({ open: true, title: image.filename ?? '', content: '', image });
        return true;
    }, []);

    const onClick = React.useCallback((event: React.MouseEvent<HTMLElement>) => {
        if (open(event.target, event.currentTarget)) event.preventDefault();
    }, [open]);

    const onKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (open(event.target, event.currentTarget)) event.preventDefault();
    }, [open]);

    const scopeRef = usePreviewableImageTargets(MARKDOWN_IMAGE_SELECTOR, isPreviewable);

    const onOpenChange = React.useCallback((next: boolean) => {
        setPopup((previous) => ({ ...previous, open: next }));
    }, []);

    const viewer = mounted ? (
        <React.Suspense fallback={null}>
            <ToolOutputDialog popup={popup} onOpenChange={onOpenChange} isMobile={isMobile} />
        </React.Suspense>
    ) : null;

    return { onClick, onKeyDown, scopeRef, viewer };
};
