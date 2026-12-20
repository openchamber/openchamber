import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { stripKeyProps, useStripVisibility } from '@/hooks/useStripVisibility';
import { useThumbnailBitmap } from '@/hooks/useThumbnailBitmap';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { STRIP_PADDING, thumbnailSide } from './imagePreviewLayout';
import type { GalleryItem } from './imagePreviewSource';

const THUMBNAIL_GAP = 6;
const LOAD_MARGIN = '0px 160px';

const prefersReducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const scrollCurrentIntoView = (node: HTMLElement | null) => {
    node?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
};

const Thumbnail: React.FC<{
    item: GalleryItem;
    bytes: Blob | undefined;
    bytesUnavailable: boolean;
    requestBytes: () => void;
    label: string;
    current: boolean;
    focusable: boolean;
    active: boolean;
    side: number;
    stripKey: string;
    watch: (node: HTMLElement | null) => (() => void) | undefined;
    onPress: () => void;
    onFocus: () => void;
}> = ({ item, bytes, bytesUnavailable, requestBytes, label, current, focusable, active, side, stripKey, watch, onPress, onFocus }) => {
    const source = React.useMemo(
        () => ({ url: item.url, blob: bytes, waitsForBytes: item.protected === true, unavailable: !bytes && bytesUnavailable }),
        [bytes, bytesUnavailable, item.protected, item.url],
    );
    const { canvasRef, status } = useThumbnailBitmap(source, active, side, requestBytes);
    const ref = React.useCallback((node: HTMLButtonElement | null) => {
        const unwatch = watch(node);
        if (current) scrollCurrentIntoView(node);
        return unwatch;
    }, [current, watch]);
    return (
        <button
            ref={ref}
            type="button"
            {...stripKeyProps(stripKey)}
            data-focus-ring="accent"
            tabIndex={focusable ? 0 : -1}
            aria-label={label}
            aria-current={current ? 'true' : undefined}
            title={label}
            onClick={onPress}
            onFocus={onFocus}
            className="relative flex shrink-0 items-center justify-center overflow-clip rounded-md bg-[var(--surface-muted)]"
            style={{ width: side, height: side }}
        >
            <canvas ref={canvasRef} width={0} height={0} aria-hidden="true" className={cn('oc-checkerboard block max-h-full max-w-full', status !== 'ready' && 'invisible')} style={{ backgroundSize: '8px 8px' }} />
            {status === 'failed' ? (
                <Icon name="image" className="absolute size-5 text-muted-foreground" />
            ) : null}
            {current ? (
                <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_2px_var(--primary)]" />
            ) : null}
        </button>
    );
};

export const ImagePreviewStrip: React.FC<{
    items: readonly GalleryItem[];
    index: number;
    bytesOf: (index: number) => Blob | undefined;
    bytesUnavailable: (index: number) => boolean;
    requestBytes: (index: number) => void;
    labelOf: (index: number) => string;
    onSelect: (index: number) => void;
    variant: 'card' | 'phone';
    className?: string;
}> = ({ items, index, bytesOf, bytesUnavailable, requestBytes, labelOf, onSelect, variant, className }) => {
    const { t, direction } = useI18n();
    const side = thumbnailSide(variant);
    const { rootRef, watch, visible } = useStripVisibility(LOAD_MARGIN);
    const [focused, setFocused] = React.useState({ index, followed: index });
    const focusIndex = focused.followed === index ? focused.index : index;
    if (focused.followed !== index) setFocused({ index, followed: index });
    const buttonsRef = React.useRef<HTMLDivElement | null>(null);
    const scrollerRef = React.useCallback((node: HTMLDivElement | null) => {
        buttonsRef.current = node;
        return rootRef(node);
    }, [rootRef]);

    const moveFocus = (next: number) => {
        const target = Math.max(0, Math.min(items.length - 1, next));
        setFocused({ index: target, followed: index });
        buttonsRef.current?.querySelectorAll<HTMLButtonElement>('button')[target]?.focus();
    };

    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const forward = direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
        const backward = direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
        const handled = event.key === forward ? (moveFocus(focusIndex + 1), true)
            : event.key === backward ? (moveFocus(focusIndex - 1), true)
                : event.key === 'Home' ? (moveFocus(0), true)
                    : event.key === 'End' ? (moveFocus(items.length - 1), true)
                        : false;
        if (!handled) return;
        event.preventDefault();
        event.stopPropagation();
    };

    return (
        <div
            data-image-strip=""
            role="toolbar"
            aria-orientation="horizontal"
            aria-label={t('chat.imageViewer.strip.label')}
            onKeyDown={onKeyDown}
            className={cn('max-w-full', className)}
        >
            <div
                ref={scrollerRef}
                className="scrollbar-hidden flex touch-pan-x items-center overflow-x-auto overscroll-x-contain"
                style={{ gap: THUMBNAIL_GAP, padding: STRIP_PADDING }}
            >
                {items.map((item, itemIndex) => {
                    const stripKey = String(itemIndex);
                    return (
                        <Thumbnail
                            key={stripKey}
                            item={item}
                            bytes={bytesOf(itemIndex)}
                            bytesUnavailable={bytesUnavailable(itemIndex)}
                            requestBytes={() => requestBytes(itemIndex)}
                            label={labelOf(itemIndex)}
                            current={itemIndex === index}
                            focusable={itemIndex === focusIndex}
                            active={visible.has(stripKey)}
                            side={side}
                            stripKey={stripKey}
                            watch={watch}
                            onPress={() => onSelect(itemIndex)}
                            onFocus={() => setFocused({ index: itemIndex, followed: index })}
                        />
                    );
                })}
            </div>
        </div>
    );
};
