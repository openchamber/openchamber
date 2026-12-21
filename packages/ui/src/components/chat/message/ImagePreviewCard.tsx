import React from 'react';
import { flushSync } from 'react-dom';

import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip, TooltipLabelWithShortcut, ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { ContentLoadingState, ContentState } from '@/components/ui/content-state';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isEditableEventTarget } from '@/hooks/keyboard-shortcut-dom';
import { useElementSize } from '@/hooks/useElementSize';
import { useImageViewerInput, type ImageViewerInput } from '@/hooks/useImageViewerInput';
import { useImageViewerZoomCommands } from '@/hooks/useImageViewerZoomCommands';
import { useMeasuredArea, type AreaChange } from '@/hooks/useMeasuredArea';
import { useShownAfterFrame } from '@/hooks/useShownAfterFrame';
import { usePreviewDismissLayer } from '@/hooks/usePreviewDismissLayer';
import type { ToolPreviewLifecycle } from '@/hooks/useToolPreviewOverlayState';
import { registerCloseTabTarget } from '@/lib/closeTabTarget';
import { isDesktopShell } from '@/lib/desktop';
import type { ZoomCommand } from '@/lib/zoomCommands';
import { useI18n } from '@/lib/i18n';
import { pictureDisplayName } from '@/lib/pictureActions';
import { eventMatchesShortcut, formatShortcutForDisplay } from '@/lib/shortcuts/bindings';
import { getEffectiveShortcutCombo } from '@/lib/shortcuts/schema';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { getCardLayout, stripHeight, titleRowFitsScaleControls } from './imagePreviewLayout';
import { ImagePreviewStrip } from './ImagePreviewStrip';
import {
    clampOffset,
    clampScale,
    classifyDrag,
    doubleTapView,
    fitScale,
    frameCenterPoint,
    isAtFit,
    reanchorView,
    releaseDrag,
    resistScale,
    resizeView,
    stepIndex,
    stepScale,
    zoomAround,
    zoomRange,
    type ImageView,
    type Insets,
    type Point,
    type Rect,
    type Size,
} from './imageViewerMath';
import { ImageStage, percentLabel, viewTransform } from './imageViewerStage';
import { exceedsPreviewLimits } from './imagePreviewSource';
import type { ToolPopupContent } from './types';
import type { ImagePreviewGallery } from './useImagePreviewGallery';
import { ImageAnnotationCanvas } from './ImageAnnotationCanvas';
import { AnnotationBar, AnnotationConfirmation, AnnotationTextField, AnnotationToggle } from './ImageAnnotationTools';
import { bounds } from './imageAnnotation';
import { canExportPicture } from './imageAnnotationExport';
import type { Annotation } from './useImageAnnotation';
import { ViewerImage } from './ViewerImage';

type ImagePreviewProps = ToolPreviewLifecycle & {
    popup: ToolPopupContent;
    gallery: ImagePreviewGallery;
    editor: Annotation;
    onOpenChange: (open: boolean) => void;
};

const DEFAULT_HEADER_HEIGHT = 32;
const CHECKER_SQUARE = 12;
const STRIP_SPACE = stripHeight('card') + 16;
const ARROW_REACH = 60;
const ANNOTATION_BAR_SPACE = 44;
const KEY_PAN_SHARE = 0.15;
const PAN_KEYS = new Map<string, Point>([['ArrowLeft', { x: 1, y: 0 }], ['ArrowRight', { x: -1, y: 0 }], ['ArrowUp', { x: 0, y: 1 }], ['ArrowDown', { x: 0, y: -1 }]]);

const chromeOf = (header: number, strip: number) => ({ header, strip, safeTop: 0, safeBottom: 0 });
const CONTROL_SELECTOR = 'button, a, input, textarea, [data-image-strip], [data-image-annotator-ui]';
const NOT_BACKDROP_SELECTOR = '[data-image-title-row], [data-image-frame], button, a, [data-image-strip], [data-image-annotator-ui]';
const ARROW_CLASS = 'absolute top-1/2 -translate-y-1/2 z-10 h-10 w-10 flex items-center justify-center rounded-full bg-surface-elevated/90 text-surface-elevated-foreground hover:bg-surface-elevated disabled:opacity-40 disabled:hover:bg-surface-elevated/90 focus:outline-none';

type DragMode = { kind: 'pan'; base: ImageView } | { kind: 'page' } | { kind: 'idle' };

const rectOf = (element: Element | null): Rect | null => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
};

const sideInsets = (area: Size, frame: Size, arrows: boolean): Insets => {
    const reach = arrows ? Math.max(0, ARROW_REACH - (area.width - frame.width) / 2) : 0;
    return { top: 0, right: reach, bottom: 0, left: reach };
};

export const ImagePreviewCard: React.FC<ImagePreviewProps> = ({ popup, editor, onOpenChange, onOpenChangeComplete, returnFocus, gallery }) => {
    const { t, direction } = useI18n();
    const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
    const { items, index, current, select, view, setView, sizeOf, recordSize, bytesOf, bytesFailed, requestBytes, retryBytes, bytesTooLarge, download, share, shareSheetOpen } = gallery;
    const natural = sizeOf(current.url);
    const [growing, setGrowing] = React.useState(false);
    const [attempt, setAttempt] = React.useState(0);
    const [failedKey, setFailedKey] = React.useState<string | null>(null);
    const stageRef = React.useRef<ImageStage | null>(null);
    stageRef.current ??= new ImageStage({ scale: 1, x: 0, y: 0 });
    const stage = stageRef.current;
    const frameRef = React.useRef<HTMLDivElement | null>(null);
    const settleGenerationRef = React.useRef(0);
    const settlingRef = React.useRef<number | null>(null);
    const gestureRef = React.useRef<{ active: boolean; pinch: { base: ImageView; focal: Point } | null; drag: DragMode }>({ active: false, pinch: null, drag: { kind: 'idle' } });

    const hasMultipleImages = items.length > 1;
    const labelOf = (itemIndex: number) => pictureDisplayName(items[itemIndex]?.filename) ?? t('chat.imageViewer.untitled', { number: itemIndex + 1 });
    const imageTitle = labelOf(index);
    const stripShown = useShownAfterFrame(popup.open && hasMultipleImages);
    const currentBytes = bytesOf(index);
    const loadKey = `${current.url}:${attempt}`;
    const [titleRowRef, titleRowSize] = useElementSize<HTMLDivElement>();
    const header = titleRowSize?.height ?? DEFAULT_HEADER_HEIGHT;
    const chrome = chromeOf(header, editor.active ? ANNOTATION_BAR_SPACE : 0);
    const failed = failedKey === loadKey || bytesFailed(index);
    const [tooLargeKey, setTooLargeKey] = React.useState<string | null>(null);
    const tooLarge = tooLargeKey === loadKey || bytesTooLarge(index) || exceedsPreviewLimits(currentBytes);
    const canAnnotate = natural !== null && !failed && !tooLarge && canExportPicture(current, currentBytes);

    const layoutFor = (area: Size, zoomed: boolean) => getCardLayout(natural, area, chrome, zoomed && natural !== null);

    const onAreaChange = (change: AreaChange) => {
        const live = liveRef.current;
        if (!live.natural || !live.view) return;
        if (change.rotated) {
            setView(null);
            return;
        }
        const from = getCardLayout(live.natural, change.from, live.chrome, true).frame;
        const to = getCardLayout(live.natural, change.to, live.chrome, true).frame;
        const resized = resizeView(live.view, live.natural, from, to, sideInsets(change.to, to, live.arrows));
        setView(isAtFit(resized.scale, fitScale(live.natural, to)) ? null : resized);
    };
    const [areaRef, area] = useMeasuredArea<HTMLDivElement>(onAreaChange);

    const zoomedLayout = view !== null || growing;
    const layout = area ? layoutFor(area, zoomedLayout) : null;
    const frame = layout?.frame ?? null;
    const fit = natural && frame ? fitScale(natural, frame) : 1;
    const range = zoomRange(fit);
    const insets = area && frame ? sideInsets(area, frame, hasMultipleImages) : { top: 0, right: 0, bottom: 0, left: 0 };
    const shown: ImageView = view ?? { scale: fit, x: 0, y: 0 };
    const showsScaleControls = layout ? titleRowFitsScaleControls(layout.columnWidth, (canAnnotate ? 1 : 0) + (download ? 1 : 0) + (share ? 1 : 0)) : true;
    const live = { natural, view, frame, fit, range, insets, area, layout, chrome, index, count: items.length, arrows: hasMultipleImages, growing };
    const liveRef = React.useRef(live);
    liveRef.current = live;

    const frameRect = () => rectOf(frameRef.current);
    const focalOf = (client: Point): Point => {
        const rect = frameRect();
        return rect ? frameCenterPoint(client, rect) : { x: 0, y: 0 };
    };

    const beginZoom = (): boolean => {
        const state = liveRef.current;
        if (!state.natural || !state.frame) return false;
        if (gestureRef.current.active) return true;
        gestureRef.current.active = true;
        stage.sync(state.view ?? { scale: state.fit, x: 0, y: 0 });
        if (state.view === null && !state.growing) {
            const before = frameRect();
            flushSync(() => setGrowing(true));
            const after = frameRect();
            if (before && after) stage.show(reanchorView(stage.view, before, after));
        }
        return true;
    };

    const fitTargetInGrownFrame = (): ImageView | null => {
        const state = liveRef.current;
        const grown = frameRect();
        if (!state.area || !state.natural || !grown) return null;
        const fitted = getCardLayout(state.natural, state.area, state.chrome, false);
        const areaRect = rectOf(frameRef.current?.closest('[data-image-area]') ?? null);
        if (!areaRect) return null;
        const fittedRect = {
            left: areaRect.left + (state.area.width - fitted.frame.width) / 2,
            top: areaRect.top + fitted.top + state.chrome.header,
            width: fitted.frame.width,
            height: fitted.frame.height,
        };
        return reanchorView({ scale: fitScale(state.natural, fitted.frame), x: 0, y: 0 }, fittedRect, grown);
    };

    const settleToFit = (animate: boolean) => {
        gestureRef.current.active = false;
        const generation = ++settleGenerationRef.current;
        const finish = () => {
            if (settlingRef.current === generation) settlingRef.current = null;
            if (generation !== settleGenerationRef.current || gestureRef.current.active) return;
            flushSync(() => {
                setGrowing(false);
                setView(null);
            });
            stage.show({ scale: liveRef.current.fit, x: 0, y: 0 });
        };
        const target = animate ? fitTargetInGrownFrame() : null;
        settlingRef.current = target ? generation : null;
        if (target) void stage.settle(target).then(finish);
        else finish();
    };

    const commit = (next: ImageView) => {
        const state = liveRef.current;
        if (!state.natural || !state.frame) return;
        if (isAtFit(next.scale, state.fit)) {
            settleToFit(false);
            return;
        }
        gestureRef.current.active = false;
        const clamped = clampOffset(next, state.natural, state.frame, state.insets);
        stage.show(clamped);
        setView(clamped);
        setGrowing(false);
    };

    const zoomTo = (scale: number, focal: Point) => {
        if (!beginZoom()) return;
        const state = liveRef.current;
        if (!state.natural || !state.frame) return;
        const target = clampScale(scale, state.range);
        commit(clampOffset(zoomAround(stage.view, target, focal), state.natural, state.frame, state.insets));
    };

    const zoomStep = (step: 1 | -1) => {
        const state = liveRef.current;
        const base = state.view ?? { scale: state.fit, x: 0, y: 0 };
        zoomTo(stepScale(base.scale, step, state.range), { x: 0, y: 0 });
    };

    const showActualSize = () => zoomTo(1, { x: 0, y: 0 });

    const isZoomed = () => liveRef.current.view !== null || gestureRef.current.active;

    const stepTo = (delta: number) => {
        const state = liveRef.current;
        const next = stepIndex(state.index, delta, state.count);
        if (next === null || next === state.index) return;
        editor.guard(() => {
            gestureRef.current = { active: false, pinch: null, drag: { kind: 'idle' } };
            settleGenerationRef.current += 1;
            settlingRef.current = null;
            stage.show({ scale: state.fit, x: 0, y: 0 });
            setGrowing(false);
            select(next);
        });
    };
    const showPrevious = () => stepTo(-1);
    const showNext = () => stepTo(1);

    const close = editor.requestClose;

    const stepBack = (): boolean => {
        if (editor.escape()) return true;
        if (liveRef.current.view === null && !gestureRef.current.active) return false;
        settleToFit(false);
        return true;
    };
    usePreviewDismissLayer(popup.open, close, stepBack, onOpenChange);

    const runZoomCommand = (command: ZoomCommand) => {
        if (!liveRef.current.natural) return;
        if (command === 'zoom-reset') settleToFit(false);
        else zoomStep(command === 'zoom-in' ? 1 : -1);
    };
    useImageViewerZoomCommands(popup.open, runZoomCommand);

    const isBackdrop = (target: EventTarget | null) => target instanceof Element && !target.closest(NOT_BACKDROP_SELECTOR);

    const input: ImageViewerInput = {
        ignores: (target) => shareSheetOpen() || (target instanceof Element && target.closest(CONTROL_SELECTOR) !== null),
        wheelZoom: (factor, at) => {
            if (!beginZoom()) return;
            const state = liveRef.current;
            if (!state.natural || !state.frame) return;
            const scale = clampScale(stage.view.scale * factor, state.range);
            stage.show(clampOffset(zoomAround(stage.view, scale, focalOf(at)), state.natural, state.frame, state.insets));
        },
        wheelPan: (dx, dy) => {
            if (!isZoomed()) return;
            if (!gestureRef.current.active && !beginZoom()) return;
            const state = liveRef.current;
            if (!state.natural || !state.frame) return;
            stage.show(clampOffset({ ...stage.view, x: stage.view.x - dx, y: stage.view.y - dy }, state.natural, state.frame, state.insets));
        },
        wheelEnd: () => {
            if (gestureRef.current.active) commit(stage.view);
        },
        pinchStart: (at) => {
            editor.cancelStroke.current?.();
            if (!beginZoom()) return;
            gestureRef.current.pinch = { base: stage.view, focal: focalOf(at) };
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
            if (isAtFit(stage.view.scale, liveRef.current.fit)) settleToFit(true);
            else commit(stage.view);
        },
        dragStart: (_from, pointer, afterPinch) => {
            if (editor.active && !editor.space.current) return false;
            const state = liveRef.current;
            if (!state.natural || (afterPinch && settlingRef.current !== null)) return false;
            if (isZoomed()) {
                if (!beginZoom()) return false;
                gestureRef.current.drag = { kind: 'pan', base: stage.view };
                return true;
            }
            if (!editor.active && pointer === 'touch' && state.count > 1 && !afterPinch) {
                gestureRef.current.drag = { kind: 'page' };
                stage.sync({ scale: state.fit, x: 0, y: 0 });
                return true;
            }
            return false;
        },
        dragMove: (delta) => {
            const drag = gestureRef.current.drag;
            const state = liveRef.current;
            if (!state.natural || !state.frame) return;
            if (drag.kind === 'pan') {
                stage.show(clampOffset({ ...drag.base, x: drag.base.x + delta.x, y: drag.base.y + delta.y }, state.natural, state.frame, state.insets));
            } else if (drag.kind === 'page' && classifyDrag(delta.x, delta.y, true) !== 'dismiss') {
                stage.show({ scale: state.fit, x: delta.x, y: 0 });
            }
        },
        dragEnd: (delta, velocity, cancelled) => {
            const drag = gestureRef.current.drag;
            gestureRef.current.drag = { kind: 'idle' };
            const state = liveRef.current;
            if (drag.kind === 'pan') {
                commit(stage.view);
                return;
            }
            if (drag.kind !== 'page' || !state.frame) return;
            if (cancelled) {
                void stage.settle({ scale: state.fit, x: 0, y: 0 });
                return;
            }
            const rtl = direction === 'rtl';
            const can = { previous: state.index > 0, next: state.index < state.count - 1 };
            const outcome = releaseDrag('page', delta, velocity, state.frame, rtl ? { previous: can.next, next: can.previous } : can);
            if (outcome === 'next' || outcome === 'previous') {
                if (editor.dirty) stage.show({ scale: state.fit, x: 0, y: 0 });
                stepTo((outcome === 'next') !== rtl ? 1 : -1);
                return;
            }
            void stage.settle({ scale: state.fit, x: 0, y: 0 });
        },
        tap: (_at, target) => {
            if (isBackdrop(target)) close();
        },
        doubleTap: (at, target) => {
            if (editor.active) return;
            if (!(target instanceof Element) || target.closest(CONTROL_SELECTOR)) return;
            const state = liveRef.current;
            if (!state.natural) return;
            if (isZoomed()) {
                settleToFit(false);
                return;
            }
            if (!beginZoom()) return;
            const grown = liveRef.current;
            if (!grown.frame || !grown.natural) return;
            commit(doubleTapView(stage.view, grown.natural, grown.frame, focalOf(at), grown.insets));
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

    const shortcut = (id: 'zoom_in' | 'zoom_out' | 'zoom_reset') => getEffectiveShortcutCombo(id, shortcutOverrides);
    const shortcutLabel = (id: 'zoom_in' | 'zoom_out' | 'zoom_reset') => formatShortcutForDisplay(shortcut(id), '');

    const handleKeyDown = (event: React.KeyboardEvent) => {
        if (event.defaultPrevented || isEditableEventTarget(event.target) || editor.keyDown(event)) return;
        if (!isDesktopShell()) {
            const command: ZoomCommand | null = eventMatchesShortcut(event, shortcut('zoom_in')) ? 'zoom-in'
                : eventMatchesShortcut(event, shortcut('zoom_out')) ? 'zoom-out'
                    : eventMatchesShortcut(event, shortcut('zoom_reset')) ? 'zoom-reset' : null;
            if (command) {
                event.preventDefault();
                event.stopPropagation();
                runZoomCommand(command);
                return;
            }
        }
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const pan = PAN_KEYS.get(event.key);
        if (!pan) return;
        const state = liveRef.current;
        if (state.view && state.natural && state.frame) {
            event.preventDefault();
            stage.sync(state.view);
            const next = { ...state.view, x: state.view.x + pan.x * state.frame.width * KEY_PAN_SHARE, y: state.view.y + pan.y * state.frame.height * KEY_PAN_SHARE };
            commit(clampOffset(next, state.natural, state.frame, state.insets));
            return;
        }
        if (pan.x === 0) return;
        event.preventDefault();
        const forward = (event.key === 'ArrowRight') !== (direction === 'rtl');
        stepTo(forward ? 1 : -1);
    };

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

    const textBox = editor.editing && bounds(editor.editing.points);
    const textAnchor = textBox && area && natural && layout ? {
        left: area.width / 2 + shown.x + (textBox.x - natural.width / 2) * shown.scale,
        top: layout.top + header + layout.frame.height / 2 + shown.y + (textBox.y - natural.height / 2) * shown.scale,
        width: textBox.width * shown.scale,
        height: textBox.height * shown.scale,
    } : null;
    const columnLeft = area && layout ? Math.round((area.width - layout.columnWidth) / 2) : 0;

    const announcement = failed ? t('common.image.loadFailed')
        : tooLarge ? t('chat.imageViewer.tooLarge')
            : view !== null ? t('chat.imageViewer.zoomLevel', { percent: percentLabel(view.scale) })
                : t('chat.imageViewer.position', { name: imageTitle, position: index + 1, count: items.length });

    return (
        <Dialog open={popup.open} onOpenChange={(next) => { if (!next) close(); }} onOpenChangeComplete={onOpenChangeComplete}>
            <DialogContent
                aria-label={imageTitle}
                showCloseButton={false}
                onKeyUp={event => { if (event.key === ' ') editor.space.current = false; }}
                fullWindow
                layerClassName="items-start p-0 z-[70]"
                backdropProps={{ className: 'z-[70]' }}
                finalFocus={() => editor.finalFocus(returnFocus)}
                onKeyDown={handleKeyDown}
                className="h-full w-full max-h-none max-w-none gap-0 overflow-clip rounded-none bg-transparent p-0 shadow-none data-[starting-style]:scale-100 data-[ending-style]:scale-100"
            >
                <div ref={rootRef} className="relative h-full w-full touch-none select-none overscroll-contain" data-image-viewer="card">
                    <div
                        ref={areaRef}
                        data-image-area=""
                        className="absolute inset-x-0 top-[var(--oc-safe-area-top)]"
                        style={{ bottom: `calc(var(--oc-safe-area-bottom) + ${hasMultipleImages ? STRIP_SPACE : 0}px)` }}
                    >
                        {hasMultipleImages ? (
                            <>
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <button
                                            type="button"
                                            disabled={index === 0}
                                            onClick={showPrevious}
                                            className={cn(ARROW_CLASS, 'inset-s-3')}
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
                                            disabled={index === items.length - 1}
                                            onClick={showNext}
                                            className={cn(ARROW_CLASS, 'inset-e-3')}
                                            aria-label={t('chat.toolOutputDialog.image.nextAria')}
                                        >
                                            <Icon name="arrow-right-s" className="h-6 w-6" />
                                        </button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" sideOffset={6}>{t('chat.toolOutputDialog.image.nextAria')}</TooltipContent>
                                </Tooltip>
                            </>
                        ) : null}

                        {canAnnotate && editor.active ? <AnnotationBar editor={editor} fit={fit} /> : null}
                        {area && textAnchor ? <AnnotationTextField editor={editor} anchor={textAnchor} area={area} /> : null}
                        {layout ? (
                            <div
                                className="absolute flex flex-col"
                                style={{ left: columnLeft, top: layout.top, width: layout.columnWidth }}
                            >
                                <div ref={titleRowRef} data-image-title-row="" className="flex items-center justify-between gap-2 pb-2">
                                    <div dir="auto" className="min-w-0 flex-1 text-foreground typography-ui-header font-semibold truncate" title={imageTitle}>
                                        {imageTitle}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-0.5">
                                        <ToolbarTooltipButton label={t('filesView.artifact.image.zoomOut')} shortcut={shortcutLabel('zoom_out') || undefined} icon="subtract" disabled={!natural || isAtFit(shown.scale, fit)} onClick={() => zoomStep(-1)} />
                                        {showsScaleControls ? (
                                            <ButtonTooltip side="bottom" label={t('filesView.artifact.image.actualTitle')}>
                                                <Button variant="ghost" size="xs" className="min-w-11 tabular-nums" aria-label={t('filesView.artifact.image.actualTitle')} disabled={!natural} onClick={showActualSize}>
                                                    <span ref={stage.attachPercent}>{percentLabel(shown.scale)}</span>
                                                </Button>
                                            </ButtonTooltip>
                                        ) : null}
                                        <ToolbarTooltipButton label={t('filesView.artifact.image.zoomIn')} shortcut={shortcutLabel('zoom_in') || undefined} icon="add" disabled={!natural || shown.scale >= range.max} onClick={() => zoomStep(1)} />
                                        {showsScaleControls ? (
                                            <ButtonTooltip side="bottom" label={<TooltipLabelWithShortcut label={t('filesView.artifact.image.fitTitle')} shortcut={shortcutLabel('zoom_reset') || undefined} />}>
                                                <Button variant="chip" size="xs" aria-pressed={view === null} aria-label={t('filesView.artifact.image.fitTitle')} disabled={!natural} onClick={() => settleToFit(false)}>
                                                    {t('filesView.artifact.image.fit')}
                                                </Button>
                                            </ButtonTooltip>
                                        ) : null}
                                        {canAnnotate ? <AnnotationToggle editor={editor} /> : null}
                                        {download ? (
                                            <ToolbarTooltipButton label={t('chat.image.download')} icon="download" onClick={download} />
                                        ) : null}
                                        {share ? (
                                            <ToolbarTooltipButton label={t('chat.imageViewer.share')} icon="share" onClick={share} />
                                        ) : null}
                                        <ToolbarTooltipButton label={t('chat.toolOutputDialog.image.closeAria')} icon="close" onClick={close} />
                                    </div>
                                </div>

                                <div
                                    ref={frameRef}
                                    data-image-frame=""
                                    className={cn('relative self-center overflow-clip', view !== null && 'cursor-grab active:cursor-grabbing')}
                                    style={{ width: layout.frame.width, height: layout.frame.height }}
                                >
                                    {failed || tooLarge ? null : (
                                        <div
                                            ref={stage.attachPicture}
                                            className={cn('absolute left-1/2 top-1/2 origin-center', natural && 'oc-checkerboard')}
                                            style={natural
                                                ? { width: natural.width, height: natural.height, transform: viewTransform(shown), backgroundSize: `${CHECKER_SQUARE / fit}px ${CHECKER_SQUARE / fit}px` }
                                                : { width: layout.frame.width, height: layout.frame.height, transform: 'translate(-50%, -50%)' }}
                                        >
                                            <ViewerImage
                                                item={current}
                                                bytes={currentBytes}
                                                alt={imageTitle}
                                                attempt={attempt}
                                                className={natural ? undefined : 'invisible object-contain'}
                                                onLoad={onLoad}
                                                onError={() => setFailedKey(loadKey)}
                                            />
                                            {natural && (editor.active || editor.dirty) && <ImageAnnotationCanvas editor={editor} size={natural} fit={fit} scale={shown.scale} />}
                                        </div>
                                    )}
                                    {!natural && !failed && !tooLarge ? (
                                        <ContentLoadingState label={t('common.image.loading')} className="pointer-events-none absolute inset-0" />
                                    ) : null}
                                    {tooLarge && !failed ? (
                                        <ContentState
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
                            </div>
                        ) : null}
                    </div>
                    {stripShown ? (
                        <div className="absolute inset-x-0 bottom-[var(--oc-safe-area-bottom)] flex justify-center px-3 pb-2">
                            <ImagePreviewStrip
                                items={items}
                                index={index}
                                bytesOf={bytesOf}
                                bytesUnavailable={(itemIndex) => bytesFailed(itemIndex) || bytesTooLarge(itemIndex)}
                                requestBytes={requestBytes}
                                labelOf={labelOf}
                                onSelect={(next) => stepTo(next - index)}
                                variant="card"
                                className="oc-surface-floating oc-glass-floating rounded-xl"
                            />
                        </div>
                    ) : null}
                    <div aria-live="polite" className="sr-only">{announcement}</div>
                </div>
                <AnnotationConfirmation editor={editor} />
            </DialogContent>
        </Dialog>
    );
};
