import { applyForwardProxyResponseHeaders, collectForwardProxyHeaders } from './proxy-headers.js';
import { isAbort, logFailure, sendFailure } from './proxy-failure.js';
import { normalizeForwardedDirectoryHeaders } from './proxy-request.js';
import { writeSseChunkWithBackpressure } from './stream-io.js';
import { createSseOutput, takeDeltaHold } from './lib/event-stream/sse-output.js';
import { withoutBodyTimeout } from './lib/shared/request-timeout.js';
import { isOwnOriginRequest, withoutOwnOriginQuery } from './lib/upstreams/own-origin.js';
import type { Request, Response as Output } from './lib/shared/http-contracts.js';
import type { OpenCodeProxyDependencies } from '../contracts/lib/opencode/proxy.js';

interface Options extends Pick<OpenCodeProxyDependencies, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'spaceEventHub'> {
  heartbeatMs: number;
  stallMs: () => number;
}

export const createSseForwarder = ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, spaceEventHub, heartbeatMs, stallMs }: Options) =>
  async (req: Request, res: Output) => {
    const abort = new AbortController();
    const { signal } = abort;
    const close = () => abort.abort();
    let upstream: Response | undefined;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let heartbeat: NodeJS.Timeout | undefined;
    let stall: NodeJS.Timeout | undefined;
    let stalled = false;
    let unsubscribe: (() => void) | undefined;
    let queue = Promise.resolve(true);
    let output: ReturnType<typeof createSseOutput> | undefined;
    const settled = () => queue.catch(() => false);
    const watch = () => {
      clearTimeout(stall);
      stall = setTimeout(() => {
        stalled = true;
        abort.abort();
      }, stallMs());
      stall.unref();
    };
    const write = (value: string | Uint8Array | undefined) => {
      queue = settled().then(open => open && writeSseChunkWithBackpressure(res, value, signal));
      return queue;
    };
    req.on('close', close);
    try {
      const url = req.originalUrl || req.url;
      const headers = normalizeForwardedDirectoryHeaders(collectForwardProxyHeaders(req.headers, getOpenCodeAuthHeaders()));
      const holds = takeDeltaHold(headers);
      headers.accept ??= 'text/event-stream';
      headers['cache-control'] ??= 'no-cache';
      upstream = await fetch(buildOpenCodeUrl(withoutOwnOriginQuery(url), ''), withoutBodyTimeout({ method: 'GET', headers, signal }));
      res.status(upstream.status);
      applyForwardProxyResponseHeaders(upstream.headers, res);
      const type = upstream.headers.get('content-type') || 'text/event-stream';
      if (!upstream.body) {
        res.end(await upstream.text().catch(() => ''));
        return;
      }
      if (!type.toLowerCase().includes('text/event-stream')) {
        watch();
        res.end(await upstream.text());
        return;
      }
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      res.socket?.setNoDelay(true);

      const sse = createSseOutput(write, holds);
      output = sse;
      const pending: string[] = [];
      const flush = async () => {
        while (pending.length && sse.isAtBoundary() && !signal.aborted) {
          if (!await sse.pushBlock(pending.shift() ?? '')) return false;
        }
        return true;
      };
      const everywhere = !new URL(url, 'http://localhost').searchParams.get('directory') && !req.get('x-opencode-directory');
      if (spaceEventHub && everywhere && !isOwnOriginRequest(req)) {
        unsubscribe = spaceEventHub.subscribeEvent(event => {
          if (event.spaceId === null && event.nodeId === null) return;
          pending.push(`data: ${JSON.stringify(event.payload)}\n\n`);
          void flush();
        }, { remotes: true });
      }
      const beat = () => {
        heartbeat = setTimeout(async () => {
          if (signal.aborted || res.writableEnded || res.destroyed) return;
          if (!sse.isAtBoundary() || await write(':heartbeat\n\n')) beat();
        }, heartbeatMs);
      };
      beat();
      watch();
      reader = upstream.body.getReader();
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value?.length) continue;
        watch();
        if (!await sse.push(value) || !await flush()) break;
      }
      await sse.end();
      res.end();
    } catch (error) {
      void output?.end();
      if (!isAbort(error)) {
        logFailure(req, 'forwardSseRequest', error);
        if (!sendFailure(res, 503)) res.end();
      } else if (stalled && !res.writableEnded && !res.destroyed) {
        await settled();
        if (!sendFailure(res, 503)) res.end();
      }
    } finally {
      unsubscribe?.();
      clearTimeout(heartbeat);
      clearTimeout(stall);
      req.off('close', close);
      try {
        if (reader) {
          await reader.cancel();
          reader.releaseLock();
        } else if (upstream?.body && !upstream.body.locked) await upstream.body.cancel();
      } catch { stalled = false; }
    }
  };
