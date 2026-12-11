import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ContentLoadingState, ContentState } from '@/components/ui/content-state';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { isEditableEventTarget } from '@/hooks/keyboard-shortcut-dom';
import { useImageZoom } from '@/hooks/useImageZoom';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { ArtifactMetaBar } from './ArtifactMetaBar';
import { formatArtifactDimensions, formatArtifactSize } from './artifactMeta';
import {
  IMAGE_VIEWPORT_PADDING,
  stepImageScale,
} from './imageZoom';

type Size = { width: number; height: number };

export type ImageNeighbor = { name: string; open: () => void };

let lastPointerRegion: Element | null = null;

const ARROW_KEY_OWNERS = '[role="tablist"], [role="menu"], [role="menubar"], [role="listbox"], [role="radiogroup"], [role="slider"], [role="combobox"], [role="tree"], [role="grid"], [role="toolbar"]';

const FULLSCREEN_SCOPE = '[data-image-fullscreen]';

const ARROW_KEY_SCOPE = `[data-context-panel], ${FULLSCREEN_SCOPE}`;

const NEIGHBOR_BUTTON_CLASS = 'absolute top-1/2 -translate-y-1/2 z-10 h-10 w-10 flex items-center justify-center rounded-full bg-surface-elevated/90 text-surface-elevated-foreground hover:bg-surface-elevated focus:outline-none focus:ring-2 focus:ring-ring';

export type ImageFullscreenToggle = { active: boolean; toggle: () => void };

export const ImageFullscreenButton: React.FC<ImageFullscreenToggle> = ({ active, toggle }) => {
  const { t } = useI18n();
  const label = active ? t('filesView.editor.exitFullscreen') : t('filesView.editor.fullscreen');
  return (
    <ButtonTooltip side="bottom" label={label}>
      <Button variant="ghost" size="xs" aria-label={label} data-image-fullscreen-toggle={active ? 'exit' : 'enter'} onClick={toggle}>
        <Icon name={active ? 'fullscreen-exit' : 'fullscreen'} className="size-3.5" />
      </Button>
    </ButtonTooltip>
  );
};

export type ImageArtifactProps = {
  src: string;
  name: string;
  sizeBytes: number | null;
  neighbors?: { previous: ImageNeighbor; next: ImageNeighbor } | null;
  onRetry?: () => void;
  download?: React.ReactNode;
  fullscreen?: ImageFullscreenToggle;
  lead?: string;
  barClassName?: string;
};

const ImageArtifactView: React.FC<ImageArtifactProps> = ({ src, name, sizeBytes, neighbors, onRetry, download, fullscreen, lead, barClassName }) => {
  const { t, direction } = useI18n();
  const [natural, setNatural] = React.useState<Size | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [viewport, setViewport] = React.useState<Size | null>(null);
  const [viewportElement, setViewportElement] = React.useState<HTMLElement | null>(null);
  const viewerRef = React.useRef<HTMLDivElement | null>(null);
  const imageRef = React.useRef<HTMLImageElement | null>(null);

  const retry = () => {
    setFailed(false);
    setAttempt((value) => value + 1);
    onRetry?.();
  };

  React.useEffect(() => {
    if (!viewportElement) return;
    const observer = new ResizeObserver(() => {
      setViewport({ width: viewportElement.clientWidth, height: viewportElement.clientHeight });
    });
    observer.observe(viewportElement);
    return () => observer.disconnect();
  }, [viewportElement]);

  const { scale, setScale, shownScale, canPan, dragging, zoomAtCenter, handlers } = useImageZoom({
    natural,
    viewport,
    viewportElement,
    imageRef,
    padding: IMAGE_VIEWPORT_PADDING,
    minScaleMode: 'absolute',
  });

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!neighbors || scale !== null || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const previousKey = direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    const nextKey = direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    if (event.key !== previousKey && event.key !== nextKey) return;
    const viewer = viewerRef.current;
    if (!viewer || viewer.getClientRects().length === 0) return;
    const scope = viewer.closest(ARROW_KEY_SCOPE) ?? viewer;
    const target = event.target;
    if (target === document.body) {
      if (!lastPointerRegion || !scope.contains(lastPointerRegion)) return;
    } else {
      if (!(target instanceof Element) || isEditableEventTarget(target) || target.closest(ARROW_KEY_OWNERS)) return;
      if (!scope.contains(target)) return;
    }
    event.preventDefault();
    (event.key === previousKey ? neighbors.previous : neighbors.next).open();
  };
  const keyDownRef = React.useRef(handleKeyDown);
  keyDownRef.current = handleKeyDown;
  React.useEffect(() => {
    const keyRoot: EventTarget = viewerRef.current?.closest(FULLSCREEN_SCOPE) ?? document;
    const onKeyDown = (event: Event) => {
      if (event instanceof KeyboardEvent) keyDownRef.current(event);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      lastPointerRegion = target?.closest(ARROW_KEY_SCOPE) ?? target;
    };
    keyRoot.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      keyRoot.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ArtifactMetaBar
        lead={lead}
        className={barClassName}
        items={[formatArtifactDimensions(natural), formatArtifactSize(sizeBytes)]}
        actions={(
          <>
            <ButtonTooltip side="bottom" label={t('filesView.artifact.image.zoomOut')}>
              <Button
                variant="ghost"
                size="xs"
                aria-label={t('filesView.artifact.image.zoomOut')}
                disabled={!natural}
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
                disabled={!natural}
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
                disabled={!natural}
                onClick={() => zoomAtCenter(stepImageScale(shownScale, 1))}
              >
                <Icon name="add" className="size-3.5" />
              </Button>
            </ButtonTooltip>
            <ButtonTooltip side="bottom" label={t('filesView.artifact.image.fitTitle')}>
              <Button
                variant="chip"
                size="xs"
                aria-pressed={scale === null}
                aria-label={t('filesView.artifact.image.fitTitle')}
                onClick={() => setScale(null)}
              >
                {t('filesView.artifact.image.fit')}
              </Button>
            </ButtonTooltip>
            {fullscreen ? <ImageFullscreenButton {...fullscreen} /> : null}
          </>
        )}
      />
      <div ref={viewerRef} className="relative flex min-h-0 flex-1 flex-col">
        {failed ? (
          <ContentState
            className={neighbors ? 'px-16' : undefined}
            icon={<Icon name="image" className="size-10 text-muted-foreground" />}
            title={t('filesView.artifact.image.loadFailed')}
            description={t('filesView.artifact.image.loadFailedDescription')}
            actions={(
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button type="button" variant="outline" size="sm" onClick={retry}>
                      <Icon name="refresh" className="me-2 size-4" />
                      {t('filesView.artifact.state.retry')}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent sideOffset={6}>{t('contextTooltips.files.retryImage')}</TooltipContent>
                </Tooltip>
                {download}
              </>
            )}
          />
        ) : null}
        {!failed && !natural ? (
          <ContentLoadingState label={t('filesView.artifact.state.loading')} className="pointer-events-none absolute inset-0" />
        ) : null}
        <ScrollableOverlay
          ref={setViewportElement}
          dir="ltr"
          tabIndex={neighbors ? 0 : undefined}
          outerClassName={cn('min-h-0 flex-1', failed && 'hidden')}
          className={cn(
            'outline-none',
            canPan && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
          )}
          style={{ touchAction: 'none' }}
          onPointerDown={handlers.onPointerDown}
          onPointerMove={handlers.onPointerMove}
          onPointerUp={handlers.onPointerUp}
          onPointerCancel={handlers.onPointerCancel}
          onDoubleClick={handlers.onDoubleClick}
        >
          <div
            className={cn(
              'flex items-center justify-center p-3',
              scale === null ? 'h-full w-full' : 'min-h-full min-w-full w-max',
            )}
          >
            {src ? (
              <img
                ref={imageRef}
                key={`${src}:${attempt}`}
                src={src}
                alt={name}
                draggable={false}
                onLoad={(event) => {
                  const image = event.currentTarget;
                  setNatural({ width: image.naturalWidth, height: image.naturalHeight });
                }}
                onError={() => setFailed(true)}
                style={scale !== null && natural
                  ? { width: natural.width * scale, height: natural.height * scale }
                  : undefined}
                className={cn(
                  'select-none rounded-md border border-edge-muted bg-primary/10',
                  scale === null ? 'max-h-full max-w-full object-contain' : 'max-w-none shrink-0',
                  !natural && 'invisible',
                )}
              />
            ) : null}
          </div>
        </ScrollableOverlay>
        {neighbors ? (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className={cn(NEIGHBOR_BUTTON_CLASS, 'inset-s-3')}
                  aria-label={t('filesView.artifact.image.previous', { name: neighbors.previous.name })}
                  onClick={() => neighbors.previous.open()}
                >
                  <Icon name="arrow-left-s" className="h-6 w-6" />
                </button>
              </TooltipTrigger>
              <TooltipContent sideOffset={6}>{t('filesView.artifact.image.previous', { name: neighbors.previous.name })}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className={cn(NEIGHBOR_BUTTON_CLASS, 'inset-e-3')}
                  aria-label={t('filesView.artifact.image.next', { name: neighbors.next.name })}
                  onClick={() => neighbors.next.open()}
                >
                  <Icon name="arrow-right-s" className="h-6 w-6" />
                </button>
              </TooltipTrigger>
              <TooltipContent sideOffset={6}>{t('filesView.artifact.image.next', { name: neighbors.next.name })}</TooltipContent>
            </Tooltip>
          </>
        ) : null}
      </div>
    </div>
  );
};

export const ImageArtifact: React.FC<ImageArtifactProps> = (props) => (
  <ImageArtifactView {...props} key={props.src} />
);
