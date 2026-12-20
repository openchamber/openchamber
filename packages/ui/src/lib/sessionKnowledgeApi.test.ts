import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { setSessionProjectContextPin, syncSessionKnowledge } from './sessionKnowledgeApi';
import { opencodeClient } from './opencode/client';

const SPACE_DIRECTORY = '/spaces/a1b2c3d4e5f6/repo';

let request: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>> | null = null;
let requestBodies: unknown[] = [];

const capturePaths = (): string[] => {
  const paths: string[] = [];
  request = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    // The path and the directory header together say where the request goes.
    const pathname = new URL(input instanceof Request ? input.url : String(input), 'http://app.test').pathname;
    if (pathname === '/api/config/settings') {
      return Response.json({ responseStyleEnabled: true, responseStylePreset: 'concise' });
    }
    const directory = new Headers(init?.headers).get('x-opencode-directory');
    paths.push(`${pathname} ${directory ?? '-'}`);
    requestBodies.push(init?.body ? JSON.parse(String(init.body)) : null);
    return Response.json({ recorded: true, pins: { notes: ['note-1'], plans: [] } });
  });
  return paths;
};

afterEach(() => {
  request?.mockRestore();
  request = null;
  requestBodies = [];
});

test('VS Code writes, changes and clears the style through the real SDK transport', async () => {
  const originalWindow = globalThis.window;
  const calls: Array<{ url: string; method: string; body: string; directory: string | null }> = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true, writable: true,
    value: { __VSCODE_CONFIG__: {}, location: { origin: 'https://vscode.test', href: 'https://vscode.test/' } },
  });
  opencodeClient.reconnectToRuntimeBaseUrl();
  request = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const req = new Request(input, init);
    calls.push({ url: req.url, method: req.method, body: await req.text(), directory: req.headers.get('x-opencode-directory') });
    return new Response(null, { status: 204 });
  });
  try {
    await syncSessionKnowledge('/repo', 'session-1', 'First style');
    await syncSessionKnowledge('/repo', 'session-1', 'Second style');
    await syncSessionKnowledge('/repo', 'fusion-judge', 'Judge style');
    await syncSessionKnowledge('/repo', 'session-1', undefined);
    await syncSessionKnowledge('/repo', 'session-1', null);
    expect(calls.map(c => [new URL(c.url).pathname, c.method, c.body, c.directory])).toEqual([
      ['/api/experimental/session/session-1/instructions/entries/openchamber.response-style', 'PUT', JSON.stringify({ value: 'First style' }), '%2Frepo'],
      ['/api/experimental/session/session-1/instructions/entries/openchamber.response-style', 'PUT', JSON.stringify({ value: 'Second style' }), '%2Frepo'],
      ['/api/experimental/session/fusion-judge/instructions/entries/openchamber.response-style', 'PUT', JSON.stringify({ value: 'Judge style' }), '%2Frepo'],
      ['/api/experimental/session/session-1/instructions/entries/openchamber.response-style', 'DELETE', '', '%2Frepo'],
    ]);
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: originalWindow });
    opencodeClient.reconnectToRuntimeBaseUrl();
  }
});

// The session lives in the space's OpenCode, so a write or pin that reaches
// the host's server finds no session and changes nothing.
describe('session knowledge writes for a session in an isolated space', () => {
  test('the knowledge write reaches the server inside the space', async () => {
    const paths = capturePaths();
    await syncSessionKnowledge(SPACE_DIRECTORY, 'session-1');
    expect(paths).toEqual([`/api/session-knowledge/sync ${encodeURIComponent(SPACE_DIRECTORY)}`]);
  });

  test('sends the response style with the session knowledge', async () => {
    capturePaths();
    await syncSessionKnowledge(SPACE_DIRECTORY, 'session-1', 'Keep replies short.');

    expect(JSON.stringify(requestBodies[0])).toContain('Keep replies short.');
  });

  test('a pin reaches the server inside the space', async () => {
    const paths = capturePaths();
    expect(await setSessionProjectContextPin(SPACE_DIRECTORY, 'session-1', 'note', 'note-1', true)).toEqual({ notes: ['note-1'], plans: [] });
    expect(paths).toEqual([`/api/session-knowledge/pin ${encodeURIComponent(SPACE_DIRECTORY)}`]);
  });

  test('a host session stays on the host', async () => {
    const paths = capturePaths();
    await syncSessionKnowledge('/home/me/repo', 'session-1');
    await setSessionProjectContextPin('/home/me/repo', 'session-1', 'note', 'note-1', true);
    expect(paths).toEqual(['/api/session-knowledge/sync -', '/api/session-knowledge/pin -']);
  });
});

test('a summary read while a pin is written is not served from the cache afterwards', async () => {
  const { fetchSessionKnowledgeSummary } = await import('./sessionKnowledgeApi');
  let pinned = false;
  let releasePin!: () => void;
  const pinWritten = new Promise<void>((resolve) => { releasePin = resolve; });
  let summaryReads = 0;
  request = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const pathname = new URL(input instanceof Request ? input.url : String(input), 'http://app.test').pathname;
    if (pathname === '/api/session-knowledge/pin') {
      await pinWritten;
      pinned = true;
      return Response.json({ pins: { notes: [], plans: ['p1'] } });
    }
    summaryReads += 1;
    return Response.json({ notes: [], plans: pinned ? [{ id: 'p1', title: 'Plan' }] : [], memory: { global: 0, project: 0 } });
  });

  const write = setSessionProjectContextPin('/pin-cache', 'ses_1', 'plan', 'p1', true);
  expect((await fetchSessionKnowledgeSummary('/pin-cache', 'ses_1'))?.plans).toEqual([]);
  releasePin();
  await write;
  expect((await fetchSessionKnowledgeSummary('/pin-cache', 'ses_1'))?.plans.map((plan) => plan.id)).toEqual(['p1']);
  expect(summaryReads).toBe(2);
});

describe('reading what is pinned to a session', () => {
  const answerSummary = (answer: () => Response) => {
    let reads = 0;
    request = spyOn(globalThis, 'fetch').mockImplementation(async () => {
      reads += 1;
      return answer();
    });
    return () => reads;
  };
  const memory = { global: 2, project: 1 };

  test('a note keeps the origin the server reported: a chat, none, or not said', async () => {
    const { fetchSessionKnowledgeSummary } = await import('./sessionKnowledgeApi');
    answerSummary(() => Response.json({
      notes: [
        { id: 'n1', body: 'From a message', origin: { sessionId: 'ses_1', messageId: 'msg_1' } },
        { id: 'n2', body: 'Written by hand', origin: null },
        { id: 'n3', body: 'From an older server' },
        { id: 'n4', body: 'Unreadable origin', origin: { sessionId: 7 } },
      ],
      plans: [{ id: 'p1', title: 'Plan' }],
      memory,
    }));

    expect(await fetchSessionKnowledgeSummary('/origins', 'ses_1')).toEqual({
      notes: [
        { id: 'n1', body: 'From a message', origin: { sessionId: 'ses_1', messageId: 'msg_1' } },
        { id: 'n2', body: 'Written by hand', origin: null },
        { id: 'n3', body: 'From an older server' },
        { id: 'n4', body: 'Unreadable origin' },
      ],
      plans: [{ id: 'p1', title: 'Plan' }],
      memory,
    });
  });

  test('a failed read is a failure, never an empty list, and the next read asks again', async () => {
    const { fetchSessionKnowledgeSummary } = await import('./sessionKnowledgeApi');
    let answer = () => Response.json({ error: 'Unable to read session knowledge' }, { status: 500 });
    const reads = answerSummary(() => answer());

    expect(await fetchSessionKnowledgeSummary('/failing', 'ses_1')).toBeNull();
    answer = () => Response.json({ notes: 'nothing', plans: [], memory });
    expect(await fetchSessionKnowledgeSummary('/failing', 'ses_1')).toBeNull();
    answer = () => Response.json({ notes: [], plans: [], memory });
    expect(await fetchSessionKnowledgeSummary('/failing', 'ses_1')).toEqual({ notes: [], plans: [], memory });
    expect(reads()).toBe(3);
  });

  test('an answer is reused for a minute unless the caller asks the server again', async () => {
    const { fetchSessionKnowledgeSummary } = await import('./sessionKnowledgeApi');
    let plans = [{ id: 'p1', title: 'Plan' }];
    const reads = answerSummary(() => Response.json({ notes: [], plans, memory }));

    await fetchSessionKnowledgeSummary('/fresh', 'ses_1');
    plans = [];
    expect((await fetchSessionKnowledgeSummary('/fresh', 'ses_1'))?.plans).toHaveLength(1);
    expect((await fetchSessionKnowledgeSummary('/fresh', 'ses_1', { force: true }))?.plans).toEqual([]);
    expect(reads()).toBe(2);
  });
});
