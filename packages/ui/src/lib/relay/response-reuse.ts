import { BodyChunkError, decodeReusedBody, encodeChunkHashes } from './body-chunks';
import type { ResponseStore, StoredResponse } from './response-store';

const MAX_KNOWN_CHUNKS = 16_384;
const MAX_CHUNKS_PER_REQUEST = 2048;
const IDENTITY_FREE_HEADERS = new Set(['authorization']);

const JSON_TYPE = /^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i;

export const responseKey = (path: string, query: string, headers: Record<string, string>): string => {
  const varying = Object.entries(headers)
    .filter(([name]) => !IDENTITY_FREE_HEADERS.has(name))
    .sort(([left], [right]) => (left < right ? -1 : 1));
  return JSON.stringify([path, query, varying]);
};

export const isStorableResponse = (status: number, headers: Record<string, string>): boolean =>
  status === 200
  && JSON_TYPE.test(headers['content-type'] ?? '')
  && !/\bno-store\b/i.test(headers['cache-control'] ?? '');

interface KnownChunk {
  entry: StoredResponse;
  index: number;
}

export interface KnownChunks {
  announce(entries: readonly StoredResponse[]): { hashes: Uint8Array<ArrayBuffer> | null; usable: boolean };
  decode(payload: Uint8Array): Promise<Uint8Array<ArrayBuffer>>;
}

export const createKnownChunks = (store: ResponseStore): KnownChunks => {
  const known: KnownChunk[] = [];
  const announced = new Set<number>();
  const announcedBodies = new Set<string>();

  return {
    announce(entries) {
      const fresh: number[] = [];
      let usable = false;
      for (const entry of entries) {
        if (!entry.chunks) continue;
        if (announcedBodies.has(entry.bodyId)) {
          usable = true;
          continue;
        }
        if (fresh.length + entry.chunks.hashes.length > MAX_CHUNKS_PER_REQUEST) continue;
        if (known.length + entry.chunks.hashes.length > MAX_KNOWN_CHUNKS) break;
        announcedBodies.add(entry.bodyId);
        usable = true;
        entry.chunks.hashes.forEach((hash, index) => {
          if (announced.has(hash)) return;
          announced.add(hash);
          fresh.push(hash);
          known.push({ entry, index });
        });
      }
      return { hashes: fresh.length > 0 ? encodeChunkHashes(fresh) : null, usable };
    },
    async decode(payload) {
      const bodies = new Map<string, Uint8Array<ArrayBuffer>>();
      const bodyOf = async (entry: StoredResponse): Promise<Uint8Array<ArrayBuffer>> => {
        const held = bodies.get(entry.bodyId) ?? await store.read(entry);
        if (!held) throw new BodyChunkError('a referenced response is gone');
        bodies.set(entry.bodyId, held);
        return held;
      };
      return decodeReusedBody(payload, async (first, count) => {
        const chunks = known.slice(first, first + count);
        if (chunks.length !== count) throw new BodyChunkError('reused body names an unknown chunk');
        const pieces: Uint8Array[] = [];
        for (const { entry, index } of chunks) {
          const body = await bodyOf(entry);
          const ends = entry.chunks?.ends ?? [];
          pieces.push(body.subarray(index === 0 ? 0 : ends[index - 1], ends[index]));
        }
        return pieces;
      });
    },
  };
};

export const gzipped = async (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
