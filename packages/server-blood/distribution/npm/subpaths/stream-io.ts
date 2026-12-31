import type { Readable } from 'node:stream';
import type { writeSseChunkWithBackpressure as Write } from '../contracts/lib/opencode/proxy.js';

type Output = Parameters<typeof Write>[0];

export const collectCapped = (body: Readable, cap: number, exceed: () => void) => new Promise<Buffer | null>((resolve, reject) => {
  const chunks: Buffer[] = [];
  let size = 0;
  body.on('data', (chunk: Buffer | string) => {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size <= cap) { chunks.push(bytes); return; }
    chunks.length = 0;
    resolve(null);
    exceed();
  });
  body.on('end', () => resolve(Buffer.concat(chunks)));
  body.on('error', reject);
});

const closed = (res: Output, signal?: AbortSignal) => signal?.aborted || res.writableEnded || res.destroyed;
const drained = (res: Output, signal?: AbortSignal) => new Promise<void>(resolve => {
  const events = ['drain', 'close', 'error'];
  function done() {
    for (const event of events) res.off(event, done);
    signal?.removeEventListener('abort', done);
    resolve();
  }
  for (const event of events) res.once(event, done);
  signal?.addEventListener('abort', done, { once: true });
});

export const writeSseChunkWithBackpressure: typeof Write = async (res, value, signal) => {
  if (!value?.length || closed(res, signal)) return false;
  if (res.write(value)) return true;
  if (!closed(res, signal)) await drained(res, signal);
  return !closed(res, signal);
};
