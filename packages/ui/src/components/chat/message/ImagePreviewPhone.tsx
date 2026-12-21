import React from 'react';
import { flushSync } from 'react-dom';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ContentLoadingState, ContentState } from '@/components/ui/content-state';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from '@/components/ui/mobileHeader';
import { useImageViewerInput, type ImageViewerInput } from '@/hooks/useImageViewerInput';
import { useElementSize } from '@/hooks/useElementSize';
import { useMeasuredArea, type AreaChange } from '@/hooks/useMeasuredArea';
import { usePreviewDismissLayer } from '@/hooks/usePreviewDismissLayer';
import { useShownAfterFrame } from '@/hooks/useShownAfterFrame';
import type { ToolPreviewLifecycle } from '@/hooks/useToolPreviewOverlayState';
import { registerCloseTabTarget } from '@/lib/closeTabTarget';
import { useI18n } from '@/lib/i18n';
import { pictureDisplayName } from '@/lib/pictureActions';
import { cn } from '@/lib/utils';
import { stripHeight } from './imagePreviewLayout';
import { ImagePreviewStrip } from './ImagePreviewStrip';
import {
    actualSizeView,
    clampOffset,
    clampScale,
    classifyDrag,
    dismissProgress,
    doubleTapView,
    fitView,
    frameCenterPoint,
    isAtFit,
    normalizeView,
    releaseDrag,
    resistScale,
    stepIndex,
    stepScale,
    zoomAround,
    zoomRange,
    type ImageView,
    type Insets,
    type Point,
    type Size,
} from './imageViewerMath';
import { ImageStage, percentLabel, placeShift, settleShift, viewTransform } from './imageViewerStage';
import type { GalleryItem } from './imagePreviewSource';
import { exceedsPreviewLimits } from './imagePreviewSource';
import type { ToolPopupContent } from './types';
import type { ImagePreviewGallery, ImageSize } from './useImagePreviewGallery';
import { ImageAnnotationCanvas } from './ImageAnnotationCanvas';
import { AnnotationConfirmation, AnnotationDock, AnnotationToggle } from './ImageAnnotationTools';
import { canExportPicture } from './imageAnnotationExport';
import type { Annotation } from './useImageAnnotation';
import { ViewerImage } from './ViewerImage';

type ImagePreviewProps = ToolPreviewLifecycle & {
    popup: ToolPopupContent;
    gallery: ImagePreviewGallery;
    editor: Annotation;
    onOpenChange: (open: boolean) => void;
};

const BAR_HEIGHT = 56;
const CHECKER_SQUARE = 12;
const PAGE_GAP = 24;
const SR_ONLY = 'sr-only';
const EDGE_RESISTANCE = 0.3;
const CONTROL_SELECTOR = 'button, a, input, textarea, [data-image-strip], [data-image-annotator-ui]';

type PhoneDrag = { kind: 'undecided' | 'page' | 'dismiss' | 'pan'; base: ImageView };

const NeighbourPage: React.FC<{
    item: GalleryItem;
    bytes: Blob | undefined;
    alt: string;
    offset: number;
    frame: Size;
    natural: ImageSize | null;
    view: ImageView | null;
    onLoad: (image: HTMLImageElement) => void;
}> = ({ item, bytes, alt, offset, frame, natural, view, onLoad }) => (
    <div
        aria-hidden="true"
        inert
        className="absolute inset-0"
        style={{ transform: `translateX(${offset * (frame.width + PAGE_GAP)}px)` }}
    >
        <div
            className={cn('absolute left-1/2 top-1/2 origin-center', natural && 'oc-checkerboard')}
            style={natural && view
                ? { width: natural.width, height: natural.height, transform: viewTransform(view), backgroundSize: `${CHECKER_SQUARE / view.scale}px ${CHECKER_SQUARE / view.scale}px` }
                : { width: frame.width, height: frame.height, transform: 'translate(-50%, -50%)' }}
        >
            <ViewerImage item={item} bytes={bytes} alt={alt} attempt={0} className={natural ? undefined : 'invisible object-contain'} onLoad={onLoad} onError={() => undefined} />
        </div>
    </div>
);

export const ImagePreviewPhone: React.FC<ImagePreviewProps> = ({ popup, editor, onOpenChange, onOpenChangeComplete, returnFocus, gallery }) => {
    const { t, direction } = useI18n();
    const { items, index, current, select, view, setView, sizeOf, recordSize, bytesOf, bytesFailed, requestBytes, retryBytes, bytesTooLarge, download, share, shareSheetOpen } = gallery;
    const natural = sizeOf(current.url);
    const [chromeHidden, setChromeHidden] = React.useState(false);
    const [wasOpen, setWasOpen] = React.useState(popup.open);
    if (popup.open !== wasOpen) {
        setWasOpen(popup.open);
        if (popup.open) setChromeHidden(false);
    }
    const [headerRef, headerSize] = useElementSize<HTMLDivElement>();
    const [bottomBarRef, bottomBarSize] = useElementSize<HTMLDivElement>();
    const [attempt, setAttempt] = React.useState(0);
    const [failedKey, setFailedKey] = React.useState<string | null>(null);
    const stageRef = React.useRef<ImageStage | null>(null);
    stageRef.current ??= new ImageStage({ scale: 1, x: 0, y: 0 });
    const stage = stageRef.current;
    const hasMultipleImages = items.length > 1;
    const labelOf = (itemIndex: number) => pictureDisplayName(items[itemIndex]?.filename) ?? t('chat.imageViewer.untitled', { number: itemIndex + 1 });
    const title = labelOf(index);
    const currentBytes = bytesOf(index);
    const loadKey = `${current.url}:${attempt}`;
    const failed = failedKey === loadKey || bytesFailed(index);
    const [tooLargeKey, setTooLargeKey] = React.useState<string | null>(null);
    const tooLarge = tooLargeKey === loadKey || bytesTooLarge(index) || exceedsPreviewLimits(currentBytes);
    const canAnnotate = natural !== null && !failed && !tooLarge && canExportPicture(current, currentBytes);
    const afterOpen = useShownAfterFrame(popup.open);
    const rtl = direction === 'rtl';

    const headerHeight = headerSize && headerSize.height > 0 ? headerSize.height : BAR_HEIGHT;
    const bottomBarHeight = bottomBarSize && bottomBarSize.height > 0 ? bottomBarSize.height : stripHeight('phone');
    const insetsFor = (hidden: boolean): Insets => ({
        top: hidden ? 0 : headerHeight,
        right: 0,
        bottom: hidden || (!hasMultipleImages && !editor.active) ? 0 : bottomBarHeight,
        left: 0,
    });

    const onAreaChange = (change: AreaChange) => {
        const live = liveRef.current;
        if (!live.natural || !live.view) return;
        if (change.rotated) {
            setView(null);
            return;
        }
        setView(normalizeView(live.view, live.natural, change.to, live.insets));
    };
    const [measureFrame, frame] = useMeasuredArea<HTMLDivElement>(onAreaChange);
    const frameElementRef = React.useRef<HTMLDivElement | null>(null);
    const frameRef = React.useCallback((node: HTMLDivElement | null) => {
        frameElementRef.current = node;
        return measureFrame(node);
    }, [measureFrame]);

    const insets = insetsFor(chromeHidden);
    const fitted: ImageView = natural && frame ? fitView(natural, frame, insets) : { scale: 1, x: 0, y: 0 };
    const fit = fitted.scale;
    const range = zoomRange(fit);
    const shown: ImageView = view ?? fitted;
    const atActualSize = natural !== null && Math.abs(shown.scale - 1) < 0.001 && !isAtFit(shown.scale, fit);
    const showsActualSize = natural !== null && fit < 0.999;
    const live = { natural, frame, fit, fitted, range, insets, view, index, count: items.length };
    const liveRef = React.useRef(live);
    liveRef.current = live;

    const pagesRef = React.useRef<HTMLDivElement | null>(null);
    const backdropRef = React.useRef<HTMLDivElement | null>(null);
    const gestureRef = React.useRef<{ drag: PhoneDrag | null; pinch: { base: ImageView; focal: Point } | null; wheel: boolean }>({ drag: null, pinch: null, wheel: false });

    const commit = (next: ImageView | null, animate = false) => {
        const state = liveRef.current;
        if (!state.natural || !state.frame) return;
        const target = !next || isAtFit(next.scale, state.fit) ? null : clampOffset(next, state.natural, state.frame, state.insets);
        const shownTarget = target ?? state.fitted;
        if (animate) void stage.settle(shownTarget);
        else stage.show(shownTarget);
        setView(target);
    };

    const zoomStep = (step: 1 | -1) => {
        const state = liveRef.current;
        if (!state.natural) return;
        const base = state.view ?? state.fitted;
        stage.sync(base);
        commit(zoomAround(base, stepScale(base.scale, step, state.range), { x: 0, y: 0 }));
    };

    const toggleActualSize = () => {
        const state = liveRef.current;
        if (!state.natural || !state.frame) return;
        stage.sync(state.view ?? state.fitted);
        if (atActualSize) commit(null);
        else commit(actualSizeView(state.natural, state.frame, state.insets));
    };

    const stepTo = (delta: number) => {
        const state = liveRef.current;
        const next = stepIndex(state.index, delta, state.count);
        if (next === null || next === state.index) return;
        editor.guard(() => {
            select(next);
        });
    };

    const close = editor.requestClose;
    const stepBack = (): boolean => {
        if (editor.escape()) return true;
        if (liveRef.current.view === null) return false;
        commit(null);
        setChromeHidden(false);
        return true;
    };
    usePreviewDismissLayer(popup.open, close, stepBack, onOpenChange);

    const focalOf = (client: Point): Point => {
        const element = frameElementRef.current;
        if (!element) return { x: 0, y: 0 };
        const rect = element.getBoundingClientRect();
        return frameCenterPoint(client, { left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    };

    const startFrom = (): ImageView => {
        const state = liveRef.current;
        const base = state.view ?? state.fitted;
        stage.sync(base);
        return base;
    };

    const neighbourExists = (towardNext: boolean): boolean => stepIndex(liveRef.current.index, towardNext ? 1 : -1, liveRef.current.count) !== null;

    const pageTo = (towardNext: boolean, fromX: number) => {
        const state = liveRef.current;
        if (!state.frame) return;
        const travel = (state.frame.width + PAGE_GAP) * ((towardNext !== rtl) ? -1 : 1);
        void settleShift(pagesRef.current, { x: fromX, y: 0 }, { x: travel, y: 0 }).then(() => {
            flushSync(() => stepTo(towardNext ? 1 : -1));
            placeShift(pagesRef.current, { x: 0, y: 0 });
        });
    };

    const input: ImageViewerInput = {
        ignores: (target) => shareSheetOpen() || (target instanceof Element && target.closest(CONTROL_SELECTOR) !== null),
        wheelZoom: (factor, at) => {
            const state = liveRef.current;
            if (!state.natural || !state.frame) return;
            if (!gestureRef.current.wheel) {
                gestureRef.current.wheel = true;
                startFrom();
            }
            const scale = clampScale(stage.view.scale * factor, state.range);
            stage.show(clampOffset(zoomAround(stage.view, scale, focalOf(at)), state.natural, state.frame, state.insets));
        },
        wheelPan: (dx, dy) => {
            const state = liveRef.current;
            if (!state.natural || !state.frame || (state.view === null && !gestureRef.current.wheel)) return;
            if (!gestureRef.current.wheel) {
                gestureRef.current.wheel = true;
                startFrom();
            }
            stage.show(clampOffset({ ...stage.view, x: stage.view.x - dx, y: stage.view.y - dy }, state.natural, state.frame, state.insets));
        },
        wheelEnd: () => {
            if (!gestureRef.current.wheel) return;
            gestureRef.current.wheel = false;
            commit(stage.view);
        },
        pinchStart: (at) => {
            editor.cancelStroke.current?.();
            if (!liveRef.current.natural) return;
            gestureRef.current.drag = null;
            gestureRef.current.pinch = { base: startFrom(), focal: focalOf(at) };
        },
        pinchMove: (ratio, at) => {
            const pinch = gestureRef.current.pinch;
            const state = liveRef.current;
            if (!pinch || !state.natural || !state.frame) return;
            const scale = resistScale(pinch.base.scale * ratio, state.range);
            const moved = zoomAround(pinch.base, scale, pinch.focal);
            const focal = focalOf(at);
            const next = { scale, x: moved.x + focal.x - pinch.focal.x, y: moved.y + focal.y - pinch.focal.y };
            stage.show(scale >= state.fit ? clampOffset(next, state.natural, state.frame, state.insets) : next);
        },
        pinchEnd: () => {
            if (!gestureRef.current.pinch) return;
            gestureRef.current.pinch = null;
            const settled = stage.view;
            commit(isAtFit(settled.scale, liveRef.current.fit) ? null : settled, true);
        },
        dragStart: (_from, _pointer, afterPinch) => {
            if (editor.active) return false;
            if (afterPinch && liveRef.current.view === null) return false;
            gestureRef.current.drag = { kind: 'undecided', base: startFrom() };
            return true;
        },
        dragMove: (delta) => {
            const drag = gestureRef.current.drag;
            const state = liveRef.current;
            if (!drag || !state.frame) return;
            if (drag.kind === 'undecided') {
                const atFit = state.view === null;
                drag.kind = classifyDrag(delta.x, delta.y, atFit) ?? 'undecided';
                if (drag.kind === 'page' && state.count < 2) drag.kind = 'undecided';
            }
            if (drag.kind === 'pan' && state.natural) {
                stage.show(clampOffset({ ...drag.base, x: drag.base.x + delta.x, y: drag.base.y + delta.y }, state.natural, state.frame, state.insets));
            } else if (drag.kind === 'page') {
                const towardNext = (delta.x < 0) !== rtl;
                placeShift(pagesRef.current, { x: neighbourExists(towardNext) ? delta.x : delta.x * EDGE_RESISTANCE, y: 0 });
            } else if (drag.kind === 'dismiss') {
                const pull = Math.max(0, delta.y);
                stage.show({ ...drag.base, x: drag.base.x + delta.x * EDGE_RESISTANCE, y: drag.base.y + pull });
                placeShift(backdropRef.current, { x: 0, y: 0, opacity: 1 - dismissProgress(pull, state.frame.height) });
            }
        },
        dragEnd: (delta, velocity, cancelled) => {
            const drag = gestureRef.current.drag;
            gestureRef.current.drag = null;
            const state = liveRef.current;
            if (!drag || !state.frame) return;
            if (drag.kind === 'pan') {
                commit(stage.view);
                return;
            }
            if (drag.kind === 'page') {
                const towardNext = (delta.x < 0) !== rtl;
                const shifted = neighbourExists(towardNext) ? delta.x : delta.x * EDGE_RESISTANCE;
                const outcome = cancelled ? 'return' : releaseDrag('page', delta, velocity, state.frame, rtl
                    ? { previous: neighbourExists(true), next: neighbourExists(false) }
                    : { previous: neighbourExists(false), next: neighbourExists(true) });
                if (editor.dirty && (outcome === 'next' || outcome === 'previous')) {
                    placeShift(pagesRef.current, { x: 0, y: 0 });
                    stepTo(towardNext ? 1 : -1);
                } else if (outcome === 'next' || outcome === 'previous') pageTo(towardNext, shifted);
                else void settleShift(pagesRef.current, { x: shifted, y: 0 }, { x: 0, y: 0 });
                return;
            }
            if (drag.kind === 'dismiss') {
                const pull = Math.max(0, delta.y);
                if (!cancelled && releaseDrag('dismiss', delta, velocity, state.frame, { previous: false, next: false }) === 'dismiss') {
                    close();
                    if (!editor.dirty) return;
                }
                void stage.settle(drag.base);
                void settleShift(backdropRef.current, { x: 0, y: 0, opacity: 1 - dismissProgress(pull, state.frame.height) }, { x: 0, y: 0, opacity: 1 });
            }
        },
        tap: () => {
            if (editor.active) return;
            const state = liveRef.current;
            const nextHidden = !chromeHidden;
            const nextInsets = insetsFor(nextHidden);
            if (state.view && state.natural && state.frame) {
                const normalized = normalizeView(state.view, state.natural, state.frame, nextInsets);
                if (!normalized) {
                    stage.show(fitView(state.natural, state.frame, nextInsets));
                    setView(null);
                } else if (normalized.x !== state.view.x || normalized.y !== state.view.y || normalized.scale !== state.view.scale) {
                    stage.show(normalized);
                    setView(normalized);
                }
            }
            setChromeHidden(nextHidden);
        },
        doubleTap: (at) => {
            if (editor.active) return;
            const state = liveRef.current;
            if (!state.natural || !state.frame) return;
            const base = startFrom();
            if (state.view !== null) {
                commit(null, true);
                return;
            }
            commit(doubleTapView(base, state.natural, state.frame, focalOf(at), state.insets, state.fit), true);
        },
    };
    const inputRef = useImageViewerInput(input);

    const rootRef = React.useCallback((node: HTMLDivElement | null) => {
        if (!node) return undefined;
        const detachInput = inputRef(node);
        const unregister = registerCloseTabTarget(close, { current: node }, 2);
        return () => {
            detachInput?.();
            unregister();
        };
    }, [inputRef, close]);

    const onLoad = (image: HTMLImageElement) => {
        const size = { width: image.naturalWidth, height: image.naturalHeight };
        if (size.width <= 0 || size.height <= 0) return;
        if (exceedsPreviewLimits(undefined, size)) setTooLargeKey(loadKey);
        else recordSize(current.url, size);
    };

    const retry = () => {
        setFailedKey(null);
        setAttempt((value) => value + 1);
        if (current.protected) retryBytes(index);
    };

    const neighbours = afterOpen && natural && frame ? [-1, 1].flatMap((delta) => {
        const neighbourIndex = stepIndex(index, delta, items.length);
        const item = neighbourIndex === null ? undefined : items[neighbourIndex];
        if (neighbourIndex === null || !item) return [];
        return [{ delta, item, neighbourIndex }];
    }) : [];

    const chromeClass = cn('transition-opacity duration-150 ease-out motion-reduce:transition-none', chromeHidden && 'pointer-events-none opacity-0');

    const announcement = failed ? t('common.image.loadFailed')
        : tooLarge ? t('chat.imageViewer.tooLarge')
            : view !== null ? t('chat.imageViewer.zoomLevel', { percent: percentLabel(view.scale) })
                : t('chat.imageViewer.position', { name: title, position: index + 1, count: items.length });

    return (
        <Dialog open={popup.open} onOpenChange={(next) => { if (!next) close(); }} onOpenChangeComplete={onOpenChangeComplete}>
            <DialogContent
                aria-label={title}
                showCloseButton={false}
                onKeyUp={event => { if (event.key === ' ') editor.space.current = false; }}
                onKeyDown={editor.keyDown}
                fullWindow
                layerClassName="items-start p-0 z-[70]"
                backdropProps={{ className: 'z-[70] bg-transparent backdrop-blur-none' }}
                finalFocus={() => editor.finalFocus(returnFocus)}
                className="oc-side-safe-area h-full w-full max-h-none max-w-none gap-0 overflow-clip rounded-none bg-transparent p-0 shadow-none data-[starting-style]:scale-100 data-[ending-style]:scale-100"
            >
                <div ref={rootRef} className="relative h-full w-full touch-none select-none overscroll-contain" data-image-viewer="phone">
                    <div ref={backdropRef} aria-hidden="true" className="absolute inset-0 bg-background" />
                    <div ref={frameRef} data-image-frame="" className="absolute inset-0 overflow-clip">
                        {frame ? (
                            <div ref={pagesRef} className="absolute inset-0">
                                {failed || tooLarge ? null : (
                                    <div
                                        ref={stage.attachPicture}
                                        className={cn('absolute left-1/2 top-1/2 origin-center', natural && 'oc-checkerboard')}
                                        style={natural
                                            ? { width: natural.width, height: natural.height, transform: viewTransform(shown), backgroundSize: `${CHECKER_SQUARE / fit}px ${CHECKER_SQUARE / fit}px` }
                                            : { width: frame.width, height: frame.height, transform: 'translate(-50%, -50%)' }}
                                    >
                                        <ViewerImage
                                            item={current}
                                            bytes={currentBytes}
                                            alt={title}
                                            attempt={attempt}
                                            className={natural ? undefined : 'invisible object-contain'}
                                            onLoad={onLoad}
                                            onError={() => setFailedKey(loadKey)}
                                        />
                                        {natural && (editor.active || editor.dirty) && <ImageAnnotationCanvas editor={editor} size={natural} fit={fit} scale={shown.scale} />}
                                    </div>
                                )}
                                {neighbours.map(({ delta, item, neighbourIndex }) => {
                                    const neighbourNatural = sizeOf(item.url);
                                    return (
                                        <NeighbourPage
                                            key={`${neighbourIndex}:${item.url}`}
                                            item={item}
                                            bytes={bytesOf(neighbourIndex)}
                                            alt={labelOf(neighbourIndex)}
                                            offset={rtl ? -delta : delta}
                                            frame={frame}
                                            natural={neighbourNatural}
                                            view={neighbourNatural ? fitView(neighbourNatural, frame, insets) : null}
                                            onLoad={(image) => {
                                                const size = { width: image.naturalWidth, height: image.naturalHeight };
                                                if (size.width <= 0 || size.height <= 0) return;
                                                if (!exceedsPreviewLimits(undefined, size)) recordSize(item.url, size);
                                            }}
                                        />
                                    );
                                })}
                            </div>
                        ) : null}
                        {!natural && !failed && !tooLarge ? (
                            <ContentLoadingState label={t('common.image.loading')} className="pointer-events-none absolute inset-0" />
                        ) : null}
                        {tooLarge && !failed ? (
                            <ContentState
                                className="absolute inset-0"
                                icon={<Icon name="image" className="size-10 text-muted-foreground" />}
                                title={t('chat.imageViewer.tooLarge')}
                                actions={download ? (
                                    <Button type="button" variant="outline" size="sm" onClick={download}>
                                        <Icon name="download" className="me-2 size-4" />
                                        {t('chat.image.download')}
                                    </Button>
                                ) : undefined}
                            />
                        ) : null}
                        {failed ? (
                            <ContentState
                                className="absolute inset-0"
                                icon={<Icon name="image" className="size-10 text-muted-foreground" />}
                                title={t('common.image.loadFailed')}
                                actions={(
                                    <Button type="button" variant="outline" size="sm" onClick={retry}>
                                        <Icon name="refresh" className="me-2 size-4" />
                                        {t('common.image.retry')}
                                    </Button>
                                )}
                            />
                        ) : null}
                    </div>

                    <div
                        ref={headerRef}
                        data-image-title-row=""
                        inert={chromeHidden}
                        className={cn('oc-window-top absolute inset-x-0 top-0 bg-background pt-[var(--oc-safe-area-top)]', chromeClass)}
                    >
                        <div className={MOBILE_HEADER_CLASS}>
                            <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('chat.toolOutputDialog.image.closeAria')} onClick={close}>
                                <Icon name="close" className="size-5" />
                            </button>
                            <div dir="auto" className={cn(MOBILE_HEADER_TITLE_CLASS, 'min-w-0 flex-1 truncate')}>{title}</div>
                            {canAnnotate ? <AnnotationToggle editor={editor} phone /> : null}
                            {showsActualSize ? (
                                <button
                                    type="button"
                                    className={cn(MOBILE_HEADER_BUTTON_CLASS, 'typography-ui-label font-medium tabular-nums', atActualSize && 'bg-interactive-selection text-interactive-selection-foreground')}
                                    aria-label={atActualSize ? t('filesView.artifact.image.fitTitle') : t('filesView.artifact.image.actualTitle')}
                                    aria-pressed={atActualSize}
                                    onClick={toggleActualSize}
                                >
                                    1:1
                                </button>
                            ) : null}
                            {download ? (
                                <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('chat.image.download')} onClick={download}>
                                    <Icon name="download" className="size-5" />
                                </button>
                            ) : null}
                            {share ? (
                                <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('chat.imageViewer.share')} onClick={share}>
                                    <Icon name="share" className="size-5" />
                                </button>
                            ) : null}
                        </div>
                    </div>

                    {editor.active ? (
                        <div ref={bottomBarRef} className="absolute inset-x-0 bottom-0 pb-[var(--oc-safe-area-bottom)]">
                            <AnnotationDock editor={editor} fit={fit} />
                        </div>
                    ) : hasMultipleImages && afterOpen ? (
                        <div ref={bottomBarRef} data-image-bottom-bar="" inert={chromeHidden} className={cn('absolute inset-x-0 bottom-0 bg-background pb-[var(--oc-safe-area-bottom)]', chromeClass)}>
                            <ImagePreviewStrip
                                items={items}
                                index={index}
                                bytesOf={bytesOf}
                                bytesUnavailable={(itemIndex) => bytesFailed(itemIndex) || bytesTooLarge(itemIndex)}
                                requestBytes={requestBytes}
                                labelOf={labelOf}
                                onSelect={(next) => stepTo(next - index)}
                                variant="phone"
                            />
                        </div>
                    ) : null}

                    <div className={SR_ONLY}>
                        {hasMultipleImages ? (
                            <>
                                <button type="button" disabled={index === 0} onClick={() => stepTo(-1)}>{t('chat.toolOutputDialog.image.previousAria')}</button>
                                <button type="button" disabled={index === items.length - 1} onClick={() => stepTo(1)}>{t('chat.toolOutputDialog.image.nextAria')}</button>
                            </>
                        ) : null}
                        <button type="button" disabled={!natural || shown.scale >= range.max} onClick={() => zoomStep(1)}>{t('filesView.artifact.image.zoomIn')}</button>
                        <button type="button" disabled={!natural || isAtFit(shown.scale, fit)} onClick={() => zoomStep(-1)}>{t('filesView.artifact.image.zoomOut')}</button>
                        <button type="button" disabled={!natural || view === null} onClick={() => commit(null)}>{t('filesView.artifact.image.fitTitle')}</button>
                    </div>
                    <div aria-live="polite" className="sr-only">{announcement}</div>
                </div>
                <AnnotationConfirmation editor={editor} />
            </DialogContent>
        </Dialog>
    );
};
