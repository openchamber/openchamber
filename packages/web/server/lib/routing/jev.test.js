import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPermissionRequest,
  buildProbeRequest,
  buildRoutingRequest,
  createJevClient,
  isProbeAnswer,
  toGeminiDecisionsRequest,
  toOpenAIDecisionsRequest,
} from './jev.js';
import { classifierEndpoint, resolveClassifier, validatedCopilotAuth } from './classifier.js';
import { buildTurnEndRequest } from '../session-work/questions.js';
import { buildJevAuditRequest } from '../session-goal/audit.js';

const ENDPOINT = { url: 'http://localhost:11434/v1/systemone', model: 'd3:9b', headers: {} };
const ANSWER = { answers: { category: { choice: 'trivial', confidence: 0.9 } } };

// A fetch whose responses the test releases by hand; an abort rejects it the way fetch does.
const pendingFetch = () => {
  const calls = [];
  const fetchImpl = (url, init) => new Promise((resolve, reject) => {
    const call = {
      signal: init.signal,
      respond: () => resolve({ ok: true, status: 200, text: async () => JSON.stringify(ANSWER) }),
    };
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    calls.push(call);
  });
  return { calls, fetchImpl };
};

const client = (fetchImpl) => createJevClient({ fetchImpl, timeoutMs: 4000, lingerMs: 60_000, lingering: new Set() });

afterEach(() => {
  vi.useRealTimers();
});

describe('Copilot classification requests', () => {
  it('uses Copilot only when explicitly selected and keeps it out of fallback destinations', () => {
    const copilot = { token: 'test-token', baseURL: 'https://api.githubcopilot.com' };
    const chosen = resolveClassifier({ selected: 'copilot', copilot, zenPromotionActive: false });
    expect(chosen.effective).toBe('copilot');
    expect(chosen.sources.find((source) => source.id === 'copilot')?.usable).toBe(true);
    expect(resolveClassifier({ selected: null, copilot, zenPromotionActive: false }).effective).toBeNull();
    expect(resolveClassifier({ selected: 'off', copilot, zenPromotionActive: false }).effective).toBeNull();
    expect(resolveClassifier({ selected: 'vercel', copilot, zenPromotionActive: false }).effective).toBeNull();
  });

  it('uses the Copilot public or enterprise default when an older login has no saved endpoint', () => {
    expect(validatedCopilotAuth({ token: 'test-token' })).toEqual({
      token: 'test-token', baseURL: 'https://api.githubcopilot.com',
    });
    expect(validatedCopilotAuth({ token: 'test-token', enterpriseUrl: 'https://ghe.example' })).toEqual({
      token: 'test-token', baseURL: 'https://copilot-api.ghe.example',
    });
    expect(validatedCopilotAuth({ token: 'test-token', baseURL: 'https://account.example/prefix/', enterpriseUrl: 'ghe.example' }))
      .toEqual({ token: 'test-token', baseURL: 'https://account.example/prefix' });
    expect(validatedCopilotAuth({ token: 'test-token', enterpriseUrl: 'https://user:password@ghe.example' })).toBeNull();
    expect(validatedCopilotAuth({ token: 'test-token', enterpriseUrl: 'https://ghe.example/path' })).toBeNull();
  });

  it('refuses credentials with an unsafe endpoint or an invalid authorization header', () => {
    const invalid = [
      { token: 'test-token', baseURL: 'https://user:password@example.com' },
      { token: 'test-token', baseURL: 'https://api.githubcopilot.com?token=secret' },
      { token: 'test-token', baseURL: 'http://remote.example.com' },
      { token: 'test-token\nsecret', baseURL: 'https://api.githubcopilot.com' },
    ];
    for (const copilot of invalid) {
      const state = resolveClassifier({ selected: 'copilot', copilot, zenPromotionActive: false });
      expect(state.effective).toBeNull();
      expect(() => classifierEndpoint('copilot', { copilot })).toThrow('GitHub Copilot credentials are unavailable');
    }
  });

  it('uses the selected account endpoint and native Microsoft model without following redirects', async () => {
    let sent;
    const fetchImpl = async (url, init) => {
      sent = { url, headers: init.headers, redirect: init.redirect, body: JSON.parse(init.body) };
      return Response.json({ answers: { probe: { choice: 'blue', confidence: 0.99 } } });
    };
    const endpoint = classifierEndpoint('copilot', {
      copilot: { token: 'copilot-test-token', baseURL: 'https://api.business.githubcopilot.com' },
    });
    const result = await client(fetchImpl).ask(buildProbeRequest(), endpoint);

    expect(sent.url).toBe('https://api.business.githubcopilot.com/v1/systemone');
    expect(sent.headers.authorization).toBe('Bearer copilot-test-token');
    expect(sent.redirect).toBe('error');
    expect(sent.body).toEqual({ ...buildProbeRequest(), model: 'microsoft-decision-1-1' });
    expect(result.answers.probe).toEqual({ choice: 'blue', confidence: 0.99 });
  });

  it('sends turn-end instructions as strings and preserves boolean criteria', async () => {
    let sent;
    const fetchImpl = async (_url, init) => {
      sent = JSON.parse(init.body);
      return Response.json({ answers: {} });
    };
    const request = buildTurnEndRequest({
      history: [], request: 'ship it', answer: 'Done.', ask: { wrapUp: true, reviewReady: true, recap: true, nextStep: true },
    });
    await client(fetchImpl).ask(request, classifierEndpoint('copilot', {
      copilot: { token: 'copilot-test-token', baseURL: 'https://api.githubcopilot.com' },
    }));

    expect(sent.state).toEqual(request.state);
    expect(sent.questions.report.instructions).toBe(request.questions.report.instructions.join('\n'));
    expect(sent.questions.recap.criteria).toEqual(request.questions.recap.criteria);
  });

  it('keeps transport failures from exposing a Copilot credential', async () => {
    const fetchImpl = async () => { throw new Error('Rejected Authorization: Bearer copilot-test-token'); };
    const endpoint = classifierEndpoint('copilot', {
      copilot: { token: 'copilot-test-token', baseURL: 'https://api.githubcopilot.com' },
    });
    await expect(client(fetchImpl).ask(buildProbeRequest(), endpoint)).rejects.toThrow('Could not reach GitHub Copilot');
  });
});

describe('jev client timeout', () => {
  it('answers the turn as a timeout but lets the first timed-out request finish loading the model', async () => {
    vi.useFakeTimers();
    const { calls, fetchImpl } = pendingFetch();
    const jev = client(fetchImpl);

    const first = jev.ask({}, ENDPOINT);
    const firstFailed = expect(first).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(4000);
    await firstFailed;
    expect(calls[0].signal.aborted).toBe(false);

    // A second turn while the first still loads is aborted at its own timeout.
    const second = jev.ask({}, ENDPOINT);
    const secondFailed = expect(second).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(4000);
    await secondFailed;
    expect(calls[1].signal.aborted).toBe(true);
    expect(calls[0].signal.aborted).toBe(false);

    // Once the load finishes the slot is free, and a warm model answers in time.
    calls[0].respond();
    await vi.advanceTimersByTimeAsync(0);
    const third = jev.ask({}, ENDPOINT);
    calls[2].respond();
    await expect(third).resolves.toMatchObject({ answers: ANSWER.answers });
  });

  it('aborts a lingering request at the cap and frees the endpoint', async () => {
    vi.useFakeTimers();
    const { calls, fetchImpl } = pendingFetch();
    const jev = client(fetchImpl);

    const first = expect(jev.ask({}, ENDPOINT)).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(4000);
    await first;
    await vi.advanceTimersByTimeAsync(56_000);
    expect(calls[0].signal.aborted).toBe(true);

    // The next timed-out request may linger again.
    const next = expect(jev.ask({}, ENDPOINT)).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(4000);
    await next;
    expect(calls[1].signal.aborted).toBe(false);
  });

  it('keeps one lingering request per endpoint, so another endpoint gets its own', async () => {
    vi.useFakeTimers();
    const { calls, fetchImpl } = pendingFetch();
    const jev = client(fetchImpl);

    const a = expect(jev.ask({}, ENDPOINT)).rejects.toMatchObject({ code: 'timeout' });
    const b = expect(jev.ask({}, { ...ENDPOINT, model: 'other' })).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(4000);
    await Promise.all([a, b]);
    expect(calls.map((call) => call.signal.aborted)).toEqual([false, false]);
  });

  it('accepts a response at 330 seconds with a 360-second deadline', async () => {
    vi.useFakeTimers();
    const { calls, fetchImpl } = pendingFetch();
    const pending = client(fetchImpl).ask({}, ENDPOINT, { timeoutMs: 360_000 });
    await vi.advanceTimersByTimeAsync(330_000);
    expect(calls[0].signal.aborted).toBe(false);
    calls[0].respond();
    await expect(pending).resolves.toMatchObject({ answers: ANSWER.answers });
  });

  it('applies a per-call deadline instead of the client default', async () => {
    vi.useFakeTimers();
    const { calls, fetchImpl } = pendingFetch();
    const pending = client(fetchImpl).ask({}, ENDPOINT, { timeoutMs: 30_000 });
    const failed = expect(pending).rejects.toMatchObject({ code: 'timeout', message: expect.stringContaining('30000ms') });
    await vi.advanceTimersByTimeAsync(29_000);
    await vi.advanceTimersByTimeAsync(1_000);
    await failed;
    expect(calls[0].signal.aborted).toBe(true);
  });

  it.each([undefined, 360_000])('aborts the request when the caller cancels with deadline %s', async (timeoutMs) => {
    const { calls, fetchImpl } = pendingFetch();
    const cancel = new AbortController();
    const pending = client(fetchImpl).ask({}, ENDPOINT, { timeoutMs, signal: cancel.signal });
    const failed = expect(pending).rejects.toThrow();
    cancel.abort();
    await failed;
    expect(calls[0].signal.aborted).toBe(true);
  });

  it('reports an HTTP error before the timeout as it is', async () => {
    const fetchImpl = async () => ({ ok: false, status: 401, text: async () => '' });
    await expect(client(fetchImpl).ask({}, ENDPOINT)).rejects.toMatchObject({ status: 401 });
  });
});

describe('Google Decisions requests', () => {
  // Fields Google's reference allows on a question (https://aistudio.google.com/docs/decisions-api).
  const QUESTION_FIELDS = new Set(['type', 'instructions', 'criteria']);

  const expectGoogleRequest = (body) => {
    expect(Object.keys(body).sort()).toEqual(['input', 'questions']);
    expect(body.input).toEqual(expect.any(String));
    for (const question of Object.values(body.questions)) {
      expect(Object.keys(question).every((field) => QUESTION_FIELDS.has(field))).toBe(true);
      expect(question.instructions).toEqual(expect.any(String));
      if (question.type === 'noul' && question.criteria) {
        expect(Object.keys(question.criteria).sort()).toEqual(['false_description', 'true_description']);
      }
    }
  };

  it('sends routing state as JSON text and the choice criteria unchanged', () => {
    const categories = [{ id: 'trivial', description: 'Easy.' }, { id: 'hard', description: 'Hard.' }];
    const history = [{ role: 'user', text: 'earlier' }];
    const request = buildRoutingRequest({ categories, history, request: 'fix it' });
    const body = toGeminiDecisionsRequest(request);
    expectGoogleRequest(body);
    expect(JSON.parse(body.input)).toEqual({ history, request: 'fix it' });
    expect(body.questions.category).toEqual(request.questions.category);
  });

  it('sends the safety net one choice, the kind of action, with routine work listed last', () => {
    const request = buildPermissionRequest({ type: 'bash', metadata: { command: 'rm -rf build' } });
    expect(Object.keys(request.questions)).toEqual(['kind']);
    expect(request.questions.kind.type).toBe('choice');
    expect(Object.keys(request.questions.kind.criteria).slice(-2)).toEqual(['own_pull_request', 'routine']);
    expect(Object.keys(request.questions.kind.criteria)).toHaveLength(15);
    const body = toGeminiDecisionsRequest(request);
    expectGoogleRequest(body);
    expect(JSON.parse(body.input)).toEqual(request.state);
    expect(body.questions).toEqual(request.questions);
  });

  it('joins list instructions a line per item for the session-work and goal checks', () => {
    const turnEnd = buildTurnEndRequest({
      history: [], request: 'ship it', answer: 'Done.', ask: { wrapUp: true, reviewReady: true, recap: true, nextStep: true },
    });
    const work = toGeminiDecisionsRequest(turnEnd);
    expectGoogleRequest(work);
    expect(work.questions.report.instructions).toBe(turnEnd.questions.report.instructions.join('\n'));
    expect(work.questions.report.criteria).toBeUndefined();
    expect(work.questions.recap.criteria).toEqual({
      true_description: turnEnd.questions.recap.criteria.true, false_description: turnEnd.questions.recap.criteria.false,
    });

    const audit = buildJevAuditRequest({ objective: 'Add a test', answer: 'Done: test added.' });
    const goal = toGeminiDecisionsRequest(audit);
    expectGoogleRequest(goal);
    expect(JSON.parse(goal.input)).toEqual(audit.state);
    expect(Object.keys(goal.questions)).toEqual(Object.keys(audit.questions));
  });

  it('keeps the Settings probe a plain choice', () => {
    const body = toGeminiDecisionsRequest(buildProbeRequest());
    expectGoogleRequest(body);
    expect(body.questions.probe).toEqual(buildProbeRequest().questions.probe);
  });

  it('leaves the System One shape for every other endpoint', async () => {
    let sent = null;
    const fetchImpl = async (_url, init) => {
      sent = JSON.parse(init.body);
      return { ok: true, status: 200, text: async () => JSON.stringify(ANSWER) };
    };
    await client(fetchImpl).ask(buildProbeRequest(), ENDPOINT);
    expect(sent).toEqual({ ...buildProbeRequest(), model: ENDPOINT.model });
    await client(fetchImpl).ask(buildProbeRequest(), { ...ENDPOINT, format: 'gemini' });
    expect(sent).toEqual({ ...toGeminiDecisionsRequest(buildProbeRequest()), model: ENDPOINT.model });
  });

  it('keeps a key out of the error when fetch refuses it as a header value', async () => {
    // Node's own fetch rejects the line break before any connection; the URL is never reached.
    const endpoint = { ...classifierEndpoint('gemini', { geminiKey: 'AIza-fake\nsecret' }), url: 'http://127.0.0.1:9/decisions' };
    const failure = await client(fetch).ask(buildProbeRequest(), endpoint).catch((error) => error);
    expect(failure.message).toBe('Could not reach Google Gemini');
    expect(JSON.stringify({ message: failure.message, cause: String(failure.cause) })).not.toContain('secret');
  });
});

describe('OpenAI Decisions requests', () => {
  const DECISIONS_ENDPOINT = classifierEndpoint('custom', {
    customEndpoint: {
      url: 'https://gateway.example.com/v1/decisions',
      model: 'openai/gpt-5-mini',
      key: 'gw-secret',
      format: 'decisions',
    },
  });

  it('sends a /v1/decisions body and decodes the array response for a custom decisions endpoint', async () => {
    let sent = null;
    let headers = null;
    const fetchImpl = async (_url, init) => {
      sent = JSON.parse(init.body);
      headers = init.headers;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          model: 'openai/gpt-5-mini',
          answers: [
            {
              type: 'choice',
              name: 'kind',
              choice: 'discard_uncommitted',
              probabilities: [{ value: 'discard_uncommitted', probability: 0.91 }],
              confidence: 0.91,
            },
          ],
          usage: { input_tokens: 10, output_tokens: 5 },
        }),
      };
    };

    const request = buildPermissionRequest({ type: 'bash', metadata: { command: 'git reset --hard' } });
    const result = await client(fetchImpl).ask(request, DECISIONS_ENDPOINT);

    expect(headers.authorization).toBe('Bearer gw-secret');
    expect(sent).toEqual({
      model: 'openai/gpt-5-mini',
      input: [{ role: 'user', content: [{ type: 'input_json', data: request.state }] }],
      questions: [
        {
          name: 'kind',
          type: 'choice',
          instructions: request.questions.kind.instructions,
          choices: Object.entries(request.questions.kind.criteria).map(([value, description]) => ({ value, description })),
        },
      ],
    });
    expect(result.answers).toEqual({
      kind: { choice: 'discard_uncommitted', confidence: 0.91 },
    });
  });

  it('maps list instructions, predicate criteria, choice descriptions, and JSON vs text states', () => {
    const turnEnd = buildTurnEndRequest({
      history: [], request: 'ship it', answer: 'Done.', ask: { wrapUp: true, reviewReady: true, recap: true, nextStep: true },
    });
    const work = toOpenAIDecisionsRequest(turnEnd);
    expect(work.input).toEqual([{ role: 'user', content: [{ type: 'input_json', data: turnEnd.state }] }]);
    const byName = Object.fromEntries(work.questions.map((question) => [question.name, question]));
    expect(byName.report).toEqual({
      name: 'report',
      type: 'predicate',
      instructions: turnEnd.questions.report.instructions.join('\n'),
    });
    expect(byName.recap).toEqual({
      name: 'recap',
      type: 'predicate',
      instructions: `${turnEnd.questions.recap.instructions.join('\n')}\n\nTrue means: ${turnEnd.questions.recap.criteria.true}\nFalse means: ${turnEnd.questions.recap.criteria.false}`,
    });

    const audit = buildJevAuditRequest({ objective: 'Add a test', answer: 'Done.' });
    const goal = toOpenAIDecisionsRequest(audit);
    expect(goal.questions.map((q) => q.name)).toEqual(Object.keys(audit.questions));
    expect(goal.questions.every((q) => q.type === 'predicate' && q.instructions.includes('True means:'))).toBe(true);

    const textState = toOpenAIDecisionsRequest({
      state: 'plain text',
      questions: {
        pick: { type: 'choice', instructions: 'Pick one.', criteria: { a: 'Alpha', b: null } },
      },
    });
    expect(textState.input).toEqual([{ role: 'user', content: [{ type: 'input_text', text: JSON.stringify('plain text') }] }]);
    expect(textState.questions).toEqual([{
      name: 'pick',
      type: 'choice',
      instructions: 'Pick one.',
      choices: [{ value: 'a', description: 'Alpha' }, { value: 'b' }],
    }]);

    const arrayOfObjects = toOpenAIDecisionsRequest({ state: [{ role: 'user', text: 'hi' }], questions: {} });
    expect(arrayOfObjects.input).toEqual([{ role: 'user', content: [{ type: 'input_json', data: [{ role: 'user', text: 'hi' }] }] }]);
  });

  it('fails like System One when an answer is missing or the body is not a Decisions array', async () => {
    const missing = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ model: 'm', answers: [{ type: 'predicate', name: 'ask', probability: 0.2 }] }),
    });
    await expect(client(missing).ask(buildPermissionRequest({ type: 'bash' }), DECISIONS_ENDPOINT))
      .rejects.toThrow('Jev response has no answers');

    const systemOneBody = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ answers: { probe: { choice: 'blue', confidence: 0.9 } } }),
    });
    await expect(client(systemOneBody).ask(buildProbeRequest(), DECISIONS_ENDPOINT))
      .rejects.toThrow('Jev response has no answers');
  });

  it('decodes refusal answers without crashing and lets probe checks reject them', async () => {
    const refused = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        model: 'm',
        answers: [{ type: 'refusal', name: 'probe', message: 'blocked' }],
      }),
    });
    const { answers } = await client(refused).ask(buildProbeRequest(), DECISIONS_ENDPOINT);
    expect(answers.probe).toEqual({ refusal: true, message: 'blocked' });
    expect(isProbeAnswer(answers.probe)).toBe(false);
  });

  it('does not mask fetch errors for decisions endpoints', async () => {
    const failing = async () => { throw new Error('ECONNREFUSED gateway'); };
    await expect(client(failing).ask(buildProbeRequest(), DECISIONS_ENDPOINT)).rejects.toThrow('ECONNREFUSED gateway');
  });
});
