import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import type { JsonValue } from '../src/contract';
import { WAITS_CHECK_PATH, WAITS_START_PATH, WAIT_LABEL_MAX, type GuestWaitArgs, type GuestWaitCheckRequest, type GuestWaitStartRequest } from '../src/waits';
import { startExampleService } from './fixtures/example-service';
import { waitCheckOutcomeSchema, waitCheckResultSchema, waitStartResultSchema } from '../src/waits-schemas';

// Runs the checked-in service bundle the way OpenChamber does: a loopback
// port and bearer, a start per wait, then checks with the state it handed back.

const serviceEntry = fileURLToPath(new URL('../examples/wait-kit/service/main.js', import.meta.url));

let service: ChildProcess;
let servicePort: number;
const serviceToken = randomBytes(16).toString('hex');
// A site that is down until the test says otherwise.
let siteStatus = 503;
let site: http.Server;
let siteUrl: string;

beforeAll(async () => {
  site = http.createServer((_req, res) => { res.writeHead(siteStatus); res.end(); });
  await new Promise<void>((resolve) => { site.listen(0, '127.0.0.1', () => resolve()); });
  siteUrl = `http://127.0.0.1:${Object(site.address()).port}/health`;
  ({ service, port: servicePort } = await startExampleService({ entry: serviceEntry, token: serviceToken }));
});

afterAll(() => {
  service?.kill();
  site?.close();
});

const post = (route: string, body: GuestWaitStartRequest | GuestWaitCheckRequest | { hello: string }, token = serviceToken) => fetch(`http://127.0.0.1:${servicePort}${route}`, {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const start = async (type: string, args: GuestWaitArgs) => {
  const response = await post(WAITS_START_PATH, { v: 1, requestId: 'req-start', wait: { id: `wait_${type}`, type, args, session: { id: 'ses_1', directory: '/repo' } } });
  expect(response.status).toBe(200);
  return waitStartResultSchema.parse(await response.json());
};

const check = async (type: string, args: GuestWaitArgs, state: JsonValue) => {
  const response = await post(WAITS_CHECK_PATH, { v: 1, requestId: 'req-check', waits: [{ id: `wait_${type}`, type, args, state }] });
  expect(response.status).toBe(200);
  return waitCheckOutcomeSchema.parse(waitCheckResultSchema.parse(await response.json()).results[0]);
};

describe('wait kit example', () => {
  test('a timer fires once its seconds have passed', async () => {
    const before = Date.now();
    const started = await start('timer', { seconds: 60 });
    const after = Date.now();
    if (!started.ok) throw new Error(started.error);
    expect(started.label).toBe('60 s');
    const { due } = z.object({ due: z.number() }).parse(started.state);
    expect(due).toBeGreaterThanOrEqual(before + 60_000);
    expect(due).toBeLessThanOrEqual(after + 60_000);
    expect(await check('timer', { seconds: 60 }, { due })).toEqual({ id: 'wait_timer', fired: false });
    expect(await check('timer', { seconds: 60 }, { due: Date.now() - 1 })).toEqual({ id: 'wait_timer', fired: true, summary: '60 seconds passed.' });
  });

  test('a URL fires once it answers 2xx, and keeps waiting while it does not', async () => {
    const started = await start('url-ready', { url: siteUrl });
    expect(started).toMatchObject({ ok: true, state: null });
    expect(await check('url-ready', { url: siteUrl }, null)).toEqual({ id: 'wait_url-ready', fired: false, state: { lastStatus: 503 } });
    siteStatus = 200;
    expect(await check('url-ready', { url: siteUrl }, { lastStatus: 503 })).toMatchObject({ fired: true, summary: `${siteUrl} answered HTTP 200.` });
  });

  test('keeps a long URL\'s label within what OpenChamber takes', async () => {
    const long = `https://preview-${'a'.repeat(120)}.example.com/api/health/readiness/deep`;
    const started = await start('url-ready', { url: long });
    expect(started).toMatchObject({ ok: true });
    if (started.ok) expect(started.label?.length).toBeLessThanOrEqual(WAIT_LABEL_MAX);
  });

  test('refuses what it cannot follow, a body it does not know, and a caller without the bearer', async () => {
    expect(await start('timer', { seconds: 0 })).toEqual({ ok: false, error: 'seconds must be a whole number from 1 to 86400' });
    expect(await start('url-ready', { url: 'ftp://example.com' })).toEqual({ ok: false, error: 'url must be an http or https address' });
    expect((await post(WAITS_START_PATH, { hello: 'world' })).status).toBe(400);
    expect((await post(WAITS_CHECK_PATH, { v: 1, requestId: 'x', waits: [] }, 'wrong')).status).toBe(401);
  });
});
