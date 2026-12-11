import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { ButtonTooltip, ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from '@/components/ui/mobileHeader';
import { OverlayPortal } from '@/components/ui/overlay-portal';
import { StatusImage } from '@/components/ui/status-image';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { IMAGE_VIEWPORT_PADDING, stepImageScale } from '@/components/views/files/previews/imageZoom';
import { useDialogOpenClass } from '@/hooks/useDialogOpenClass';
import {
    useGalleryArrowNavigation,
    useObservedElementSize,
    useOverlayAutoFocus,
    useWindowViewport,
} from '@/hooks/useImagePreviewControls';
import { useImageZoom } from '@/hooks/useImageZoom';
import { usePreviewDismissLayer } from '@/hooks/usePreviewDismissLayer';
import { useToolPreviewOverlayState, type ToolPreviewLifecycle } from '@/hooks/useToolPreviewOverlayState';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { getImagePreviewLayout } from './imagePreviewLayout';
import { imageLoader, savedImageName, type GalleryItem } from './imagePreviewSource';
import { saveFile } from './parts/saveFile';
import type { ToolPopupContent } from './types';

const EMPTY_GALLERY: GalleryItem[] = [];

const initialGalleryIndex = (gallery: readonly GalleryItem[], image: ToolPopupContent['image']): number => {
    if (gallery.length === 0) return 0;
    const requested = image?.index ?? -1;
    if (requested >= 0 && requested < gallery.length) return requested;
    const matched = image?.url ? gallery.findIndex((item) => item.url === image.url) : -1;
    return matched >= 0 ? matched : 0;
};

export const ImagePreviewDialog: React.FC<ToolPreviewLifecycle & {
    popup: ToolPopupContent;
    onOpenChange: (open: boolean) => void;
    isMobile: boolean;
}> = ({ popup, onOpenChange, isMobile, onOpenChangeComplete, returnFocus }) => {
    const { t, direction } = useI18n();
    const gallery = React.useMemo(() => {
        const baseImage = popup.image;
        if (!baseImage) return EMPTY_GALLERY;
        const fromPopup = Array.isArray(baseImage.gallery)
            ? baseImage.gallery.filter((item): item is GalleryItem => Boolean(item?.url))
            : [];

        if (fromPopup.length > 0) {
            return fromPopup;
        }

        return [{
            url: baseImage.url,
            blob: baseImage.blob,
            mimeType: baseImage.mimeType,
            filename: baseImage.filename,
            size: baseImage.size,
            load: baseImage.load,
        }];
    }, [popup.image]);

    const [openSession, setOpenSession] = React.useState<{ wasOpen: boolean; nonce: number }>({
        wasOpen: popup.open,
        nonce: 0,
    });
    if (popup.open !== openSession.wasOpen) {
        setOpenSession({
            wasOpen: popup.open,
            nonce: popup.open ? openSession.nonce + 1 : openSession.nonce,
        });
    }
    const openKey = `${openSession.nonce}:${popup.image?.url ?? ''}:${popup.image?.index ?? -1}:${gallery.length}`;
    const defaultIndex = initialGalleryIndex(gallery, popup.image);
    const [indexState, setIndexState] = React.useState<{ key: string; index: number }>({
        key: openKey,
        index: defaultIndex,
    });
    const currentIndex = indexState.key === openKey ? indexState.index : defaultIndex;
    const [imageNaturalSize, setImageNaturalSize] = React.useState<{ url: string; width: number; height: number } | null>(null);
    const [canvasElement, setCanvasElement] = React.useState<HTMLDivElement | null>(null);
    const [rootElement, setRootElement] = React.useState<HTMLDivElement | null>(null);
    const imageRef = React.useRef<HTMLImageElement | null>(null);
    const { isRendered, isVisible, isTransitioning, rootRef } = useToolPreviewOverlayState(popup.open, { onOpenChangeComplete, returnFocus });
    const setRootNode = React.useCallback((node: HTMLDivElement | null) => {
        rootRef.current = node;
        setRootElement(node);
    }, [rootRef]);
    const viewport = useWindowViewport(popup.open);
    const canvasSize = useObservedElementSize(canvasElement);

    useDialogOpenClass(popup.open);
    usePreviewDismissLayer(popup.open, onOpenChange);
    useOverlayAutoFocus(popup.open && isRendered, rootRef);

    const currentImage = gallery[currentIndex] ?? gallery[0] ?? popup.image;
    const imageTitle = currentImage?.filename || popup.title || 'Image preview';
    const loadCurrentImage = imageLoader(currentImage);
    const currentFilename = currentImage?.filename;
    const handleDownload = React.useCallback(async () => {
        if (!loadCurrentImage) return;
        try {
            const blob = await loadCurrentImage();
            await saveFile(new File([blob], savedImageName(currentFilename, blob), { type: blob.type }));
        } catch {
            toast.error(t('chat.image.downloadFailed'));
        }
    }, [currentFilename, loadCurrentImage, t]);
    const hasMultipleImages = gallery.length > 1;

    const showPrevious = React.useCallback(() => {
        if (gallery.length <= 1) return;
        setIndexState((previous) => {
            const base = previous.key === openKey ? previous.index : defaultIndex;
            return { key: openKey, index: (base - 1 + gallery.length) % gallery.length };
        });
    }, [defaultIndex, gallery.length, openKey]);

    const showNext = React.useCallback(() => {
        if (gallery.length <= 1) return;
        setIndexState((previous) => {
            const base = previous.key === openKey ? previous.index : defaultIndex;
            return { key: openKey, index: (base + 1) % gallery.length };
        });
    }, [defaultIndex, gallery.length, openKey]);

    const currentImageUrl = currentImage?.url;
    const currentNaturalSize = imageNaturalSize && imageNaturalSize.url === currentImageUrl
        ? imageNaturalSize
        : null;

    const imageDisplaySize = React.useMemo(
        () => getImagePreviewLayout(currentNaturalSize, viewport, isMobile),
        [currentNaturalSize, isMobile, viewport],
    );

    const fallbackCanvasViewport = React.useMemo(
        () => ({ width: Math.max(160, viewport.width), height: Math.max(160, viewport.height - 56) }),
        [viewport.height, viewport.width],
    );
    const desktopFitViewport = React.useMemo(
        () => ({ width: Math.max(160, viewport.width * 0.75), height: Math.max(160, viewport.height * 0.75) }),
        [viewport.height, viewport.width],
    );
    const mobileCanvasViewport = isMobile && canvasSize ? canvasSize : fallbackCanvasViewport;

    const { scale, shownScale, canPan, dragging, zoomAtCenter, reset: resetZoom, handlers: zoomHandlers } = useImageZoom({
        natural: currentNaturalSize,
        viewport: isMobile ? mobileCanvasViewport : desktopFitViewport,
        panViewport: isMobile ? mobileCanvasViewport : fallbackCanvasViewport,
        viewportElement: canvasElement,
        gestureElement: rootElement ?? canvasElement,
        imageRef,
        padding: 0,
        panPadding: isMobile ? 8 : IMAGE_VIEWPORT_PADDING,
        minScaleMode: 'fit',
        enabled: popup.open && Boolean(currentNaturalSize),
        resetKey: `${openSession.nonce}:${currentImageUrl ?? ''}:${currentIndex}`,
    });
    const zoomed = scale !== null;

    useGalleryArrowNavigation({
        enabled: popup.open && !zoomed && hasMultipleImages,
        direction,
        onPrevious: showPrevious,
        onNext: showNext,
    });

    const handleImageLoad = React.useCallback((element: HTMLImageElement) => {
        const width = element.naturalWidth;
        const height = element.naturalHeight;
        const url = currentImage?.url ?? element.getAttribute('src') ?? '';
        if (width > 0 && height > 0) {
            setImageNaturalSize((previous) => {
                if (previous && previous.url === url && previous.width === width && previous.height === height) {
                    return previous;
                }
                return { url, width, height };
            });
        }
    }, [currentImage?.url]);

    if (!isRendered || !currentImage || !globalThis.document) {
        return null;
    }

    const navigationButtons = hasMultipleImages && !zoomed ? (
        <>
            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={showPrevious}
                        className="absolute inset-s-3 top-1/2 -translate-y-1/2 z-10 h-10 w-10 flex items-center justify-center rounded-full bg-surface-elevated/90 text-surface-elevated-foreground hover:bg-surface-elevated focus:outline-none focus:ring-2 focus:ring-ring"
                        aria-label={t('chat.toolOutputDialog.image.previousAria')}
                    >
                        <Icon name="arrow-left-s" className="h-6 w-6" />
                    </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{t('chat.toolOutputDialog.image.previousAria')}</TooltipContent>
            </Tooltip>
            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={showNext}
                        className="absolute inset-e-3 top-1/2 -translate-y-1/2 z-10 h-10 w-10 flex items-center justify-center rounded-full bg-surface-elevated/90 text-surface-elevated-foreground hover:bg-surface-elevated focus:outline-none focus:ring-2 focus:ring-ring"
                        aria-label={t('chat.toolOutputDialog.image.nextAria')}
                    >
                        <Icon name="arrow-right-s" className="h-6 w-6" />
                    </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{t('chat.toolOutputDialog.image.nextAria')}</TooltipContent>
            </Tooltip>
        </>
    ) : null;

    if (isMobile) {
        const mobileImageSize = currentNaturalSize
            ? {
                width: Math.max(1, Math.round(currentNaturalSize.width * shownScale)),
                height: Math.max(1, Math.round(currentNaturalSize.height * shownScale)),
            }
            : null;
        const mobileContent = (
            <div
                ref={setRootNode}
                tabIndex={-1}
                data-image-preview-mobile=""
                style={{ touchAction: 'none' }}
                className={cn(
                    'app-region-no-drag fixed inset-0 z-50 flex flex-col bg-background header-safe-area bottom-safe-area oc-side-safe-area outline-none',
                    popup.open ? 'pointer-events-auto' : 'pointer-events-none',
                    isTransitioning && 'transition-opacity duration-150 ease-out',
                    isVisible ? 'opacity-100' : 'opacity-0',
                )}
            >
                <div className={cn(MOBILE_HEADER_CLASS, 'justify-between border-b border-edge-muted')}>
                    <div className={cn(MOBILE_HEADER_TITLE_CLASS, 'oc-ui-start-align min-w-0 flex-1 truncate ps-2')} dir="auto" title={imageTitle}>
                        {imageTitle}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                        {loadCurrentImage ? (
                            <button
                                type="button"
                                className={MOBILE_HEADER_BUTTON_CLASS}
                                aria-label={t('chat.image.download')}
                                onClick={() => { void handleDownload(); }}
                            >
                                <Icon name="download" className="size-5" />
                            </button>
                        ) : null}
                        <button
                            type="button"
                            className={MOBILE_HEADER_BUTTON_CLASS}
                            aria-label={t('chat.toolOutputDialog.image.closeAria')}
                            onClick={() => onOpenChange(false)}
                        >
                            <Icon name="close" className="size-5" />
                        </button>
                    </div>
                </div>
                <div className="relative flex min-h-0 flex-1 flex-col">
                    {navigationButtons}
                    <div
                        ref={setCanvasElement}
                        dir="ltr"
                        data-image-preview-viewport=""
                        className="min-h-0 flex-1 overflow-auto overscroll-contain outline-none"
                        style={{ touchAction: 'none' }}
                        onDoubleClick={zoomHandlers.onDoubleClick}
                    >
                        <div className={cn(
                            'flex items-center justify-center',
                            zoomed ? 'min-h-full min-w-full w-max p-2' : 'h-full w-full',
                        )}>
                            <StatusImage
                                src={currentImage.url}
                                blob={currentImage.blob}
                                alt={imageTitle}
                                variant="large"
                                imgRef={imageRef}
                                draggable={false}
                                referrerPolicy="no-referrer"
                                className={mobileImageSize ? 'shrink-0' : 'h-full w-full'}
                                style={mobileImageSize ? { width: `${mobileImageSize.width}px`, height: `${mobileImageSize.height}px` } : undefined}
                                imgClassName="block h-full w-full select-none object-contain"
                                onLoad={handleImageLoad}
                            />
                        </div>
                    </div>
                </div>
            </div>
        );

        return <OverlayPortal>{mobileContent}</OverlayPortal>;
    }

    const desktopZoomedSize = zoomed && currentNaturalSize
        ? {
            width: Math.max(1, Math.round(currentNaturalSize.width * shownScale)),
            height: Math.max(1, Math.round(currentNaturalSize.height * shownScale)),
        }
        : null;

    const content = (
        <div
            ref={setRootNode}
            tabIndex={-1}
            style={{ touchAction: 'none' }}
            className={cn('app-region-no-drag fixed inset-0 z-50 outline-none', popup.open ? 'pointer-events-auto' : 'pointer-events-none')}
        >
            <div
                aria-hidden="true"
                className={cn(
                    'oc-glass-backdrop absolute inset-0 bg-surface-overlay/60',
                    zoomed ? 'pointer-events-none opacity-0' : (isVisible ? 'opacity-100' : 'opacity-0'),
                    !zoomed && isTransitioning && 'transition-opacity duration-150 ease-out',
                )}
                onMouseDown={() => {
                    if (!zoomed) onOpenChange(false);
                }}
            />

            {navigationButtons}

            <div
                className={cn(
                    'absolute inset-0 flex',
                    zoomed
                        ? cn(
                            'flex-col bg-background header-safe-area oc-side-safe-area',
                            popup.open ? 'pointer-events-auto' : 'pointer-events-none',
                            isTransitioning && 'transition-opacity duration-150 ease-out',
                            isVisible ? 'opacity-100' : 'opacity-0',
                        )
                        : 'pointer-events-none items-center justify-center p-4',
                )}
            >
                <div
                    className={cn(
                        'flex flex-col',
                        zoomed
                            ? 'min-h-0 flex-1 w-full'
                            : cn(
                                'pointer-events-none',
                                isTransitioning && 'transition-opacity duration-150 ease-out',
                                isVisible ? 'opacity-100' : 'opacity-0',
                            ),
                    )}
                    style={zoomed ? undefined : { width: `${imageDisplaySize.columnWidth}px` }}
                >
                    <div
                        className={cn(
                            'flex shrink-0 items-center justify-between gap-2',
                            popup.open ? 'pointer-events-auto' : 'pointer-events-none',
                            zoomed
                                ? 'min-h-[var(--oc-header-height,56px)] border-b border-edge-muted ps-[var(--oc-titlebar-start-inset,0.75rem)] pe-[var(--oc-titlebar-end-inset,0.75rem)]'
                                : 'pb-2',
                        )}
                    >
                        <div className="oc-ui-start-align min-w-0 flex-1 text-foreground typography-ui-header font-semibold truncate" dir="auto" title={imageTitle}>
                            {imageTitle}
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                            {zoomed ? (
                                <div className="me-1.5 flex items-center gap-0.5">
                                    <ButtonTooltip side="bottom" label={t('filesView.artifact.image.zoomOut')}>
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            aria-label={t('filesView.artifact.image.zoomOut')}
                                            disabled={!currentNaturalSize}
                                            onClick={() => zoomAtCenter(stepImageScale(shownScale, -1))}
                                        >
                                            <Icon name="subtract" className="size-3.5" />
                                        </Button>
                                    </ButtonTooltip>
                                    <ButtonTooltip side="bottom" label={t('filesView.artifact.image.actualTitle')}>
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            className="min-w-11 tabular-nums"
                                            aria-label={t('filesView.artifact.image.actualTitle')}
                                            disabled={!currentNaturalSize}
                                            onClick={() => zoomAtCenter(1)}
                                        >
                                            {`${Math.round(shownScale * 100)}%`}
                                        </Button>
                                    </ButtonTooltip>
                                    <ButtonTooltip side="bottom" label={t('filesView.artifact.image.zoomIn')}>
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            aria-label={t('filesView.artifact.image.zoomIn')}
                                            disabled={!currentNaturalSize}
                                            onClick={() => zoomAtCenter(stepImageScale(shownScale, 1))}
                                        >
                                            <Icon name="add" className="size-3.5" />
                                        </Button>
                                    </ButtonTooltip>
                                    <ButtonTooltip side="bottom" label={t('filesView.artifact.image.fitTitle')}>
                                        <Button
                                            variant="chip"
                                            size="xs"
                                            aria-pressed={false}
                                            aria-label={t('filesView.artifact.image.fitTitle')}
                                            onClick={resetZoom}
                                        >
                                            {t('filesView.artifact.image.fit')}
                                        </Button>
                                    </ButtonTooltip>
                                </div>
                            ) : null}
                            {loadCurrentImage ? (
                                <ToolbarTooltipButton label={t('chat.image.download')} icon="download" onClick={() => { void handleDownload(); }} />
                            ) : null}
                            <ToolbarTooltipButton
                                label={t('chat.toolOutputDialog.image.closeAria')}
                                icon="close"
                                onClick={() => onOpenChange(false)}
                            />
                        </div>
                    </div>

                    <div
                        ref={setCanvasElement}
                        dir="ltr"
                        data-image-preview-viewport=""
                        className={cn(
                            zoomed
                                ? cn(
                                    'min-h-0 flex-1 overflow-auto overscroll-contain outline-none',
                                    canPan ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-out',
                                )
                                : cn(popup.open ? 'pointer-events-auto' : 'pointer-events-none', 'self-center cursor-zoom-in'),
                        )}
                        style={zoomed ? { touchAction: 'none' } : { width: `${imageDisplaySize.width}px`, height: `${imageDisplaySize.height}px`, touchAction: 'none' }}
                        onPointerDown={zoomHandlers.onPointerDown}
                        onPointerMove={zoomHandlers.onPointerMove}
                        onPointerUp={zoomHandlers.onPointerUp}
                        onPointerCancel={zoomHandlers.onPointerCancel}
                        onDoubleClick={zoomHandlers.onDoubleClick}
                    >
                        <div className={zoomed ? 'flex min-h-full min-w-full w-max items-center justify-center p-3' : 'h-full w-full'}>
                            <StatusImage
                                src={currentImage.url}
                                blob={currentImage.blob}
                                alt={imageTitle}
                                variant="large"
                                imgRef={imageRef}
                                draggable={false}
                                referrerPolicy="no-referrer"
                                className={desktopZoomedSize ? 'shrink-0' : 'h-full w-full'}
                                style={desktopZoomedSize ? { width: `${desktopZoomedSize.width}px`, height: `${desktopZoomedSize.height}px` } : undefined}
                                imgClassName="block h-full w-full select-none object-contain"
                                onLoad={handleImageLoad}
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );

    return <OverlayPortal>{content}</OverlayPortal>;
};
