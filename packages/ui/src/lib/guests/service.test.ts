import { afterEach, describe, expect, test } from 'bun:test';
import { decodeServiceTransfer, encodeServiceTransfer } from '@openchamber/sdk/schemas';

import { useI18nStore } from '@/lib/i18n';

import { proxyPanelServiceRequest } from './service';

const originalFetch = globalThis.fetch;

type RecordedCall = { path: string; type: string | null; locale: string | null; body: Uint8Array<ArrayBuffer> };

const stubServer = (calls: RecordedCall[], answer: () => Response): typeof fetch => (
  async (input, init) => {
    const request = new Request(new URL(String(input), 'http://localhost'), init);
    calls.push({
      path: new URL(request.url).pathname,
      type: request.headers.get('content-type'),
      locale: new URL(request.url).searchParams.get('locale'),
      body: new Uint8Array(await request.arrayBuffer()),
    });
    return answer();
  }
);

const framed = (status: number, bytes: Uint8Array<ArrayBuffer>): Response => (
  new Response(new Blob(encodeServiceTransfer({ status }, bytes)), { headers: { 'Content-Type': 'application/octet-stream' } })
);

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('a panel request to its service', () => {
  test('bytes travel as one body, with the viewer, and the text answer is read back', async () => {
    const calls: RecordedCall[] = [];
    const zip = new Uint8Array([80, 75, 3, 4, 0, 255, 254]);
    globalThis.fetch = stubServer(calls, () => framed(201, new TextEncoder().encode('{"imported":"сесія"}')));

    const result = await proxyPanelServiceRequest('archiver', { method: 'PUT', path: '/import', query: { name: 'a.zip' }, bytes: zip }, 'viewer-1');

    expect(result).toEqual({ ok: true, result: { status: 201, body: '{"imported":"сесія"}' } });
    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe('/api/guests/archiver/service/transfer');
    expect(calls[0].type).toBe('application/octet-stream');
    const sent = decodeServiceTransfer(calls[0].body);
    expect(sent?.head).toEqual({ method: 'PUT', path: '/import', query: { name: 'a.zip' }, bytes: true, viewerId: 'viewer-1' });
    expect(sent?.bytes).toEqual(zip);
  });

  test('a bytes answer comes back unchanged, in a buffer of its own size', async () => {
    const calls: RecordedCall[] = [];
    const zip = new Uint8Array([0, 1, 2, 253, 254, 255]);
    globalThis.fetch = stubServer(calls, () => framed(200, zip));

    const result = await proxyPanelServiceRequest('archiver', { method: 'POST', path: '/export', body: '{"session":"a"}', responseType: 'bytes' });

    if (!result.ok || !('bytes' in result.result)) throw new Error('expected bytes');
    expect(result.result.status).toBe(200);
    expect(result.result.bytes).toEqual(zip);
    expect(result.result.bytes.buffer.byteLength).toBe(zip.byteLength);
    expect(decodeServiceTransfer(calls[0].body)?.head).toEqual({ method: 'POST', path: '/export', body: '{"session":"a"}', responseType: 'bytes' });
  });

  test('a text request keeps the JSON route', async () => {
    const calls: RecordedCall[] = [];
    globalThis.fetch = stubServer(calls, () => Response.json({ status: 200, body: '[]' }));

    const result = await proxyPanelServiceRequest('archiver', { method: 'POST', path: '/list', body: '{}', responseType: 'text' });

    expect(result).toEqual({ ok: true, result: { status: 200, body: '[]' } });
    expect(calls[0].path).toBe('/api/guests/archiver/service/request');
    expect(JSON.parse(new TextDecoder().decode(calls[0].body))).toEqual({ method: 'POST', path: '/list', body: '{}' });
  });

  test('both routes carry the language the window shows when the request leaves', async () => {
    const initial = useI18nStore.getState();
    const calls: RecordedCall[] = [];
    globalThis.fetch = stubServer(calls, () => Response.json({ status: 200, body: '[]' }));

    try {
      useI18nStore.setState({ locale: 'es' });
      await proxyPanelServiceRequest('archiver', { method: 'POST', path: '/list', body: '{}' });
      useI18nStore.setState({ locale: 'uk' });
      globalThis.fetch = stubServer(calls, () => framed(200, new Uint8Array([1])));
      await proxyPanelServiceRequest('archiver', { method: 'GET', path: '/export', responseType: 'bytes' });
    } finally {
      useI18nStore.setState(initial);
    }

    expect(calls.map(({ path, locale }) => ({ path, locale }))).toEqual([
      { path: '/api/guests/archiver/service/request', locale: 'es' },
      { path: '/api/guests/archiver/service/transfer', locale: 'uk' },
    ]);
  });

  test('a call the panel has stopped waiting for is dropped, so the server can end it', async () => {
    let dropped = false;
    globalThis.fetch = (_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        dropped = true;
        reject(new Error('aborted'));
      });
    });

    const result = await proxyPanelServiceRequest('archiver', { method: 'GET', path: '/export', responseType: 'bytes' }, undefined, 1);

    expect(dropped).toBe(true);
    expect(result).toMatchObject({ ok: false, code: 'HOST_REJECTED' });
  });

  test('bytes move in a WebView without AbortSignal.timeout and AbortSignal.any', async () => {
    const timeout = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
    const any = Object.getOwnPropertyDescriptor(AbortSignal, 'any');
    Reflect.deleteProperty(AbortSignal, 'timeout');
    Reflect.deleteProperty(AbortSignal, 'any');
    try {
      const zip = new Uint8Array([1, 2, 3]);
      globalThis.fetch = stubServer([], () => framed(200, zip));
      const result = await proxyPanelServiceRequest('archiver', { method: 'GET', path: '/export', responseType: 'bytes' });
      expect(result).toEqual({ ok: true, result: { status: 200, bytes: zip } });
    } finally {
      if (timeout) Object.defineProperty(AbortSignal, 'timeout', timeout);
      if (any) Object.defineProperty(AbortSignal, 'any', any);
    }
  });

  test('a refusal names its reason and never looks like an answer', async () => {
    const request = { method: 'PUT', path: '/import', bytes: new Uint8Array(4) } as const;
    globalThis.fetch = stubServer([], () => Response.json({ error: 'too-large' }, { status: 413 }));
    expect(await proxyPanelServiceRequest('archiver', request)).toMatchObject({ ok: false, code: 'FILE_TOO_LARGE' });
    globalThis.fetch = stubServer([], () => Response.json({ error: 'RESPONSE_TOO_LARGE', message: 'Too much.' }, { status: 502 }));
    expect(await proxyPanelServiceRequest('archiver', request)).toEqual({ ok: false, code: 'RESPONSE_TOO_LARGE', message: 'Too much.' });
    globalThis.fetch = stubServer([], () => new Response('<html>not found</html>', { status: 404 }));
    expect(await proxyPanelServiceRequest('archiver', request)).toMatchObject({ ok: false, code: 'HOST_REJECTED' });
    globalThis.fetch = stubServer([], () => new Response(new Uint8Array([0, 0, 0, 2, 123, 123])));
    expect(await proxyPanelServiceRequest('archiver', request)).toMatchObject({ ok: false, code: 'HOST_REJECTED' });
  });
});
