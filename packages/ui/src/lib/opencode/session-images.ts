import type { SessionAssetInfo } from '@opencode/client';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { AssetTooLargeError } from '@/lib/runtime-asset';
import { opencodeClient } from './client';
import { decodeHistoryImage } from './history-image';

export type SessionImage = {
  id: string;
  messageId: string;
  name?: string;
  mime: string;
  bytes?: number;
  updated: number;
  source: { kind: 'path'; path: string; reference?: string } | { kind: 'bytes'; load: (signal: AbortSignal) => Promise<Blob> };
};

const MAX_BYTES = 50 * 1024 * 1024;

async function readBytes(directory: string, asset: SessionAssetInfo, signal: AbortSignal): Promise<Blob> {
  if ((asset.bytes ?? 0) > MAX_BYTES) throw new AssetTooLargeError();
  const client = opencodeClient.getScopedSdkClient(directory);
  if (asset.blobID) {
    const bytes = await client.experimental.blob.content({ blobID: asset.blobID }, { signal });
    if (bytes.byteLength > MAX_BYTES) throw new AssetTooLargeError();
    return new Blob([new Uint8Array(bytes)], { type: asset.mime });
  }

  const { sessionID, messageID, callID } = asset;
  const slot = callID ? `${messageID}:tool:${callID}:` : `${messageID}:file:`;
  if (!asset.id.startsWith(slot)) throw new Error('Unknown image slot');
  const index = Number(asset.id.slice(slot.length));
  const message = await client.session.message.get({ sessionID, messageID }, { signal });
  if (message.id !== messageID) throw new Error('Image message mismatch');
  let data: string | undefined;
  if (message.type === 'user' && !callID) {
    data = message.files?.[index]?.data;
  } else if (message.type === 'assistant' && callID) {
    const tool = message.content.find((part) => part.type === 'tool' && part.id === callID);
    const item = tool?.type === 'tool' && tool.state.status === 'completed' ? tool.state.content[index] : undefined;
    if (item?.type === 'file' && /^data:[^,]*;base64,/i.test(item.uri)) data = item.uri.slice(item.uri.indexOf(',') + 1);
  }
  if (data && data.length > Math.ceil(MAX_BYTES / 3) * 4) throw new AssetTooLargeError();
  const blob = data && decodeHistoryImage(asset.mime, data);
  if (!blob) throw new Error('Missing image bytes');
  return blob;
}

function projectImage(directory: string, asset: SessionAssetInfo): SessionImage {
  const current = captureRuntimeInstance();
  return {
    id: asset.id, messageId: asset.messageID, name: asset.name, mime: asset.mime,
    bytes: asset.bytes, updated: asset.time.updated,
    source: !asset.blobID && asset.path && asset.environmentID === 'local'
      ? { kind: 'path', path: asset.path, reference: asset.text }
      : { kind: 'bytes', load: async (signal) => {
        if (!current()) throw new DOMException('Runtime changed', 'AbortError');
        return readBytes(directory, asset, signal);
      } },
  };
}

export async function readSessionImages(directory: string, sessionID: string, expanded: boolean, signal: AbortSignal) {
  const current = captureRuntimeInstance();
  const client = opencodeClient.getScopedSdkClient(directory);
  const images: SessionImage[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    signal.throwIfAborted();
    if (!current()) throw new DOMException('Runtime changed', 'AbortError');
    const page = await client.experimental.session.asset({
      sessionID, type: ['image'], order: 'desc', distinct: !expanded, counts: !expanded,
      limit: expanded ? 100 : 1, cursor,
    }, { signal });
    if (!expanded) {
      if (!page.counts) throw new Error('Missing image count');
      return { count: page.counts.image, images };
    }
    for (const asset of page.data) {
      if (asset.sessionID !== sessionID || asset.type !== 'image' || seen.has(asset.key)) continue;
      seen.add(asset.key);
      images.push(projectImage(directory, asset));
    }
    if (cursor && cursor === page.cursor?.next) throw new Error('Repeated image cursor');
    cursor = page.cursor?.next ?? undefined;
  } while (cursor);
  return { count: images.length, images };
}
