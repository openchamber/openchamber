import type { SessionAssetInfo } from '@opencode/client';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { AssetTooLargeError } from '@/lib/runtime-asset';
import { opencodeClient } from './client';
import { decodeHistoryImage, RASTER_IMAGE } from './history-image';
import { readSessionNotice, savedVideoPaths, type VideoNotice } from './session-notices';

export type SessionImage = {
  id: string;
  messageId: string;
  name?: string;
  mime: string;
  bytes?: number;
  updated: number;
  type?: 'image' | 'video';
  durationMs?: number;
  path?: string;
  source: { load: (signal: AbortSignal) => Promise<Blob> } & (
    | { kind: 'path'; path: string; reference?: string; sessionId: string; messageId: string }
    | { kind: 'bytes' }
  );
};

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
export const VIDEO_MIME = /^video\/[\w.+-]+$/i;

export async function readGeneratedVideo(directory: string, notice: VideoNotice, signal: AbortSignal, path = notice.path) {
  const current = captureRuntimeInstance();
  const client = opencodeClient.getScopedSdkClient(directory);
  const job = await client.experimental.generate.video.get({ id: notice.jobID }, { signal });
  if (!current() || job.id !== notice.jobID || job.status !== 'completed') throw new Error('Missing video job');
  const paths = savedVideoPaths(notice);
  const blob = job.blobs.length === paths.length ? job.blobs[paths.findIndex((saved) => saved === path)] : undefined;
  if (!blob || blob.type !== 'video' || (blob.sessionID && blob.sessionID !== notice.sessionID)) throw new Error('Missing video');
  if (!VIDEO_MIME.test(blob.mime)) throw new Error('Invalid media type');
  if (blob.bytes > MAX_MEDIA_BYTES) throw new AssetTooLargeError();
  const bytes = await client.experimental.blob.content({ blobID: blob.id }, { signal });
  if (bytes.byteLength > MAX_MEDIA_BYTES) throw new AssetTooLargeError();
  return new Blob([new Uint8Array(bytes)], { type: blob.mime });
}

async function readBytes(directory: string, asset: SessionAssetInfo, signal: AbortSignal): Promise<Blob> {
  if ((asset.bytes ?? 0) > MAX_MEDIA_BYTES) throw new AssetTooLargeError();
  const client = opencodeClient.getScopedSdkClient(directory);
  if (asset.blobID) {
    const allowed = asset.type === 'video' ? VIDEO_MIME : RASTER_IMAGE;
    if (!allowed.test(asset.mime)) throw new Error('Invalid media type');
    const bytes = await client.experimental.blob.content({ blobID: asset.blobID }, { signal });
    if (bytes.byteLength > MAX_MEDIA_BYTES) throw new AssetTooLargeError();
    return new Blob([new Uint8Array(bytes)], { type: asset.mime });
  }

  const { sessionID, messageID, callID } = asset;
  if (asset.type === 'video' && asset.source === 'generated') {
    const current = captureRuntimeInstance();
    const message = await client.session.message.get({ sessionID, messageID }, { signal });
    signal.throwIfAborted();
    if (!current()) throw new DOMException('Runtime changed', 'AbortError');
    if (message.id === messageID && message.type === 'synthetic') {
      const notice = readSessionNotice({ ...message, role: 'synthetic', sessionID });
      if (notice?.kind === 'video' && notice.state === 'completed' && asset.path) {
        return readGeneratedVideo(directory, notice, signal, asset.path);
      }
    }
    throw new Error('Missing generated video');
  }
  const slot = callID ? `${messageID}:tool:${callID}:` : `${messageID}:file:`;
  if (!asset.id.startsWith(slot)) throw new Error('Unknown media slot');
  const index = Number(asset.id.slice(slot.length));
  const message = await client.session.message.get({ sessionID, messageID }, { signal });
  if (message.id !== messageID) throw new Error('Media message mismatch');
  let data: string | undefined;
  if (message.type === 'user' && !callID) {
    data = message.files?.[index]?.data;
  } else if (message.type === 'assistant' && callID) {
    const tool = message.content.find((part) => part.type === 'tool' && part.id === callID);
    const item = tool?.type === 'tool' && tool.state.status === 'completed' ? tool.state.content[index] : undefined;
    if (item?.type === 'file' && /^data:[^,]*;base64,/i.test(item.uri)) data = item.uri.slice(item.uri.indexOf(',') + 1);
  }
  if (data && data.length > Math.ceil(MAX_MEDIA_BYTES / 3) * 4) throw new AssetTooLargeError();
  if (data && asset.type === 'video' && VIDEO_MIME.test(asset.mime)) {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    if (bytes.length > MAX_MEDIA_BYTES) throw new AssetTooLargeError();
    return new Blob([bytes], { type: asset.mime });
  }
  const blob = asset.type === 'image' && data && decodeHistoryImage(asset.mime, data);
  if (!blob) throw new Error('Missing media bytes');
  return blob;
}

function projectMedia(directory: string, asset: SessionAssetInfo): SessionImage {
  const current = captureRuntimeInstance();
  const load = async (signal: AbortSignal) => {
    if (!current()) throw new DOMException('Runtime changed', 'AbortError');
    return readBytes(directory, asset, signal);
  };
  return {
    id: asset.id, messageId: asset.messageID, name: asset.name, mime: asset.mime,
    bytes: asset.bytes, updated: asset.time.updated,
    type: asset.type === 'video' ? 'video' : 'image', durationMs: asset.durationMs, path: asset.path,
    source: !asset.blobID && asset.path && asset.environmentID === 'local'
      ? { kind: 'path', path: asset.path, reference: asset.text, sessionId: asset.sessionID, messageId: asset.messageID, load }
      : { kind: 'bytes', load },
  };
}

export async function readSessionImages(directory: string, sessionID: string, expanded: boolean, signal: AbortSignal) {
  const current = captureRuntimeInstance();
  const client = opencodeClient.getScopedSdkClient(directory);
  const images: SessionImage[] = [];
  const seen = new Set<string>();
  const linkedVideos = new Map<string, SessionImage>();
  let cursor: string | undefined;
  do {
    signal.throwIfAborted();
    if (!current()) throw new DOMException('Runtime changed', 'AbortError');
    const page = await client.experimental.session.asset({
      sessionID, type: ['image', 'video'], order: 'desc', distinct: !expanded, counts: !expanded,
      limit: expanded ? 100 : 1, cursor,
    }, { signal });
    if (!expanded) {
      if (!page.counts) throw new Error('Missing media count');
      return { count: page.counts.image + (page.counts.video ?? 0), images };
    }
    for (const asset of page.data) {
      if (asset.sessionID !== sessionID || (asset.type !== 'image' && asset.type !== 'video')) continue;
      if (seen.has(asset.key)) {
        const link = linkedVideos.get(asset.key);
        if (link && asset.type === 'video' && asset.source === 'generated') {
          link.source = projectMedia(directory, asset).source;
          link.durationMs ??= asset.durationMs;
          linkedVideos.delete(asset.key);
        }
        continue;
      }
      seen.add(asset.key);
      const item = projectMedia(directory, asset);
      if (asset.type === 'video' && asset.source === 'reply' && !asset.blobID) {
        linkedVideos.set(asset.key, item);
      }
      images.push(item);
    }
    if (cursor && cursor === page.cursor?.next) throw new Error('Repeated media cursor');
    cursor = page.cursor?.next ?? undefined;
  } while (cursor);
  return { count: images.length, images };
}
