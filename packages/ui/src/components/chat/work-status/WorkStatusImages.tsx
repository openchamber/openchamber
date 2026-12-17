import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { useMarkdownRendererToolPopup } from '@/hooks/useMarkdownRendererToolPopup';
import { useOnDemandComponent } from '@/hooks/useOnDemandComponent';
import { stripKeyProps, useStripVisibility } from '@/hooks/useStripVisibility';
import { useThumbnailBitmap } from '@/hooks/useThumbnailBitmap';
import { useSessionImagePreview, type useSessionImages } from '@/hooks/useSessionImages';
import { useI18n } from '@/lib/i18n';
import { directoryKeyOn, locationOf, routesToUpstream, upstreamKeyOf } from '@/lib/locations/location';
import type { SessionImage } from '@/lib/opencode/session-images';
import { isFilePathWithinDirectory } from '@/lib/path-utils';
import { requestMessageFocus } from '@/lib/router/messageFocus';
import { readAssetBlob } from '@/lib/runtime-asset';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { loadMessageImageBlob } from '../markdown/markdownImageAssets';
import type { PopupImageSource } from '../message/types';
import { useLeaveWorkStatus } from './leaveWorkStatus';
import { WorkStatusTouchContext } from './touchContext';
import { WorkStatusRow } from './WorkStatusPrimitives';

const loadViewer = () => import('../message/ToolOutputDialog').then((module) => module.default);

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
  const items = React.useMemo(() => images.map((image) => picture(image, directory, sessionId)), [images, directory, sessionId]);
  return (
    <>
      <WorkStatusRow icon={expanded ? 'arrow-down-s' : 'arrow-right-s'} expanded={expanded} onClick={gallery.toggle}
        label={`${t('settings.layout.chat.section.images')} · ${gallery.count}`} />
      {expanded && gallery.failed && <WorkStatusRow label={t('common.image.retry')} onClick={gallery.refresh} />}
      {expanded && !gallery.failed && !items.length && <WorkStatusRow muted label={t('common.loading')} />}
      {expanded && items.length > 0 && (
        <div className="@container mx-2 my-1">
          <div ref={rootRef} className="grid max-h-[100cqi] grid-cols-3 gap-1 overflow-y-auto overscroll-contain @[17rem]:max-h-[calc(75cqi-1px)] @[17rem]:grid-cols-4">
            {items.map((item, index) => {
              const image = images[index];
              const label = item.filename || t('chat.imageViewer.untitled', { number: index + 1 });
              return (
                <ContextMenu key={item.url}>
                  <ContextMenuTrigger render={<button type="button" />} ref={watch} {...stripKeyProps(item.url)}
                    aria-label={label} title={label} className="oc-tile flex aspect-square min-w-0 items-center justify-center overflow-clip rounded-md hover:opacity-80 focus-visible:opacity-80"
                    onClick={() => popup.onShowPopup?.({ open: true, title: label, content: '', image: { ...item, gallery: items, index } })}>
                    {visible.has(item.url) && <Preview item={item} />}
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
    </>
  );
}
