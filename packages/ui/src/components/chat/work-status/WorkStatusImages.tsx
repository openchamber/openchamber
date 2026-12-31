import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useMarkdownRendererToolPopup } from '@/hooks/useMarkdownRendererToolPopup';
import { useOnDemandComponent } from '@/hooks/useOnDemandComponent';
import { stripKeyProps, useStripVisibility } from '@/hooks/useStripVisibility';
import { useThumbnailBitmap } from '@/hooks/useThumbnailBitmap';
import { useSessionImagePreview, type useSessionImages } from '@/hooks/useSessionImages';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { directoryKeyOn, locationOf, routesToUpstream, upstreamKeyOf } from '@/lib/locations/location';
import type { SessionImage } from '@/lib/opencode/session-images';
import { isFilePathWithinDirectory } from '@/lib/path-utils';
import { requestMessageFocus } from '@/lib/router/messageFocus';
import { readAssetBlob } from '@/lib/runtime-asset';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { loadMessageImageBlob } from '../markdown/markdownImageAssets';
import type { PopupImageSource } from '../message/types';
import { SessionVideo } from '../message/SessionVideo';
import { useLeaveWorkStatus } from './leaveWorkStatus';
import { WorkStatusTouchContext } from './touchContext';
import { WorkStatusRow } from './WorkStatusPrimitives';

const loadViewer = () => import('../message/ToolOutputDialog').then((module) => module.default);

function VideoBadge({ durationMs }: { durationMs?: number }) {
  const seconds = durationMs === undefined ? undefined : Math.round(durationMs / 1000);
  return <>
    <Icon name="play" className="size-5 text-foreground" aria-hidden />
    {seconds !== undefined && (
      <span className="absolute end-1 bottom-1 rounded-full bg-background px-1 typography-meta tabular-nums">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </span>
    )}
  </>;
}

function picture(image: SessionImage, directory: string, sessionId: string) {
  const current = captureRuntimeInstance();
  const { source } = image;
  return {
    url: `session-image:${image.id}:${image.updated}`, filename: image.name, mimeType: image.mime, size: image.bytes,
    protected: true,
    load: async (signal: AbortSignal = new AbortController().signal) => {
      signal.throwIfAborted();
      if (!current()) throw new DOMException('Runtime changed', 'AbortError');
      if (source.kind === 'bytes') return source.load(signal);
      const path = directoryKeyOn(locationOf(directory), source.path);
      if (!routesToUpstream(path, upstreamKeyOf(directory))) throw new Error('Wrong image location');
      if (!isFilePathWithinDirectory(path, directory)) {
        return loadMessageImageBlob({ source: source.reference ?? source.path, sessionId, directory, messageId: image.messageId, signal });
      }
      const response = await runtimeFetch('/api/fs/raw', { directory, query: { directory, path }, signal });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('Image unavailable');
      return readAssetBlob(response, 50 * 1024 * 1024, signal);
    },
  } satisfies PopupImageSource;
}

function Preview({ item }: { item: ReturnType<typeof picture> }) {
  const bytes = useSessionImagePreview(item.load);
  const source = React.useMemo(() => ({ url: item.url, blob: bytes ?? undefined, waitsForBytes: true, unavailable: bytes === null }), [bytes, item.url]);
  const { canvasRef, status } = useThumbnailBitmap(source, true, 128);
  return status === 'failed' ? <Icon name="image" className="size-5 text-muted-foreground" /> : (
    <canvas ref={canvasRef} width={0} height={0} aria-hidden className="block size-full! object-cover" />
  );
}

export function WorkStatusImages({ gallery, sessionId, directory }: {
  gallery: ReturnType<typeof useSessionImages>; sessionId: string; directory: string;
}) {
  const { t } = useI18n();
  const touch = React.useContext(WorkStatusTouchContext);
  const leave = useLeaveWorkStatus();
  const { rootRef, watch, visible } = useStripVisibility('0px');
  const popup = useMarkdownRendererToolPopup(true);
  const Viewer = useOnDemandComponent(Boolean(popup.popup), loadViewer, popup.discardPopup);
  const { images, expanded } = gallery;
  const [clip, setClip] = React.useState<SessionImage>();
  const { items, pictures } = React.useMemo(() => {
    const pictures: ReturnType<typeof picture>[] = [];
    const items = images.map(image => {
      if (image.type === 'video') return { image, url: `session-video:${image.id}:${image.updated}` };
      const item = picture(image, directory, sessionId);
      const index = pictures.push(item) - 1;
      return { image, url: item.url, item, index };
    });
    return { items, pictures };
  }, [images, directory, sessionId]);
  return (
    <>
      <WorkStatusRow
        leading={<Icon name="arrow-right-s" className={cn('size-[0.8125rem] shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none', expanded && 'rotate-90 rtl:-rotate-90')} />}
        expanded={expanded} onClick={gallery.toggle}
        label={`${t('chat.video.media')} · ${gallery.count}`} />
      {expanded && gallery.failed && <WorkStatusRow label={t('common.image.retry')} onClick={gallery.refresh} />}
      {expanded && !gallery.failed && !items.length && <WorkStatusRow muted label={t('common.loading')} />}
      {expanded && items.length > 0 && (
        <div className="@container mx-2 my-1">
          <div ref={rootRef} className="grid max-h-[100cqi] grid-cols-3 gap-1 overflow-y-auto overscroll-contain @[17rem]:max-h-[calc(75cqi-1px)] @[17rem]:grid-cols-4">
            {items.map(({ image, url, item, index }) => {
              const label = image.name || (item ? t('chat.imageViewer.untitled', { number: index + 1 }) : t('chat.modelControls.modality.video'));
              return (
                <ContextMenu key={url}>
                  <ContextMenuTrigger render={<button type="button" />} ref={watch} {...stripKeyProps(url)}
                    aria-label={label} title={label} className="oc-tile relative flex aspect-square min-w-0 items-center justify-center overflow-clip rounded-md transition-[filter] hover:brightness-110"
                    onClick={() => {
                      if (!item) setClip(image);
                      else popup.onShowPopup?.({ open: true, title: label, content: '', image: { ...item, gallery: pictures, index } });
                    }}>
                    {item ? visible.has(url) && <Preview item={item} /> : <VideoBadge durationMs={image.durationMs} />}
                  </ContextMenuTrigger>
                  <ContextMenuContent data-work-status-popup>
                    <ContextMenuItem onClick={() => { requestMessageFocus(sessionId, image.messageId); leave?.(); }}>
                      {t('chat.workStatus.pinned.reveal')}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              );
            })}
          </div>
        </div>
      )}
      {Viewer && popup.popup && <Viewer popup={popup.popup} isMobile={touch} onOpenChange={popup.onPopupOpenChange}
        onOpenChangeComplete={(open) => { if (!open) popup.discardPopup(); }} />}
      {clip && (
        <Dialog open onOpenChange={(open) => { if (!open) setClip(undefined); }}>
          <DialogContent data-work-status-popup>
            <DialogTitle className="truncate pe-6">{clip.name || t('chat.modelControls.modality.video')}</DialogTitle>
            <SessionVideo source={clip.source} directory={directory} path={clip.path}
              name={clip.name || t('chat.modelControls.modality.video')} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
