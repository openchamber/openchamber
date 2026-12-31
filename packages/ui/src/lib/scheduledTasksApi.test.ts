import { afterEach, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { startLoopbackServer, type LoopbackRequest } from '@/test/loopbackServer.fixture';
import {
  fetchEligibleScheduledTaskTargets,
  runScheduledTaskNow,
  ScheduledTaskBusyError,
  ScheduledTaskSettledError,
  ScheduledTaskUncertainError,
  ScheduledTaskWaitingError,
} from './scheduledTasksApi';

const requestSchema = z.object({ candidates: z.array(z.object({ sessionId: z.string(), directory: z.string() })) });

const previousFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = previousFetch;
});

const candidates = (count: number) => Array.from({ length: count }, (_, index) => ({ sessionId: `ses_${index}`, directory: '/repo' }));

describe('fetchEligibleScheduledTaskTargets', () => {
  test('sends candidates in batches the route accepts and joins the answers', async () => {
    const batchSizes: number[] = [];
    globalThis.fetch = Object.assign(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = requestSchema.parse(JSON.parse(String(init?.body)));
      batchSizes.push(body.candidates.length);
      return Response.json({ eligible: body.candidates.filter((_, index) => index % 2 === 0).map(({ sessionId }) => ({ sessionId })) });
    }, previousFetch);

    const eligible = await fetchEligibleScheduledTaskTargets('project-1', candidates(1200));

    expect(batchSizes).toEqual([500, 500, 200]);
    expect(eligible.size).toBe(600);
  });

  test('throws on a failed request or a malformed answer instead of returning an empty set', async () => {
    globalThis.fetch = Object.assign(async () => Response.json({ error: 'Rejected' }, { status: 500 }), previousFetch);
    await expect(fetchEligibleScheduledTaskTargets('project-1', candidates(1))).rejects.toThrow();

    globalThis.fetch = Object.assign(async () => Response.json({ nope: true }), previousFetch);
    await expect(fetchEligibleScheduledTaskTargets('project-1', candidates(1))).rejects.toThrow();
  });
});

describe('runScheduledTaskNow', () => {
  const withServer = async (answer: () => Response, run: (seen: LoopbackRequest[]) => Promise<void>) => {
    const seen: LoopbackRequest[] = [];
    const server = await startLoopbackServer((request) => {
      seen.push(request);
      return answer();
    });
    globalThis.fetch = server.fetch;
    try {
      await run(seen);
    } finally {
      globalThis.fetch = previousFetch;
      await server.stop();
    }
  };
  const refusal = (body: { error: string; uncertain?: unknown; waiting?: unknown; busy?: string; settled?: boolean }) => () => Response.json(body, { status: 409 });
  const failure = (confirm?: string) => runScheduledTaskNow('project-1', 'task-1', confirm).then(() => null, (error) => error);

  test('sends no body unless the user confirmed, and then only the token', async () => {
    await withServer(() => Response.json({ sessionId: 'ses_1', directory: '/repo' }), async (seen) => {
      expect(await runScheduledTaskNow('project-1', 'task-1')).toEqual({ sessionId: 'ses_1', directory: '/repo' });
      await runScheduledTaskNow('project-1', 'task-1', 'run-1.digest');
      const path = '/api/projects/project-1/scheduled-tasks/task-1/run';
      expect(seen).toEqual([
        { method: 'POST', path, contentType: null, body: '' },
        { method: 'POST', path, contentType: 'application/json', body: '{"confirmUncertain":"run-1.digest"}' },
      ]);
    });
  });

  test('only a well-formed uncertain answer carries a token', async () => {
    await withServer(refusal({ error: 'Unknown delivery', uncertain: { token: 'run-1.digest' } }), async () => {
      const error = await failure();
      expect(error instanceof ScheduledTaskUncertainError).toBe(true);
      expect(error.token).toBe('run-1.digest');
    });
    for (const uncertain of [true, {}, { token: '' }, { token: 7 }, null]) {
      await withServer(refusal({ error: 'Unknown delivery', uncertain }), async (seen) => {
        const error = await failure();
        expect(error instanceof ScheduledTaskUncertainError).toBe(false);
        expect(error.message).toBe('Unknown delivery');
        expect(seen).toHaveLength(1);
      });
    }
  });

  test('only a well-formed waiting answer names the session', async () => {
    for (const [taskChanged, expected] of [[true, true], [false, false], [undefined, false]] as const) {
      await withServer(refusal({ error: 'Waits', waiting: { sessionId: 'ses_1', taskChanged } }), async (seen) => {
        const error = await failure();
        expect(error instanceof ScheduledTaskWaitingError).toBe(true);
        expect([error.sessionId, error.taskChanged]).toEqual(['ses_1', expected]);
        expect(seen).toHaveLength(1);
      });
    }
    for (const waiting of [true, {}, { sessionId: '' }, { sessionId: 7 }, null]) {
      await withServer(refusal({ error: 'Waits', waiting }), async () => {
        const error = await failure();
        expect(error.constructor).toBe(Error);
        expect(error.message).toBe('Waits');
      });
    }
  });

  test('a busy task, a settled run and any other refusal stay apart', async () => {
    await withServer(refusal({ error: 'Busy', busy: 'queued', uncertain: { token: 'run-1.digest' } }), async () => {
      expect(await failure() instanceof ScheduledTaskBusyError).toBe(true);
    });
    await withServer(refusal({ error: 'Settled', settled: true }), async () => {
      expect(await failure('run-1.digest') instanceof ScheduledTaskSettledError).toBe(true);
    });
    await withServer(refusal({ error: 'Project changed' }), async () => {
      const error = await failure('run-1.digest');
      expect(error.constructor).toBe(Error);
      expect(error.message).toBe('Project changed');
    });
    await withServer(() => Response.json({ error: 'OpenCode is unavailable', uncertain: { token: 'run-1.digest' } }, { status: 503 }), async () => {
      expect((await failure()).constructor).toBe(Error);
    });
  });
});
