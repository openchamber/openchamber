import type { Readable } from 'node:stream';
import { binding } from '../../native.js';
import type { createSpaceFetch as Create, SpaceFetchOptions } from '../../../contracts/lib/spaces/space-fetch.js';

const sessionRequest = binding<(method: string, pathname: string, query: string, timeout: number) =>
  Parameters<SpaceFetchOptions['requestInside']>[1]>('spaces.sessionRequest');

function consume(stream: Readable, limit: number) {
  return new Promise<string>((resolve, reject) => {
    let received = 0;
    let ended = false;
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => {
      received += chunk.length;
      if (received <= limit) chunks.push(chunk);
      else {
        stream.destroy();
        reject(new Error(`the answer exceeds ${limit} bytes`));
      }
    });
    stream.on('end', () => {
      ended = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    stream.on('error', reject);
    stream.on('close', () => { if (!ended) reject(new Error('the answer closed before its end')); });
  });
}

export const createSpaceFetch: typeof Create = ({ requestInside, maxBytes = 1048576, timeoutMs = 3000 }) =>
  space => async (url, { method = 'GET', signal } = {}) => {
    const { pathname, search } = new URL(url);
    const options = sessionRequest(method, pathname, search, timeoutMs);
    const deadline = AbortSignal.timeout(timeoutMs);
    const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
    stop.throwIfAborted();
    const aborted = Promise.withResolvers<never>();
    const abort = () => aborted.reject(stop.reason);
    stop.addEventListener('abort', abort, { once: true });
    try {
      const request = requestInside(space, options);
      void request.then(stream => { if (stop.aborted) stream.destroy(); }, () => undefined);
      const response = await Promise.race([request, aborted.promise]);
      stop.addEventListener('abort', () => response.destroy(), { once: true });
      const status = response.statusCode ?? 502;
      if (status !== 200) {
        response.resume();
        return new Response(null, { status: status >= 200 && status <= 599 ? status : 502 });
      }
      const body = await Promise.race([consume(response, maxBytes), aborted.promise]);
      return new Response(body, { headers: { 'content-type': 'application/json' } });
    } finally {
      stop.removeEventListener('abort', abort);
    }
  };
