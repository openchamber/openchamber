import { describe, expect, test } from 'bun:test';
import http from 'node:http';

import { serviceHostCallSchema } from './service-host-schemas.ts';
import { SERVICE_HOST_PATH, createServiceHost, isOpenChamberLocale } from './service-host.ts';

describe('isOpenChamberLocale', () => {
  test('takes language tags and refuses anything that could not be one', () => {
    for (const valid of ['en', 'es', 'pt-BR', 'zh-CN', 'zh-TW', 'uk']) expect(isOpenChamberLocale(valid), valid).toBe(true);
    for (const invalid of ['', ' en', 'en\r\nX-Injected: 1', '123', 'a', 'en_US', 'en-a', 'en-12', 'x-private', 'a'.repeat(40), 42, null, undefined]) {
      expect(isOpenChamberLocale(invalid), String(invalid)).toBe(false);
    }
  });
});

describe('createServiceHost readLocale', () => {
  test('asks the host for the language with locale.read', async () => {
    const received: unknown[] = [];
    const server = http.createServer(async (req, res) => {
      if (req.url !== SERVICE_HOST_PATH || req.headers.authorization !== 'Bearer tok-1') {
        res.writeHead(401).end();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const parsed = serviceHostCallSchema.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      received.push(parsed.success ? parsed.data : 'invalid');
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result: { locale: 'es' } }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || String(address) === address) throw new Error('Expected a TCP address');

    try {
      const host = createServiceHost({
        env: { OPENCHAMBER_HOST_CALLBACK_URL: `http://127.0.0.1:${address.port}`, OPENCHAMBER_SERVICE_TOKEN: 'tok-1' },
      });
      expect(await host.readLocale?.()).toBe('es');
      expect(received).toEqual([{ method: 'locale.read', input: {} }]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
