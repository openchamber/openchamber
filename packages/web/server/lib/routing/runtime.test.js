import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachmentHint, createRoutingRuntime, readOpenCodeKeys, requestTextOf, routingRequestTextOf } from './runtime.js';
import { resolveEffectiveConfig } from './store.js';
import { excerptHead, excerptHeadTail, turnsToHistory } from './history.js';
import { buildProbeRequest, createJevClient, decidePermission, decideRouting } from './jev.js';
import { classifierEndpoint, parseCustomEndpointUrl, resolveClassifier } from './classifier.js';
import { readOpenAIDecisionsCredential } from './openai-decisions.js';
import { buildTurnEndRequest } from '../session-work/questions.js';

const AUTO = { providerID: 'openchamber', id: 'auto' };
const FALLBACK = { model: { providerID: 'anthropic', modelID: 'claude-sonnet-5' }, variant: 'medium' };

const readyConfig = () => {
  const config = resolveEffectiveConfig(null);
  config.enabled = true;
  config.fallback = FALLBACK;
  config.safetyNet = { enabled: true, threshold: 0.6 };
  config.categories = config.categories.map((c) => (c.id === 'hard'
    ? { ...c, model: { providerID: 'openai', modelID: 'gpt-6-astra' }, variant: 'high', agent: 'plan' }
    : c));
  return config;
};

const makeRuntime = ({
  config = readyConfig(), token = 'key', classifierSource = null, customEndpoint = null, geminiKey = null, providerKeys = {}, zenPromotionActive = true,
  enterprise = false, pinned = null, catalog = [], answers, askError, lastAnswer = null, configEntries = [], nowMs = 1_000_000_000,
  warmSessions = [], readOpenAI = async () => ({ status: 'api_key_required' }), classifierFetch, readSessionHistory,
  readProviderKeys = () => ({ zenKey: null, openrouterKey: null, vercelKey: null, geminiKey: null, ...providerKeys }),
  // The agent OpenCode holds per session; tests switch it the way a send does.
  sessionAgents = {},
} = {}) => {
  const events = [];
  const store = {
    readConfig: vi.fn(async () => config),
    writeConfig: vi.fn(async (next) => next),
    readToken: vi.fn(async () => token),
    writeToken: vi.fn(async () => undefined),
    clearToken: vi.fn(async () => undefined),
    readClassifierSource: vi.fn(async () => classifierSource),
    writeClassifierSource: vi.fn(async () => undefined),
    readCustomEndpoint: vi.fn(async () => customEndpoint),
    writeCustomEndpoint: vi.fn(async () => undefined),
    clearCustomEndpoint: vi.fn(async () => undefined),
    readGeminiKey: vi.fn(async () => geminiKey),
    writeGeminiKey: vi.fn(async () => undefined),
    clearGeminiKey: vi.fn(async () => undefined),
    readClassifierSelection: async () => ({ source: await store.readClassifierSource(), endpoint: await store.readCustomEndpoint() }),
  };
  const jev = classifierFetch ? createJevClient({ fetchImpl: classifierFetch }) : {
    ask: vi.fn(async () => { if (askError) throw askError; return { answers, ms: 12 }; }),
  };
  const readConfigEntries = vi.fn(async () => {
    if (configEntries instanceof Error) throw configEntries;
    return configEntries;
  });
  const runtime = createRoutingRuntime({
    dataDir: '/unused',
    buildOpenCodeUrl: () => 'http://127.0.0.1:1/',
    getOpenCodeAuthHeaders: () => ({}),
    broadcastGlobalUiEvent: (event) => events.push(event),
    store,
    jev,
    readProviderKeys,
    readOpenAI,
    zenPromotionActive,
    enterpriseMode: typeof enterprise === 'function' ? enterprise : () => enterprise,
    readPinnedEndpoint: typeof pinned === 'function' ? pinned : () => pinned,
    listCatalogModels: async () => {
      if (catalog instanceof Error) throw catalog;
      return catalog;
    },
    readSessionHistory: readSessionHistory ?? (async () => ({ history: [], lastAnswer })),
    readConfigEntries,
    readSessionAgent: async ({ sessionId }) => {
      if (sessionAgents.unreadable) throw new Error('OpenCode down');
      return sessionAgents[sessionId] ?? null;
    },
    isSessionWarm: (sessionId) => warmSessions.includes(sessionId),
    now: typeof nowMs === 'function' ? nowMs : () => nowMs,
  });
  return { runtime, store, jev, events, readConfigEntries };
};

describe('OpenAI Decisions credential', () => {
  const direct = {
    id: 'openai', activation: 'auto', package: '@opencode/ai/providers/openai/responses',
    settings: { baseURL: 'https://api.openai.com/v1' },
  };
  const resolve = (options = {}) => readOpenAIDecisionsCredential({
    readStored: async () => ({ type: 'api', key: 'fictional-active-key' }),
    readProviderContext: async () => ({
      provider: direct,
      config: [{ type: 'directory', path: '/project' }, { type: 'document', info: {} }],
    }),
    ...options,
  });

  it('uses the active API key only with the native direct provider and no override', async () => {
    await expect(resolve()).resolves.toEqual({ status: 'ready', key: 'fictional-active-key' });
    const ambiguous = [
      { provider: { ...direct, settings: { baseURL: 'https://gateway.example/v1' } } },
      { provider: { ...direct, package: '@opencode/ai/providers/openai-compatible' } },
      { provider: { ...direct, canonical: 'other' } },
      { provider: { ...direct, integrationID: 'elsewhere' } },
      { config: [{ type: 'document', info: { providers: { openai: { models: { example: { settings: { baseURL: 'https://gateway.example/v1' } } } } } } }] },
    ];
    for (const override of ambiguous) {
      await expect(resolve({
        readProviderContext: async () => ({ provider: direct, config: [], ...override }),
      })).resolves.toEqual({ status: 'api_key_required' });
    }
  });

  it('distinguishes OAuth, ambiguous key metadata, malformed keys and an unavailable credential read', async () => {
    for (const stored of [
      null, { type: 'oauth', access: 'fictional-oauth-token' },
      { type: 'api', key: 'contains\nlinebreak' },
      { type: 'api', key: 'fictional-ambiguous-key', metadata: { endpoint: 'https://gateway.example' } },
    ]) {
      const readProviderContext = vi.fn();
      await expect(resolve({ readStored: async () => stored, readProviderContext })).resolves.toEqual({ status: 'api_key_required' });
    expect(readProviderContext).not.toHaveBeenCalled();
    }
    const readStored = async () => { throw new Error('private upstream credentials error'); };
    await expect(resolve({ readStored })).resolves.toEqual({ status: 'credential_unavailable' });
    await expect(resolve({ readProviderContext: async () => null })).resolves.toEqual({ status: 'credential_unavailable' });
    await expect(resolve({ envKey: ' fictional-explicit-key ', readStored })).resolves.toEqual({ status: 'ready', key: 'fictional-explicit-key' });
  });

  it('accepts only absent or canonical environment base URLs without contacting OpenCode', async () => {
    const readStored = vi.fn();
    const readProviderContext = vi.fn();
    const envKey = 'fictional-explicit-key';
    for (const envBaseURL of [undefined, '', 'https://api.openai.com/v1', 'https://api.openai.com/v1/']) {
      await expect(resolve({ envKey, envBaseURL, readStored, readProviderContext })).resolves.toEqual({ status: 'ready', key: envKey });
    }
    for (const envBaseURL of ['http://api.openai.com/v1', 'https://gateway.invalid/v1', 'https://api.openai.com/v1?account=fictional']) {
      await expect(resolve({ envKey, envBaseURL, readStored, readProviderContext })).resolves.toEqual({ status: 'api_key_required' });
    }
    expect(readStored).not.toHaveBeenCalled();
    expect(readProviderContext).not.toHaveBeenCalled();
  });
});

describe('OpenAI Decisions runtime', () => {
  const source = 'openai-decisions';
  const key = 'fictional-openai-test-credential';
  const credential = async () => ({ status: 'ready', key });
  const choice = (name, value, confidence = 0.95) => ({ name, type: 'choice', choice: value, confidence });
  const reply = (...answers) => Response.json({ answers });
  const permission = { id: 'id', sessionID: 's1', action: 'read', resources: ['guide.txt'], metadata: { opaque: key } };

  it('advertises a candidate without enabling it by default or changing the legacy wire contract', async () => {
    const off = makeRuntime({ token: null, readOpenAI: credential });
    const state = await off.runtime.describe();
    expect(state).toMatchObject({ autoReady: false, jevSource: 'zen-free', openaiDecisionsStatus: 'ready', classification: { selected: 'off', effective: null } });
    expect(state.classification.sources).toContainEqual({ id: source, usable: true });
    expect(JSON.stringify(state)).not.toContain(key);
    const selected = makeRuntime({ classifierSource: source, readOpenAI: credential, token: null });
    expect(await selected.runtime.describe()).toMatchObject({
      autoReady: true, safetyNetAvailable: false, classifier: null, jevSource: 'zen-free', classification: { selected: source, effective: source },
    });
    expect(resolveClassifier({
      selected: 'zen-key', openaiKey: key, zenPromotionActive: true,
    }).effective).toBe(null);
  });

  it('keeps the saved pick on credential loss and tests the actual fallback provider', async () => {
    const readOpenAI = vi.fn(credential);
    const { runtime, store } = makeRuntime({
      classifierSource: source, readOpenAI,
      answers: { probe: { choice: 'blue', confidence: 0.9 }, category: { choice: 'hard', confidence: 0.9 } },
    });
    expect(await runtime.testClassifier()).toMatchObject({ source, ok: true, model: 'gpt-6-luna' });
    readOpenAI.mockResolvedValueOnce({ status: 'credential_unavailable' });
    expect(await runtime.describe()).toMatchObject({
      openaiDecisionsStatus: 'credential_unavailable',
      autoReady: true,
      safetyNetAvailable: false,
      classification: { selected: source, effective: 'typesafe' },
    });
    readOpenAI.mockResolvedValue({ status: 'api_key_required' });
    expect(await runtime.testClassifier()).toMatchObject({ source: 'typesafe', ok: true });
    const routed = await runtime.resolveAutoSelection({
      sessionId: 'auto', model: AUTO, directory: '/demo', requestText: 'Classify this synthetic prompt.',
    });
    expect(routed.decision).toMatchObject({ reason: 'routed', modelID: 'gpt-6-astra' });
    expect(store.writeClassifierSource).not.toHaveBeenCalled();
  });

  it.each(['ready', 'api_key_required', 'credential_unavailable'])('leaves all permissions manual when OpenAI is selected: %s', async (status) => {
    const edit = { ...permission, action: 'edit', metadata: { note: 'synthetic edit details' } };
    const classifierFetch = vi.fn(async () => Response.json({ answers: {
      ask: { noul: 0.01 }, kind: { choice: 'read_only' },
    } }));
    const readOpenAI = vi.fn(async () => status === 'ready' ? { status, key } : { status });
    const { runtime, store, events } = makeRuntime({ classifierSource: 'typesafe', readOpenAI, classifierFetch });
    expect(await runtime.evaluatePermission(edit, '/demo')).toMatchObject({ action: 'accept' });
    store.readClassifierSource.mockResolvedValue(source);
    await runtime.setClassifierSource(source);
    expect(events).toContainEqual(expect.objectContaining({
      type: 'openchamber:routing.updated',
      properties: expect.objectContaining({ autoReady: true, jevAvailable: true, safetyNetAvailable: false }),
    }));
    classifierFetch.mockClear();
    readOpenAI.mockClear();

    await expect(runtime.evaluatePermission(edit, '/demo')).resolves.toMatchObject({ action: 'hold' });
    await expect(runtime.evaluatePermission({ ...permission, id: 'read' }, '/demo')).resolves.toMatchObject({ action: 'hold' });
    expect(classifierFetch).not.toHaveBeenCalled();
    expect(readOpenAI).not.toHaveBeenCalled();
    store.readClassifierSource.mockResolvedValue('typesafe');
    expect(await runtime.describe()).toMatchObject({ safetyNetAvailable: true });
    await expect(runtime.evaluatePermission({ ...permission, id: 'read' }, '/demo')).resolves.toMatchObject({ action: 'accept' });
    expect(classifierFetch).toHaveBeenCalledOnce();
  });

  it('uses the real confidence and falls back to the model without another classifier on refusal', async () => {
    const classifierFetch = vi.fn()
      .mockResolvedValueOnce(reply(choice('category', 'hard', 0.51)))
      .mockResolvedValueOnce(reply(choice('category', 'hard', 0.9)))
      .mockResolvedValueOnce(reply({ type: 'refusal', name: 'category' }));
    const { runtime } = makeRuntime({ classifierSource: source, readOpenAI: credential, classifierFetch });
    const route = (sessionId) => runtime.resolveAutoSelection({ sessionId, model: AUTO, directory: '/demo', requestText: 'Classify this synthetic prompt.' });
    expect((await route('low')).decision).toMatchObject({ reason: 'low-confidence', confidence: 0.51, modelID: FALLBACK.model.modelID });
    expect((await route('routed')).decision).toMatchObject({ reason: 'routed', confidence: 0.9, modelID: 'gpt-6-astra' });
    expect((await route('refused')).decision).toMatchObject({ reason: 'error', modelID: FALLBACK.model.modelID });
    expect(classifierFetch.mock.calls.map(([url]) => url)).toEqual(Array(3).fill('https://api.openai.com/v1/decisions'));
  });

  it.each(['refusal', 'incomplete', 'invalid', 'timeout'])('falls back in Auto on %s', async (failure) => {
    vi.useFakeTimers();
    try {
      const classifierFetch = vi.fn(async (_url, { body, signal }) => {
        const first = JSON.parse(body).questions[0].name;
        if (failure === 'timeout') {
          return new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
          });
        }
        switch (failure) {
          case 'refusal': return reply({ name: first, type: 'refusal' });
          case 'incomplete': return reply();
          default: return reply(choice('category', 'hard', 1.01));
        }
      });
      const { runtime } = makeRuntime({ classifierSource: source, readOpenAI: credential, classifierFetch });
      const routed = runtime.resolveAutoSelection({
        sessionId: 'auto', model: AUTO, directory: '/demo', requestText: 'Classify this synthetic prompt.',
      });
      await vi.advanceTimersByTimeAsync(4000);
      expect((await routed).decision).toMatchObject({ reason: 'error', modelID: FALLBACK.model.modelID, variant: 'medium' });
      expect(classifierFetch.mock.calls.map(([url]) => url)).toEqual(['https://api.openai.com/v1/decisions']);
      if (failure === 'timeout') {
        expect(classifierFetch.mock.calls.every(([, { signal }]) => signal.aborted)).toBe(true);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([false, true])('looks up saved-key context once per Auto send with enterprise enabled at dispatch: %s', async (lockAtDispatch) => {
    let enterprise = false;
    const readProviderContext = vi.fn(async () => ({
      provider: {
        id: 'openai', activation: 'auto', package: '@opencode/ai/providers/openai/responses',
        settings: { baseURL: 'https://api.openai.com/v1' },
      },
      config: [],
    }));
    const classifierFetch = vi.fn(async () => reply({ type: 'refusal', name: 'category' }));
    const { runtime } = makeRuntime({
      classifierSource: source,
      classifierFetch,
      enterprise: () => enterprise,
      readOpenAI: (directory) => readOpenAIDecisionsCredential({
        readStored: async () => ({ type: 'api', key }),
        readProviderContext: () => readProviderContext(directory),
      }),
      readSessionHistory: async () => {
        enterprise = lockAtDispatch;
        return { history: [], lastAnswer: null };
      },
    });
    const routed = await runtime.resolveAutoSelection({
      sessionId: 'auto', model: AUTO, directory: '/demo', requestText: 'Classify this synthetic prompt.',
    });

    expect(readProviderContext).toHaveBeenCalledExactlyOnceWith('/demo');
    expect(classifierFetch.mock.calls.map(([url]) => url)).toEqual(lockAtDispatch ? [] : ['https://api.openai.com/v1/decisions']);
    expect(routed.decision).toMatchObject({ reason: 'error', modelID: FALLBACK.model.modelID, variant: 'medium' });
  });

  it('does not dispatch to OpenAI when classification is turned off while Auto reads history', async () => {
    const classifierFetch = vi.fn(async () => reply(choice('category', 'hard')));
    const { runtime, store } = makeRuntime({
      classifierSource: source,
      classifierFetch,
      readOpenAI: credential,
      readSessionHistory: async () => {
        store.readClassifierSource.mockResolvedValue('off');
        return { history: [], lastAnswer: null };
      },
    });
    const routed = await runtime.resolveAutoSelection({
      sessionId: 'auto', model: AUTO, directory: '/demo', requestText: 'Classify this synthetic prompt.',
    });

    expect(classifierFetch).not.toHaveBeenCalled();
    expect(routed.decision).toMatchObject({ reason: 'error', modelID: FALLBACK.model.modelID, variant: 'medium' });
  });

  it('uses the fallback model without dispatching when Settings turns classification off during Auto access resolution', async () => {
    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const keys = { zenKey: null, openrouterKey: null, vercelKey: null, geminiKey: null };
    const readProviderKeys = vi.fn(async () => keys);
    const classifierFetch = vi.fn(async () => Response.json({ answers: { category: { choice: 'hard', confidence: 0.95 } } }));
    const { runtime, store } = makeRuntime({
      classifierSource: 'typesafe',
      classifierFetch,
      readProviderKeys,
      readSessionHistory: async () => {
        readProviderKeys.mockImplementationOnce(() => {
          started.resolve();
          return resume.promise;
        });
        return { history: [], lastAnswer: null };
      },
    });
    store.writeClassifierSource.mockImplementation(async (saved) => {
      store.readClassifierSource.mockResolvedValue(saved);
    });

    const pending = runtime.resolveAutoSelection({
      sessionId: 'auto', model: AUTO, directory: '/demo', requestText: 'Classify this synthetic prompt.',
    });
    await started.promise;
    await expect(runtime.setClassifierSource('off')).resolves.toMatchObject({ classification: { selected: 'off' } });
    resume.resolve(keys);

    const routed = await pending;
    expect(classifierFetch).not.toHaveBeenCalled();
    expect(routed.decision).toMatchObject({ reason: 'error', modelID: FALLBACK.model.modelID, variant: 'medium' });
  });

  it('dispatches Auto to the provider selected before access is resolved again', async () => {
    const classifierFetch = vi.fn(async () => reply(choice('category', 'hard')));
    const readOpenAI = vi.fn(credential);
    const { runtime, store } = makeRuntime({
      classifierSource: 'typesafe',
      classifierFetch,
      readOpenAI,
      readSessionHistory: async () => {
        store.readClassifierSource.mockResolvedValue(source);
        return { history: [], lastAnswer: null };
      },
    });

    const routed = await runtime.resolveAutoSelection({
      sessionId: 'auto', model: AUTO, directory: '/demo', requestText: 'Classify this synthetic prompt.',
    });

    expect(classifierFetch.mock.calls.map(([url]) => url)).toEqual(['https://api.openai.com/v1/decisions']);
    expect(readOpenAI).toHaveBeenCalledExactlyOnceWith('/demo');
    expect(routed.decision).toMatchObject({ reason: 'routed', modelID: 'gpt-6-astra', variant: 'high' });
  });

  it('does not send a turn-end request through an OpenAI endpoint resolved before classification was turned off', async () => {
    const classifierFetch = vi.fn(async () => reply({ name: 'recap', type: 'predicate', probability: 0.2 }));
    const { runtime, store, jev } = makeRuntime({ classifierSource: source, readOpenAI: credential, classifierFetch });
    const endpoint = await runtime.classifierEndpoint('/demo');
    expect(endpoint).toMatchObject({ format: source });

    store.readClassifierSource.mockResolvedValue('off');
    await runtime.setClassifierSource('off');
    const request = buildTurnEndRequest({
      history: [], request: 'Write a note.', answer: 'The note is ready.',
      ask: { wrapUp: false, reviewReady: false, recap: true, nextStep: false },
    });

    await expect(jev.ask(request, endpoint)).rejects.toThrow('OpenAI Decisions is no longer selected');
    expect(classifierFetch).not.toHaveBeenCalled();
  });

  it('discards a pending Safety Net approval after switching to OpenAI', async () => {
    const started = Promise.withResolvers();
    const response = Promise.withResolvers();
    const accepted = () => Response.json({ answers: { ask: { noul: 0.01 }, kind: { choice: 'read_only' } } });
    const classifierFetch = vi.fn(async () => accepted()).mockImplementationOnce(() => {
      started.resolve();
      return response.promise;
    });
    const { runtime, store } = makeRuntime({ classifierSource: 'typesafe', readOpenAI: credential, classifierFetch });
    const pending = runtime.evaluatePermission(permission, '/demo');
    await started.promise;

    store.readClassifierSource.mockResolvedValue(source);
    await runtime.setClassifierSource(source);
    response.resolve(accepted());

    await expect(pending).resolves.toEqual({ action: 'hold', unavailable: true });
    store.readClassifierSource.mockResolvedValue('typesafe');
    await runtime.setClassifierSource('typesafe');
    await expect(runtime.evaluatePermission(permission, '/demo')).resolves.toMatchObject({ action: 'accept' });
    expect(classifierFetch).toHaveBeenCalledTimes(2);
  });

  it('holds a cached Safety Net approval if OpenAI is selected while resolving access', async () => {
    const { runtime, store, jev } = makeRuntime({
      classifierSource: 'typesafe',
      readOpenAI: credential,
      answers: { ask: { noul: 0.01 }, kind: { choice: 'read_only' } },
    });
    expect(await runtime.evaluatePermission(permission, '/demo')).toMatchObject({ action: 'accept' });

    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    store.readCustomEndpoint.mockImplementationOnce(() => {
      started.resolve();
      return resume.promise;
    });
    const pending = runtime.evaluatePermission(permission, '/demo');
    await started.promise;
    store.readClassifierSource.mockResolvedValue(source);
    await runtime.setClassifierSource(source);
    resume.resolve(null);

    await expect(pending).resolves.toEqual({ action: 'hold', unavailable: true });
    expect(jev.ask).toHaveBeenCalledOnce();
  });

  it.each(['openai-decisions', 'off'])('keeps a permission local when Settings switches to %s while resolving Safety Net access', async (nextSource) => {
    const classifierFetch = vi.fn(async () => Response.json({
      answers: { ask: { noul: 0.01 }, kind: { choice: 'read_only' } },
    }));
    const { runtime, store } = makeRuntime({ classifierSource: 'typesafe', readOpenAI: credential, classifierFetch });
    store.writeClassifierSource.mockImplementation(async (saved) => {
      store.readClassifierSource.mockResolvedValue(saved);
    });
    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    store.readCustomEndpoint.mockImplementationOnce(() => {
      started.resolve();
      return resume.promise;
    });

    const pending = runtime.evaluatePermission(permission, '/demo');
    await started.promise;
    await expect(runtime.setClassifierSource(nextSource)).resolves.toMatchObject({
      safetyNetAvailable: false, classification: { selected: nextSource },
    });
    resume.resolve(null);

    await expect(pending).resolves.toEqual({ action: 'hold', unavailable: true });
    expect(classifierFetch).not.toHaveBeenCalled();
  });
});

describe('requestTextOf', () => {
  it('reads the prompt text a v2 send carries', () => {
    expect(requestTextOf({ text: '  fix the typo in README  ', files: [{ uri: 'data:...' }] })).toBe('fix the typo in README');
  });
  it('renders a v2 command body (`name` plus `text`) as the slash command', () => {
    expect(requestTextOf({ name: 'review', text: ' src ' })).toBe('/review src');
  });
  it('keeps the command name when it has no arguments', () => {
    expect(requestTextOf({ name: 'review', text: '' })).toBe('/review');
    expect(requestTextOf({ name: 'review' })).toBe('/review');
  });
});

describe('requestTextOf a form reply', () => {
  it('is the values the user filled in', () => {
    expect(requestTextOf({ answer: { q1: 'refactor the parser', q2: ['tests', 'docs'], q3: true } })).toBe('refactor the parser\ntests\ndocs\ntrue');
  });
});

describe('attachmentHint', () => {
  it('describes a pasted image from its data URL and names it', () => {
    expect(attachmentHint({ text: "what's wrong?", files: [{ uri: 'data:image/png;base64,iVBORw0KGgo=', name: 'screenshot.png' }] }))
      .toBe('\n\n[The user attached an image: screenshot.png]');
  });
  it('counts several images and lists at most three names', () => {
    const files = ['a.png', 'b.jpg', 'c.webp', 'd.gif'].map((name) => ({ uri: 'data:image/png;base64,AAAA', name }));
    expect(attachmentHint({ text: 'compare these', files })).toBe(
      '\n\n[The user attached 4 images: a.png, b.jpg, c.webp]',
    );
  });
  it('recognizes a non-data URI by its image extension', () => {
    expect(attachmentHint({ text: 'look', files: [{ uri: 'file:///repo/shots/FIGURE-1.PNG', name: 'FIGURE-1.PNG' }] }))
      .toBe('\n\n[The user attached an image: FIGURE-1.PNG]');
  });
  it('stays silent without images, without files, or for non-image attachments', () => {
    expect(attachmentHint({ text: 'read the log', files: [{ uri: 'file:///repo/notes.txt', name: 'notes.txt' }] })).toBe('');
    expect(attachmentHint({ text: 'sign this', files: [{ uri: 'data:application/pdf;base64,JVBERi0=', name: 'contract.pdf' }] })).toBe('');
    expect(attachmentHint({ text: 'no files here' })).toBe('');
    expect(attachmentHint({ text: '' })).toBe('');
  });
  it('survives a malformed files value', () => {
    expect(attachmentHint({ text: 'hi', files: 'nope' })).toBe('');
    expect(attachmentHint({ text: 'hi', files: [{ uri: 42, name: null }] })).toBe('');
  });
});

describe('routingRequestTextOf', () => {
  it('appends the attachment fact to the words being classified', () => {
    const body = { text: "what's wrong?", files: [{ uri: 'data:image/png;base64,iVBORw0KGgo=', name: 'screenshot.png' }] };
    expect(routingRequestTextOf(body)).toBe("what's wrong?\n\n[The user attached an image: screenshot.png]");
  });
  it('is byte-identical to requestTextOf when nothing image-shaped is attached', () => {
    const body = { text: 'fix the typo in README', files: [{ uri: 'file:///repo/notes.txt', name: 'notes.txt' }] };
    expect(routingRequestTextOf(body)).toBe(requestTextOf(body));
  });
  it('keeps the slash-command form for a command body with an image', () => {
    const body = { name: 'review', text: ' src ', files: [{ uri: 'data:image/jpeg;base64,/9j/', name: 'shot.jpg' }] };
    expect(routingRequestTextOf(body)).toBe('/review src\n\n[The user attached an image: shot.jpg]');
  });
});

describe('history excerpts', () => {
  it('keeps the head of a user message and head plus tail of an answer', () => {
    const long = 'a'.repeat(1000);
    expect(excerptHead(long, 600)).toBe(`${'a'.repeat(600)} […]`);
    expect(excerptHeadTail(`${'h'.repeat(400)}${'m'.repeat(400)}${'t'.repeat(400)}`, 300, 300)).toBe(`${'h'.repeat(300)} […] ${'t'.repeat(300)}`);
    expect(excerptHead('short', 600)).toBe('short');
  });
  it('flattens the last three turns oldest first', () => {
    const turns = [1, 2, 3, 4].map((n) => ({ user: { text: `u${n}` }, assistant: { text: `a${n}` } }));
    expect(turnsToHistory(turns)).toEqual([
      { role: 'user', text: 'u2' }, { role: 'assistant', text: 'a2' },
      { role: 'user', text: 'u3' }, { role: 'assistant', text: 'a3' },
      { role: 'user', text: 'u4' }, { role: 'assistant', text: 'a4' },
    ]);
  });
});

describe('decisions', () => {
  const categories = readyConfig().categories;
  it('routes a confident known category and falls back otherwise', () => {
    expect(decideRouting({ choice: 'hard', confidence: 0.9 }, { categories, minConfidence: 0.6 }).reason).toBe('routed');
    expect(decideRouting({ choice: 'hard', confidence: 0.4 }, { categories, minConfidence: 0.6 })).toMatchObject({ category: null, reason: 'low-confidence' });
    expect(decideRouting({ choice: 'nope', confidence: 0.99 }, { categories, minConfidence: 0.6 })).toMatchObject({ category: null, reason: 'unknown-category' });
  });
  it('holds a permission at or above the threshold', () => {
    expect(decidePermission({ ask: { noul: 0.61 }, kind: { choice: 'git_history' } }, { threshold: 0.6 })).toEqual({ hold: true, score: 0.61, kind: 'git_history' });
    expect(decidePermission({ ask: { noul: 0.2 }, kind: { choice: 'read_only' } }, { threshold: 0.6 }).hold).toBe(false);
    expect(() => decidePermission({}, { threshold: 0.6 })).toThrow(/ask score/);
  });
});

describe('resolveAutoSelection', () => {
  const send = (extra = {}) => ({ sessionId: 's1', model: AUTO, requestText: 'find the root cause', ...extra });

  it('leaves a real model untouched and does not consult Jev', async () => {
    const { runtime, jev } = makeRuntime({ answers: {} });
    expect(await runtime.resolveAutoSelection(send({ model: { providerID: 'anthropic', id: 'claude-opus-5' } }))).toBeNull();
    expect(jev.ask).not.toHaveBeenCalled();
  });

  it('answers with the routed category model, variant and agent', async () => {
    const { runtime, events } = makeRuntime({ answers: { category: { choice: 'hard', confidence: 0.97 } } });
    const resolved = await runtime.resolveAutoSelection(send({ agent: 'build' }));
    expect(resolved.model).toEqual({ providerID: 'openai', id: 'gpt-6-astra', variant: 'high' });
    expect(resolved.agent).toBe('plan');
    expect(resolved.decision).toMatchObject({ category: 'hard', reason: 'routed', confidence: 0.97 });
    expect(events.at(-1)).toMatchObject({ type: 'openchamber:routing.decision', properties: { sessionId: 's1', category: 'hard' } });
  });

  it('asks with the instructions as one string, the form the Test probe uses and Kev accepts (#4175)', async () => {
    const { runtime, jev } = makeRuntime({ answers: { category: { choice: 'hard', confidence: 0.97 } } });
    await runtime.resolveAutoSelection(send());
    await runtime.testClassifier();
    const [routing, probe] = jev.ask.mock.calls.map(([request]) => request);
    expect(routing.questions.category.instructions).toEqual(expect.any(String));
    expect(routing.questions.category.instructions).toContain('The thing to classify is `request`');
    expect(probe.questions.probe.instructions).toEqual(expect.any(String));
  });

  it('uses the fallback pair and keeps the composer agent when the category has no model', async () => {
    const { runtime } = makeRuntime({ answers: { category: { choice: 'trivial', confidence: 0.99 } } });
    const resolved = await runtime.resolveAutoSelection(send({ agent: 'build', requestText: 'fix typo' }));
    expect(resolved.model).toEqual({ providerID: 'anthropic', id: 'claude-sonnet-5', variant: 'medium' });
    expect(resolved.agent).toBe('build');
  });

  it('falls back on low confidence and on a Jev failure, and records why', async () => {
    const low = makeRuntime({ answers: { category: { choice: 'hard', confidence: 0.3 } } });
    const lowResolved = await low.runtime.resolveAutoSelection(send());
    expect(lowResolved.decision.reason).toBe('low-confidence');
    expect(lowResolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });

    const failing = makeRuntime({ askError: Object.assign(new Error('Jev responded 401'), { status: 401 }) });
    const resolved = await failing.runtime.resolveAutoSelection(send());
    expect(resolved.decision).toMatchObject({ reason: 'error', error: 'Jev responded 401' });
    expect(resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
  });

  it('falls back without asking Jev while Auto is not ready, and refuses without a fallback', async () => {
    const config = readyConfig();
    config.enabled = false;
    const notReady = makeRuntime({ config, answers: {} });
    const resolved = await notReady.runtime.resolveAutoSelection(send());
    expect(resolved.decision.reason).toBe('not-ready');
    expect(resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
    expect(notReady.jev.ask).not.toHaveBeenCalled();

    const noFallback = makeRuntime({ config: { ...readyConfig(), fallback: null }, answers: {} });
    await expect(noFallback.runtime.resolveAutoSelection(send())).rejects.toMatchObject({ status: 400 });
  });

  it('drops a saved variant the model does not list, such as a list position saved before #4133', async () => {
    const config = readyConfig();
    config.fallback = { model: FALLBACK.model, variant: '2' };
    const catalog = [{ providerID: 'anthropic', modelID: 'claude-sonnet-5', variants: [{ id: 'low' }, { id: 'high' }] }];
    const { runtime, events } = makeRuntime({ config, catalog, answers: { category: { choice: 'trivial', confidence: 0.99 } } });
    const resolved = await runtime.resolveAutoSelection(send());
    expect(resolved.model).toEqual({ providerID: 'anthropic', id: 'claude-sonnet-5' });
    expect(resolved.decision.variant).toBeNull();
    expect(events.at(-1).properties.variant).toBeNull();
  });

  it('keeps a known variant, and any variant when the catalog cannot vouch for the model', async () => {
    const known = makeRuntime({
      catalog: [{ providerID: 'anthropic', modelID: 'claude-sonnet-5', variants: [{ id: 'medium' }] }],
      answers: { category: { choice: 'trivial', confidence: 0.99 } },
    });
    expect((await known.runtime.resolveAutoSelection(send())).model.variant).toBe('medium');

    const unknownModel = makeRuntime({ catalog: [], answers: { category: { choice: 'trivial', confidence: 0.99 } } });
    expect((await unknownModel.runtime.resolveAutoSelection(send())).model.variant).toBe('medium');

    const unreachable = makeRuntime({ catalog: new Error('OpenCode down'), answers: { category: { choice: 'trivial', confidence: 0.99 } } });
    expect((await unreachable.runtime.resolveAutoSelection(send())).model.variant).toBe('medium');
  });
});

describe('the agent a category set', () => {
  // `hard` runs as plan, `trivial` names no agent.
  const route = async (made, choice, agent = null) => {
    made.answers.category = { choice, confidence: 0.95 };
    const resolved = await made.runtime.resolveAutoSelection({ sessionId: 's1', model: AUTO, agent, requestText: 'go' });
    if (resolved.agent) made.sessionAgents.s1 = resolved.agent;
    return resolved;
  };
  const setup = (sessionAgents = { s1: 'build' }) => {
    const answers = {};
    return { ...makeRuntime({ answers, sessionAgents }), answers, sessionAgents };
  };

  it('goes back to the agent before routing when the next category names none (#6392)', async () => {
    const made = setup();
    expect((await route(made, 'hard')).agent).toBe('plan');
    // In Auto the composer shows the session's agent, so a queued send names plan.
    expect((await route(made, 'trivial', 'plan')).agent).toBe('build');
    expect((await route(made, 'trivial')).agent).toBeNull();
    expect(made.sessionAgents.s1).toBe('build');
  });

  it('does not hold the routed category for a queued send while the cache is warm', async () => {
    const answers = {};
    const sessionAgents = { s1: 'build' };
    const lastAnswer = { providerID: 'openai', modelID: 'gpt-6-astra', completed: 1_000_000_000 - 60_000 };
    const made = { ...makeRuntime({ answers, sessionAgents, lastAnswer }), answers, sessionAgents };
    await route(made, 'hard');
    const resolved = await route(made, 'trivial', 'plan');
    expect(resolved.decision.cacheHold).toBeUndefined();
    expect(resolved.agent).toBe('build');
  });

  it('goes back on a classifier failure too', async () => {
    const made = setup();
    await route(made, 'hard');
    made.jev.ask.mockRejectedValueOnce(new Error('Jev down'));
    const resolved = await made.runtime.resolveAutoSelection({ sessionId: 's1', model: AUTO, agent: null, requestText: 'go' });
    expect(resolved.decision.reason).toBe('error');
    expect(resolved.agent).toBe('build');
  });

  it('keeps an agent the user chose, before Auto or since', async () => {
    const chosenBefore = setup({ s1: 'plan' });
    expect((await route(chosenBefore, 'hard')).agent).toBe('plan');
    expect((await route(chosenBefore, 'trivial')).agent).toBeNull();

    const switchedSince = setup();
    await route(switchedSince, 'hard');
    switchedSince.sessionAgents.s1 = 'review';
    expect((await route(switchedSince, 'trivial')).agent).toBeNull();

    const leftAuto = setup();
    await route(leftAuto, 'hard');
    leftAuto.runtime.noteModelSelection('s1', { providerID: 'anthropic', id: 'claude-opus-5' });
    expect((await route(leftAuto, 'trivial')).agent).toBeNull();
  });

  it('follows a composer agent other than the routed one', async () => {
    const made = setup();
    await route(made, 'hard');
    expect((await route(made, 'trivial', 'review')).agent).toBe('review');
    expect((await route(made, 'trivial')).agent).toBeNull();
  });

  it('remembers the first agent across several routed agents', async () => {
    const config = readyConfig();
    config.categories = config.categories.map((c) => (c.id === 'research' ? { ...c, agent: 'review' } : c));
    const answers = {};
    const sessionAgents = { s1: 'build' };
    const made = { ...makeRuntime({ config, answers, sessionAgents }), answers, sessionAgents };
    await route(made, 'hard');
    expect((await route(made, 'research')).agent).toBe('review');
    expect((await route(made, 'trivial')).agent).toBe('build');
  });

  it('retries the switch back when it did not take, and leaves the agent when it cannot read it', async () => {
    const made = setup();
    await route(made, 'hard');
    made.answers.category = { choice: 'trivial', confidence: 0.95 };
    const send = { sessionId: 's1', model: AUTO, agent: null, requestText: 'go' };
    // The caller's switch failed, so the session is still on plan.
    expect((await made.runtime.resolveAutoSelection(send)).agent).toBe('build');
    expect((await made.runtime.resolveAutoSelection(send)).agent).toBe('build');

    made.sessionAgents.unreadable = true;
    expect((await made.runtime.resolveAutoSelection(send)).agent).toBeNull();
    made.sessionAgents.unreadable = false;
    expect((await made.runtime.resolveAutoSelection(send)).agent).toBe('build');
  });
});

describe('preserving the prompt cache', () => {
  const NOW = 1_000_000_000;
  const MINUTE = 60_000;
  const HARD = { providerID: 'openai', modelID: 'gpt-6-astra' };
  // Hard on its own model and the composer's agent, so only the model differs.
  const cacheConfig = () => {
    const config = readyConfig();
    config.categories = config.categories.map((c) => (c.id === 'hard' ? { ...c, agent: null } : c));
    return config;
  };
  const answeredBy = (model, minutesAgo) => ({ ...model, completed: NOW - minutesAgo * MINUTE });
  const route = async ({ choice, config = cacheConfig(), lastAnswer, configEntries, agent = 'build', warmSessions }) => {
    const made = makeRuntime({ config, lastAnswer, configEntries, warmSessions, nowMs: NOW, answers: { category: { choice, confidence: 0.95 } } });
    const resolved = await made.runtime.resolveAutoSelection({ sessionId: 's1', model: AUTO, agent, requestText: 'push it' });
    return { ...made, resolved };
  };

  it('stays on the warm model instead of moving down, and records what Jev asked for', async () => {
    const { resolved, readConfigEntries } = await route({ choice: 'trivial', lastAnswer: answeredBy(HARD, 2) });
    expect(resolved.model).toEqual({ providerID: 'openai', id: 'gpt-6-astra', variant: 'high' });
    expect(resolved.agent).toBe('build');
    expect(resolved.decision).toMatchObject({ category: 'hard', reason: 'routed', cacheHold: { requested: 'trivial' } });
    expect(readConfigEntries).not.toHaveBeenCalled();
  });

  it('moves down once the cache has expired, and moves up at any time', async () => {
    const cold = await route({ choice: 'trivial', lastAnswer: answeredBy(HARD, 6) });
    expect(cold.resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
    expect(cold.resolved.decision.cacheHold).toBeUndefined();

    const up = await route({ choice: 'hard', lastAnswer: answeredBy(FALLBACK.model, 1) });
    expect(up.resolved.model).toMatchObject({ providerID: 'openai', id: 'gpt-6-astra' });
  });

  it("counts OpenCode's session warming: its duration plus one cache lifetime", async () => {
    const warming = [{ info: { model: 'anthropic/claude-sonnet-5' } }, { info: { warming: true } }];
    expect((await route({ choice: 'trivial', lastAnswer: answeredBy(HARD, 20), configEntries: warming })).resolved.decision.category).toBe('hard');
    expect((await route({ choice: 'trivial', lastAnswer: answeredBy(HARD, 36), configEntries: warming })).resolved.decision.category).toBe('trivial');

    const hour = [{ info: { warming: { duration: '3600000 millis' } } }];
    expect((await route({ choice: 'trivial', lastAnswer: answeredBy(HARD, 50), configEntries: hour })).resolved.decision.category).toBe('hard');

    const turnedOff = [{ info: { warming: true } }, { info: { warming: false } }];
    expect((await route({ choice: 'trivial', lastAnswer: answeredBy(HARD, 20), configEntries: turnedOff })).resolved.decision.category).toBe('trivial');
  });

  it('holds a session OpenChamber keeps warm without reading the OpenCode config', async () => {
    const { resolved, readConfigEntries } = await route({ choice: 'trivial', lastAnswer: answeredBy(HARD, 50), warmSessions: ['s1'] });
    expect(resolved.decision.category).toBe('hard');
    expect(readConfigEntries).not.toHaveBeenCalled();
  });

  it('treats the cache as cold when the OpenCode config cannot be read', async () => {
    const { resolved } = await route({ choice: 'trivial', lastAnswer: answeredBy(HARD, 20), configEntries: new Error('OpenCode down') });
    expect(resolved.decision.category).toBe('trivial');
  });

  it('switches as before with the setting off, for a category of the user, or when the agent would change', async () => {
    const off = cacheConfig();
    off.preserveCache = false;
    expect((await route({ choice: 'trivial', config: off, lastAnswer: answeredBy(HARD, 1) })).resolved.decision.category).toBe('trivial');

    const own = cacheConfig();
    own.categories.push({ id: 'docs', builtin: false, enabled: true, name: 'Docs', description: 'Docs', model: null, variant: null, agent: null });
    expect((await route({ choice: 'docs', config: own, lastAnswer: answeredBy(HARD, 1) })).resolved.decision.category).toBe('docs');

    // readyConfig's hard category runs the plan agent.
    expect((await route({ choice: 'trivial', config: readyConfig(), lastAnswer: answeredBy(HARD, 1) })).resolved.decision.category).toBe('trivial');
  });

  it('switches when the session has no settled answer to have warmed a cache', async () => {
    expect((await route({ choice: 'trivial', lastAnswer: null })).resolved.decision.category).toBe('trivial');
  });
});

describe('jev endpoint', () => {
  const capture = async (source, keys = {}) => {
    let call = null;
    const fetchImpl = async (url, init) => {
      call = { url, init };
      return { ok: true, status: 200, text: async () => JSON.stringify({ answers: {} }) };
    };
    await createJevClient({ fetchImpl }).ask({ state: 'x', questions: {} }, classifierEndpoint(source, keys));
    return { url: call.url, headers: call.init.headers, body: JSON.parse(call.init.body) };
  };

  it('sends a TypeSafe key to TypeSafe, a Zen key to the paid zen model, and the promotion keyless', async () => {
    const keyed = await capture('typesafe', { typesafeKey: 'secret' });
    expect(keyed.url).toBe('https://api.typesafe.ai/v1/systemone');
    expect(keyed.headers.authorization).toBe('Bearer secret');
    expect(keyed.body.model).toBe('jev-latest');

    const zen = await capture('zen-key', { zenKey: 'zen-secret' });
    expect(zen.url).toBe('https://opencode.ai/zen/v1/systemone');
    expect(zen.headers.authorization).toBe('Bearer zen-secret');
    expect(zen.headers['x-opencode-client']).toBe('openchamber');
    expect(zen.body.model).toBe('jev-1.13');

    const free = await capture('zen-promo');
    expect(free.url).toBe('https://opencode.ai/zen/v1/systemone');
    expect(free.headers.authorization).toBeUndefined();
    // Zen counts our calls by this header, and does not know the `jev-latest` alias.
    expect(free.headers['x-opencode-client']).toBe('openchamber');
    expect(free.body.model).toBe('jev-1.13-free');
  });

  it('sends the OpenCode-saved OpenRouter and Vercel keys to their System One routes, without the zen header', async () => {
    const openrouter = await capture('openrouter', { openrouterKey: 'or-secret' });
    expect(openrouter.url).toBe('https://openrouter.ai/api/v1/systemone');
    expect(openrouter.headers.authorization).toBe('Bearer or-secret');
    expect(openrouter.headers['x-opencode-client']).toBeUndefined();
    expect(openrouter.body.model).toBe('jev-latest');

    const vercel = await capture('vercel', { vercelKey: 'gw-secret' });
    expect(vercel.url).toBe('https://ai-gateway.vercel.sh/typesafe/v1/systemone');
    expect(vercel.headers.authorization).toBe('Bearer gw-secret');
    expect(vercel.headers['x-opencode-client']).toBeUndefined();
    expect(vercel.body.model).toBe('typesafe-ai/jev');
  });

  it('sends a Gemini key to Google in x-goog-api-key, never as a bearer or in the URL, in Google\'s request shape', async () => {
    const gemini = await capture('gemini', { geminiKey: 'g-secret' });
    expect(gemini.url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
    expect(gemini.url).not.toContain('g-secret');
    expect(gemini.headers['x-goog-api-key']).toBe('g-secret');
    expect(gemini.headers.authorization).toBeUndefined();
    expect(gemini.headers['x-opencode-client']).toBeUndefined();
    expect(gemini.body).toEqual({ input: '"x"', questions: {}, model: 'gemini-decision-1' });
  });

  it('sends a custom endpoint its own URL and model, with the key as a bearer only when one is saved', async () => {
    const url = 'https://jev.example.com/v1/systemone';
    const keyed = await capture('custom', { customEndpoint: { url, model: 'jev-1.13', key: 'own-secret' } });
    expect(keyed.url).toBe(url);
    expect(keyed.body.model).toBe('jev-1.13');
    expect(keyed.headers.authorization).toBe('Bearer own-secret');
    expect(keyed.headers['x-opencode-client']).toBeUndefined();

    const keyless = await capture('custom', { customEndpoint: { url, model: 'jev-latest' } });
    expect(keyless.headers.authorization).toBeUndefined();
  });
});

describe('parseCustomEndpointUrl', () => {
  it('keeps the pasted URL exactly, appending nothing to its path', () => {
    expect(parseCustomEndpointUrl(' https://openrouter.ai/api/v1/systemone ')).toBe('https://openrouter.ai/api/v1/systemone');
    expect(parseCustomEndpointUrl('https://proxy.company.internal/v1/decision')).toBe('https://proxy.company.internal/v1/decision');
    expect(parseCustomEndpointUrl('https://jev.example.com/v1')).toBe('https://jev.example.com/v1');
    expect(parseCustomEndpointUrl('http://127.0.0.1:8080/jev/?team=a#frag')).toBe('http://127.0.0.1:8080/jev/?team=a');
  });

  it('refuses other schemes, credentials in the URL and non-URLs', () => {
    expect(() => parseCustomEndpointUrl('ftp://example.com')).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseCustomEndpointUrl('file:///etc/passwd')).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseCustomEndpointUrl('https://user:secret@example.com/v1')).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseCustomEndpointUrl('example.com/v1')).toThrow(expect.objectContaining({ status: 400 }));
  });
});

describe('resolveClassifier', () => {
  it('defaults to a saved TypeSafe key, else off', () => {
    expect(resolveClassifier({ selected: null, typesafeKey: 'k', zenKey: null, zenPromotionActive: true })).toMatchObject({ selected: 'typesafe', effective: 'typesafe' });
    expect(resolveClassifier({ selected: null, typesafeKey: null, zenKey: 'z', openrouterKey: 'o', zenPromotionActive: true })).toMatchObject({ selected: 'off', effective: null });
  });

  it('keeps off off, whatever is usable', () => {
    expect(resolveClassifier({ selected: 'off', typesafeKey: 'k', zenKey: 'z', zenPromotionActive: true }).effective).toBeNull();
  });

  it('falls back to the first usable key when the pick cannot be used, never to the promotion', () => {
    expect(resolveClassifier({ selected: 'zen-promo', typesafeKey: null, zenKey: 'z', zenPromotionActive: false }).effective).toBe('zen-key');
    expect(resolveClassifier({ selected: 'typesafe', typesafeKey: null, zenKey: null, zenPromotionActive: true }).effective).toBeNull();
    expect(resolveClassifier({ selected: 'zen-promo', typesafeKey: null, zenKey: null, zenPromotionActive: false }).effective).toBeNull();
    expect(resolveClassifier({ selected: 'zen-promo', typesafeKey: null, zenKey: 'z', vercelKey: 'v', zenPromotionActive: false }).effective).toBe('vercel');
    expect(resolveClassifier({ selected: 'vercel', typesafeKey: null, openrouterKey: 'o', zenPromotionActive: true }).effective).toBe('openrouter');
  });

  it('keeps a usable Gemini pick, and never falls back to Gemini that was not picked', () => {
    expect(resolveClassifier({ selected: 'gemini', typesafeKey: 'k', geminiKey: 'g', zenPromotionActive: true }).effective).toBe('gemini');
    expect(resolveClassifier({ selected: 'gemini', geminiKey: null, zenKey: 'z', zenPromotionActive: true }).effective).toBe('zen-key');
    expect(resolveClassifier({ selected: 'zen-promo', geminiKey: 'g', zenKey: 'z', zenPromotionActive: false }).effective).toBe('zen-key');
    expect(resolveClassifier({ selected: 'zen-promo', geminiKey: 'g', zenPromotionActive: false }).effective).toBeNull();
    expect(resolveClassifier({ selected: 'vercel', geminiKey: 'g', zenPromotionActive: true }).effective).toBeNull();
    expect(resolveClassifier({ selected: 'off', geminiKey: 'g', zenPromotionActive: true }).effective).toBeNull();
  });

  it('keeps a usable OpenRouter or Vercel pick', () => {
    expect(resolveClassifier({ selected: 'openrouter', typesafeKey: 'k', openrouterKey: 'o', zenPromotionActive: true }).effective).toBe('openrouter');
    expect(resolveClassifier({ selected: 'vercel', vercelKey: 'v', zenPromotionActive: true }).effective).toBe('vercel');
  });

  it('uses a saved custom endpoint when picked, and falls back to it after TypeSafe and before OpenCode keys', () => {
    const customEndpoint = { url: 'https://jev.example.com/v1/systemone', model: 'jev-latest' };
    expect(resolveClassifier({ selected: 'custom', customEndpoint, openrouterKey: 'o', zenPromotionActive: true }).effective).toBe('custom');
    expect(resolveClassifier({ selected: 'custom', customEndpoint: null, vercelKey: 'v', zenPromotionActive: true }).effective).toBe('vercel');
    expect(resolveClassifier({ selected: 'custom', customEndpoint: null, zenPromotionActive: true }).effective).toBeNull();
    expect(resolveClassifier({ selected: 'openrouter', customEndpoint, vercelKey: 'v', zenPromotionActive: true }).effective).toBe('custom');
    expect(resolveClassifier({ selected: 'zen-key', typesafeKey: 'k', customEndpoint, zenPromotionActive: true }).effective).toBe('typesafe');
    expect(resolveClassifier({ selected: 'off', customEndpoint, zenPromotionActive: true }).effective).toBeNull();
  });
});

describe('readOpenCodeKeys', () => {
  const env = { OPENROUTER_API_KEY: 'or-env', AI_GATEWAY_API_KEY: ' gw-env ' };

  it('prefers a key saved in OpenCode and falls back to the variable OpenCode reads', async () => {
    const readAuth = () => ({
      opencode: { type: 'api', key: 'zen' },
      openrouter: { type: 'api', key: 'or-saved' },
      vercel: { type: 'oauth', access: 'a', refresh: 'r', expires: 0 },
    });
    expect(await readOpenCodeKeys({ readAuth, env })).toEqual({ zenKey: 'zen', openrouterKey: 'or-saved', vercelKey: 'gw-env', geminiKey: null });
  });

  it('keeps the variables when the credential store cannot be read, and ignores blank ones', async () => {
    const readAuth = () => { throw new Error('locked'); };
    expect(await readOpenCodeKeys({ readAuth, env })).toEqual({ zenKey: null, openrouterKey: 'or-env', vercelKey: 'gw-env', geminiKey: null });
    expect(await readOpenCodeKeys({ readAuth: () => ({}), env: { OPENROUTER_API_KEY: '  ' } })).toEqual({ zenKey: null, openrouterKey: null, vercelKey: null, geminiKey: null });
  });

  it('reads the Google key saved in OpenCode before the variables, which it takes in OpenCode\'s order', async () => {
    const googleEnv = { GOOGLE_API_KEY: ' ', GOOGLE_GENERATIVE_AI_API_KEY: 'g-env', GEMINI_API_KEY: 'gemini-env' };
    expect((await readOpenCodeKeys({ readAuth: () => ({ google: { type: 'api', key: 'g-saved' } }), env: googleEnv })).geminiKey).toBe('g-saved');
    expect((await readOpenCodeKeys({ readAuth: () => ({}), env: googleEnv })).geminiKey).toBe('g-env');
    expect((await readOpenCodeKeys({ readAuth: () => ({}), env: { GEMINI_API_KEY: 'gemini-env' } })).geminiKey).toBe('gemini-env');
    // A Google sign-in is OAuth, not a key the Decisions API takes.
    expect((await readOpenCodeKeys({ readAuth: () => ({ google: { type: 'oauth', access: 'a', refresh: 'r', expires: 0 } }), env: {} })).geminiKey).toBeNull();
  });

  it('counts a Google key that cannot go in a header as absent', async () => {
    const broken = { GOOGLE_API_KEY: 'g-env\nsecret', GEMINI_API_KEY: 'gemini-env' };
    expect((await readOpenCodeKeys({ readAuth: () => ({ google: { type: 'api', key: 'g saved' } }), env: broken })).geminiKey).toBe('gemini-env');
    expect((await readOpenCodeKeys({ readAuth: () => ({}), env: { GEMINI_API_KEY: 'g\u0007env' } })).geminiKey).toBeNull();
  });
});

describe('routeSend', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('switches a form reply onto the routed model and agent, judged on the answer', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const body = input instanceof Request ? await input.clone().text() : init?.body;
      calls.push({ path: url.pathname, body: JSON.parse(body) });
      return new Response(null, { status: 204 });
    }));
    const { runtime, jev } = makeRuntime({ answers: { category: { choice: 'hard', confidence: 0.97 } } });

    await runtime.routeSend({ sessionId: 's1', directory: '/repo', body: { answer: { plan: 'rewrite the scheduler' } } });

    expect(jev.ask.mock.calls[0][0].state.request).toBe('rewrite the scheduler');
    expect(calls).toEqual([
      { path: '/api/session/s1/model', body: { model: { providerID: 'openai', id: 'gpt-6-astra', variant: 'high' } } },
      { path: '/api/session/s1/agent', body: { agent: 'plan' } },
    ]);
  });
});

describe('auto sessions', () => {
  it('remembers the sentinel selection and forgets it when a real model is chosen', () => {
    const { runtime } = makeRuntime({ answers: {} });
    expect(runtime.isAutoSession('s1')).toBe(false);
    expect(runtime.noteModelSelection('s1', AUTO, '/repo')).toBe(true);
    expect(runtime.isAutoSession('s1')).toBe(true);
    expect(runtime.noteModelSelection('s1', { providerID: 'anthropic', id: 'claude-opus-5' }, '/repo')).toBe(false);
    expect(runtime.isAutoSession('s1')).toBe(false);
  });
});

describe('evaluatePermission', () => {
  // The v2 shape permission auto-accept hands over: `action` and `resources`.
  const permission = { id: 'p1', sessionID: 's1', action: 'bash', resources: ['git push --force'], metadata: { command: 'git push --force origin main' } };

  it('tells Jev what the request does and to what, with string instructions and boolean criteria (#6028)', async () => {
    const { runtime, jev } = makeRuntime({ answers: { ask: { noul: 0.1 }, kind: { choice: 'read_only' } } });
    await runtime.evaluatePermission(permission, '/repo');
    const request = jev.ask.mock.calls[0][0];
    expect(request.state.permission).toEqual({
      type: 'bash',
      patterns: ['git push --force'],
      metadata: { command: 'git push --force origin main' },
    });
    expect(request.questions.ask).toEqual({
      type: 'noul',
      instructions: expect.any(String),
      criteria: {
        true: expect.any(String),
        false: expect.any(String),
      },
    });
  });

  it('holds a risky permission and remembers the decision', async () => {
    const { runtime, jev, events } = makeRuntime({ answers: { ask: { noul: 0.9 }, kind: { choice: 'git_history' } } });
    expect(await runtime.evaluatePermission(permission, '/repo')).toEqual({ action: 'hold', score: 0.9, kind: 'git_history' });
    expect(await runtime.evaluatePermission(permission, '/repo')).toEqual({ action: 'hold', score: 0.9, kind: 'git_history' });
    expect(jev.ask).toHaveBeenCalledTimes(1);
    expect(events.filter((e) => e.type === 'openchamber:routing.permission-held')).toHaveLength(1);
    expect(runtime.heldPermissions()).toEqual([{ permissionId: 'p1', score: 0.9, kind: 'git_history' }]);
    runtime.forgetPermission('p1');
    expect(runtime.heldPermissions()).toEqual([]);
  });

  it('accepts a safe permission', async () => {
    const { runtime } = makeRuntime({ answers: { ask: { noul: 0.1 }, kind: { choice: 'read_only' } } });
    expect(await runtime.evaluatePermission(permission, '/repo')).toEqual({ action: 'accept', score: 0.1, kind: 'read_only' });
  });

  it('holds when Jev is unreachable, tells the UI why, and asks again next time', async () => {
    const { runtime, events, jev } = makeRuntime({ askError: Object.assign(new Error('Jev timed out after 4000ms'), { code: 'timeout' }) });
    expect(await runtime.evaluatePermission(permission, '/repo')).toEqual({ action: 'hold', skipped: 'Jev timed out after 4000ms' });
    expect(events.at(-1)).toMatchObject({ type: 'openchamber:routing.safety-skipped', properties: { permissionId: 'p1', error: 'Jev timed out after 4000ms' } });
    await runtime.evaluatePermission(permission, '/repo');
    expect(jev.ask).toHaveBeenCalledTimes(2);
    expect(runtime.heldPermissions()).toEqual([]);
  });

  it('holds quietly without asking when no classification provider is usable', async () => {
    const { runtime, jev, events } = makeRuntime({ token: null, zenPromotionActive: false, answers: {} });
    expect(await runtime.evaluatePermission(permission, '/repo')).toEqual({ action: 'hold', unavailable: true });
    expect(jev.ask).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it('works whether or not Auto routing is on', async () => {
    const config = readyConfig();
    config.enabled = false;
    config.safetyNet.enabled = false;
    const { runtime, jev } = makeRuntime({ config, answers: { ask: { noul: 0.9 } } });
    expect(await runtime.evaluatePermission(permission, '/repo')).toMatchObject({ action: 'hold', score: 0.9 });
    expect(jev.ask).toHaveBeenCalledTimes(1);
  });

  it('reads the old global safety-net switch for the policy conversion', async () => {
    expect(await makeRuntime({ answers: {} }).runtime.legacySafetyNetEnabled()).toBe(true);
    const off = readyConfig();
    off.safetyNet.enabled = false;
    expect(await makeRuntime({ config: off, answers: {} }).runtime.legacySafetyNetEnabled()).toBe(false);
  });
});

describe('classifier pick', () => {
  it('stores a known source and refuses an unknown one', async () => {
    const { runtime, store } = makeRuntime({ answers: {} });
    await runtime.setClassifierSource('zen-key');
    expect(store.writeClassifierSource).toHaveBeenCalledWith('zen-key');
    await runtime.setClassifierSource('openrouter');
    expect(store.writeClassifierSource).toHaveBeenCalledWith('openrouter');
    await runtime.setClassifierSource('off');
    expect(store.writeClassifierSource).toHaveBeenCalledWith('off');
    await expect(runtime.setClassifierSource('cloudflare')).rejects.toMatchObject({ status: 400 });
  });

  it('keeps Jev off in enterprise mode, whatever is picked or saved', async () => {
    const { runtime, store, jev } = makeRuntime({ enterprise: true, classifierSource: 'typesafe', answers: { ask: { noul: 0.1 } } });
    expect(await runtime.describe()).toMatchObject({ enterpriseMode: true, jevAvailable: false, autoReady: false, classification: { selected: 'off', effective: null } });
    expect(await runtime.classifierEndpoint()).toBeNull();
    await expect(runtime.setClassifierSource('zen-promo')).rejects.toMatchObject({ status: 403 });
    await expect(runtime.setToken('secret')).rejects.toMatchObject({ status: 403 });
    await runtime.setClassifierSource('off');
    expect(store.writeClassifierSource).toHaveBeenCalledTimes(1);
    expect(store.writeToken).not.toHaveBeenCalled();
    expect(jev.ask).not.toHaveBeenCalled();
  });

  describe('an endpoint pinned in the server environment', () => {
    const pinned = { url: 'https://jev.company.test/v1/systemone', model: 'jev-latest', key: 'org-secret' };

    it('keeps a permission local if enterprise policy removes its pin before dispatch', async () => {
      const accepted = () => Response.json({ answers: { ask: { noul: 0.01 }, kind: { choice: 'read_only' } } });
      const classifierFetch = vi.fn(async () => accepted());
      const permission = { id: 'permission', sessionID: 's1', action: 'read', resources: ['guide.txt'] };
      let policyPin = pinned;
      const pinRead = Promise.withResolvers();
      const { runtime, store } = makeRuntime({
        enterprise: true,
        classifierSource: 'custom',
        pinned: () => {
          pinRead.resolve();
          return policyPin;
        },
        classifierFetch,
      });
      const config = Promise.withResolvers();
      store.readConfig.mockReturnValueOnce(config.promise);
      const pending = runtime.evaluatePermission(permission, '/demo');
      await pinRead.promise;
      policyPin = null;
      config.resolve(readyConfig());

      await expect(pending).resolves.toEqual({ action: 'hold', unavailable: true });
      expect(classifierFetch).not.toHaveBeenCalled();

      policyPin = pinned;
      await expect(runtime.evaluatePermission(permission, '/demo')).resolves.toMatchObject({ action: 'accept' });
      expect(classifierFetch).toHaveBeenCalledOnce();
    });
    const saved = { url: 'https://mine.example.com/v1/systemone', model: 'jev-latest' };

    it('replaces the saved one, cannot be edited, and never shows its key', async () => {
      const { runtime, store } = makeRuntime({ pinned, customEndpoint: saved, classifierSource: 'custom', answers: {} });
      const state = await runtime.describe();
      expect(state.customEndpoint).toEqual({ url: pinned.url, model: 'jev-latest', keyPresent: true, pinned: true });
      expect(JSON.stringify(state)).not.toContain('org-secret');
      expect(await runtime.classifierEndpoint()).toMatchObject({ url: pinned.url, headers: { authorization: 'Bearer org-secret' } });
      await expect(runtime.setCustomEndpoint({ url: saved.url, model: 'x' })).rejects.toMatchObject({ status: 409 });
      await expect(runtime.clearCustomEndpoint()).rejects.toMatchObject({ status: 409 });
      expect(store.writeCustomEndpoint).not.toHaveBeenCalled();
    });

    it('is the enterprise default, with Off as the only other choice', async () => {
      const { runtime, store } = makeRuntime({ enterprise: true, pinned, classifierSource: 'typesafe', answers: {} });
      expect(await runtime.describe()).toMatchObject({ jevAvailable: true, classification: { selected: 'custom', effective: 'custom' } });
      await runtime.setClassifierSource('custom');
      await runtime.setClassifierSource('off');
      await expect(runtime.setClassifierSource('typesafe')).rejects.toMatchObject({ status: 403 });
      expect(store.writeClassifierSource.mock.calls.map(([source]) => source)).toEqual(['custom', 'off']);

      const off = makeRuntime({ enterprise: true, pinned, classifierSource: 'off', answers: {} });
      expect(await off.runtime.describe()).toMatchObject({ jevAvailable: false, classification: { selected: 'off' } });
    });
  });

  it('uses a Gemini key saved in OpenChamber before the Google key from OpenCode, and never shows it', async () => {
    const own = makeRuntime({ classifierSource: 'gemini', geminiKey: 'own-g', providerKeys: { geminiKey: 'opencode-g' }, answers: {} });
    expect(await own.runtime.classifierEndpoint()).toMatchObject({ headers: { 'x-goog-api-key': 'own-g' }, format: 'gemini' });
    const state = await own.runtime.describe();
    expect(state).toMatchObject({ geminiKeyPresent: true, classification: { selected: 'gemini', effective: 'gemini' } });
    expect(JSON.stringify(state)).not.toContain('own-g');

    const borrowed = makeRuntime({ classifierSource: 'gemini', providerKeys: { geminiKey: 'opencode-g' }, answers: {} });
    expect(await borrowed.runtime.classifierEndpoint()).toMatchObject({ headers: { 'x-goog-api-key': 'opencode-g' } });
    expect(await borrowed.runtime.describe()).toMatchObject({ geminiKeyPresent: false, classification: { effective: 'gemini' } });

    const none = makeRuntime({ token: null, classifierSource: 'gemini', answers: {} });
    expect(await none.runtime.describe()).toMatchObject({ geminiKeyPresent: false, jevAvailable: false, classification: { effective: null } });
  });

  it('saves a Gemini key, picks it, and removes it', async () => {
    const { runtime, store } = makeRuntime({ answers: {} });
    await runtime.setGeminiKey(' g-secret ');
    expect(store.writeGeminiKey).toHaveBeenCalledWith('g-secret');
    expect(store.writeClassifierSource).toHaveBeenCalledWith('gemini');
    await expect(runtime.setGeminiKey('  ')).rejects.toMatchObject({ status: 400 });
    await runtime.clearGeminiKey();
    expect(store.clearGeminiKey).toHaveBeenCalledTimes(1);
  });

  it('refuses a Gemini key with a line break, a space or a control character inside, without echoing it', async () => {
    const { runtime, store } = makeRuntime({ answers: {} });
    for (const key of ['AIza-fake\nsecret', 'AIza fake-secret', 'AIza-fake\u0000secret', 'AIza-fakeé-secret']) {
      const refusal = await runtime.setGeminiKey(key).catch((error) => error);
      expect(refusal).toMatchObject({ status: 400 });
      expect(refusal.message).not.toContain('secret');
    }
    expect(store.writeGeminiKey).not.toHaveBeenCalled();
    expect(store.writeClassifierSource).not.toHaveBeenCalled();
  });

  it('counts a saved Gemini key that cannot go in a header as absent', async () => {
    const { runtime } = makeRuntime({ classifierSource: 'gemini', geminiKey: 'own-g\nsecret', providerKeys: { geminiKey: 'opencode-g' }, answers: {} });
    expect(await runtime.classifierEndpoint()).toMatchObject({ headers: { 'x-goog-api-key': 'opencode-g' } });
    expect(await runtime.describe()).toMatchObject({ geminiKeyPresent: false });
  });

  it('refuses a Gemini key and the Gemini pick in enterprise mode, and keeps a saved one unused', async () => {
    const { runtime, store, jev } = makeRuntime({ enterprise: true, classifierSource: 'gemini', geminiKey: 'own-g', answers: { ask: { noul: 0.1 } } });
    await expect(runtime.setGeminiKey('g-secret')).rejects.toMatchObject({ status: 403 });
    await expect(runtime.setClassifierSource('gemini')).rejects.toMatchObject({ status: 403 });
    expect(store.writeGeminiKey).not.toHaveBeenCalled();
    expect(store.writeClassifierSource).not.toHaveBeenCalled();
    expect(await runtime.classifierEndpoint()).toBeNull();
    expect(await runtime.evaluatePermission({ id: 'p1', action: 'bash', resources: [] })).toMatchObject({ action: 'hold', unavailable: true });
    expect(jev.ask).not.toHaveBeenCalled();
    await runtime.clearGeminiKey();
    expect(store.clearGeminiKey).toHaveBeenCalledTimes(1);
  });

  it('picks TypeSafe when a key is saved', async () => {
    const { runtime, store } = makeRuntime({ answers: {} });
    await runtime.setToken('secret');
    expect(store.writeClassifierSource).toHaveBeenCalledWith('typesafe');
  });

  it('saves a custom endpoint with its URL as pasted and picks it', async () => {
    const { runtime, store } = makeRuntime({ answers: {} });
    await runtime.setCustomEndpoint({ url: ' https://jev.example.com/v1/decision ', model: ' jev-latest ', key: ' own-secret ' });
    expect(store.writeCustomEndpoint).toHaveBeenCalledWith({ url: 'https://jev.example.com/v1/decision', model: 'jev-latest', key: 'own-secret' });
    expect(store.writeClassifierSource).toHaveBeenCalledWith('custom');
  });

  it('keeps the saved custom key when none is sent, and removes it on null', async () => {
    const saved = { url: 'https://jev.example.com/v1/systemone', model: 'jev-latest', key: 'own-secret' };
    const { runtime, store } = makeRuntime({ customEndpoint: saved, answers: {} });
    await runtime.setCustomEndpoint({ url: saved.url, model: 'jev-1.13', key: '' });
    expect(store.writeCustomEndpoint).toHaveBeenLastCalledWith({ ...saved, model: 'jev-1.13' });
    await runtime.setCustomEndpoint({ url: saved.url, model: 'jev-1.13' });
    expect(store.writeCustomEndpoint).toHaveBeenLastCalledWith({ ...saved, model: 'jev-1.13' });
    const picksBefore = store.writeClassifierSource.mock.calls.length;
    await runtime.setCustomEndpoint({ url: saved.url, model: 'jev-1.13', key: null });
    expect(store.writeCustomEndpoint).toHaveBeenLastCalledWith({ url: saved.url, model: 'jev-1.13' });
    // Removing the key alone leaves whatever provider the user picked.
    expect(store.writeClassifierSource).toHaveBeenCalledTimes(picksBefore);
  });

  it('refuses a custom endpoint without a URL or model, or with an unsafe URL, and saves nothing', async () => {
    const { runtime, store } = makeRuntime({ answers: {} });
    await expect(runtime.setCustomEndpoint({ url: 'https://jev.example.com', model: '' })).rejects.toMatchObject({ status: 400 });
    await expect(runtime.setCustomEndpoint({ model: 'jev-latest' })).rejects.toMatchObject({ status: 400 });
    await expect(runtime.setCustomEndpoint({ url: 'file:///etc/hosts', model: 'jev-latest' })).rejects.toMatchObject({ status: 400 });
    await expect(runtime.setCustomEndpoint({ url: 'https://me:pw@jev.example.com', model: 'jev-latest' })).rejects.toMatchObject({ status: 400 });
    expect(store.writeCustomEndpoint).not.toHaveBeenCalled();
    expect(store.writeClassifierSource).not.toHaveBeenCalled();
  });

  it('refuses a custom endpoint in enterprise mode', async () => {
    const { runtime, store } = makeRuntime({ enterprise: true, answers: {} });
    await expect(runtime.setCustomEndpoint({ url: 'https://jev.example.com', model: 'jev-latest', key: 'k' })).rejects.toMatchObject({ status: 403 });
    await expect(runtime.setClassifierSource('custom')).rejects.toMatchObject({ status: 403 });
    expect(store.writeCustomEndpoint).not.toHaveBeenCalled();
    await runtime.clearCustomEndpoint();
    expect(store.clearCustomEndpoint).toHaveBeenCalledTimes(1);
  });

  it('keeps Jev off in enterprise mode even with a custom endpoint picked', async () => {
    const customEndpoint = { url: 'https://jev.example.com/v1/systemone', model: 'jev-latest' };
    const { runtime } = makeRuntime({ enterprise: true, token: null, classifierSource: 'custom', customEndpoint, answers: {} });
    expect(await runtime.classifierEndpoint()).toBeNull();
  });
});

describe('describe', () => {
  it('reports Auto ready with an enabled config, a fallback and two categories, key or no key', async () => {
    expect((await makeRuntime({ answers: {} }).runtime.describe())).toMatchObject({ autoReady: true, tokenPresent: true, jevSource: 'typesafe' });
    // Without a key, a picked promotion answers, so Auto stays available.
    expect((await makeRuntime({ token: null, classifierSource: 'zen-promo', answers: {} }).runtime.describe())).toMatchObject({ autoReady: true, jevAvailable: true, tokenPresent: false, jevSource: 'zen-free' });
    // Nothing picked and no key: off, so no Jev and no Auto.
    expect((await makeRuntime({ token: null, answers: {} }).runtime.describe())).toMatchObject({
      autoReady: false,
      jevAvailable: false,
      classification: { selected: 'off', effective: null },
    });
    // No usable classification provider: no Jev, so no Auto.
    expect((await makeRuntime({ token: null, classifierSource: 'zen-promo', zenPromotionActive: false, answers: {} }).runtime.describe())).toMatchObject({
      autoReady: false,
      jevAvailable: false,
      classifier: { selected: 'zen-promo', effective: null },
    });
    const one = readyConfig();
    one.categories = one.categories.map((c, i) => ({ ...c, enabled: i === 0 }));
    expect((await makeRuntime({ config: one, answers: {} }).runtime.describe()).autoReady).toBe(false);
  });

  it('keeps `classifier` parseable for v2.0.2 clients and puts the full picture in `classification`', async () => {
    const zen = await makeRuntime({ token: null, classifierSource: 'zen-promo', answers: {} }).runtime.describe();
    expect(zen.classifier.sources.map((s) => s.id)).toEqual(['zen-promo', 'zen-key', 'typesafe']);
    expect(zen.classification.sources.map((s) => s.id)).toEqual(['off', 'zen-promo', 'zen-key', 'openrouter', 'vercel', 'gemini', 'openai-decisions', 'typesafe', 'custom']);

    const off = await makeRuntime({ token: null, answers: {} }).runtime.describe();
    expect(off.classifier).toBeNull();

    const routed = await makeRuntime({ classifierSource: 'openrouter', providerKeys: { openrouterKey: 'o' }, answers: {} }).runtime.describe();
    expect(routed.classifier).toBeNull();
    expect(routed.classification).toMatchObject({ selected: 'openrouter', effective: 'openrouter' });
    expect(routed.jevAvailable).toBe(true);
  });

  it('describes a custom endpoint without its key and hides it from v2.0.2 clients', async () => {
    const customEndpoint = { url: 'https://jev.example.com/v1/systemone', model: 'jev-latest', key: 'own-secret' };
    const state = await makeRuntime({ token: null, classifierSource: 'custom', customEndpoint, answers: {} }).runtime.describe();
    expect(state.customEndpoint).toEqual({ url: customEndpoint.url, model: 'jev-latest', keyPresent: true, pinned: false });
    expect(JSON.stringify(state)).not.toContain('own-secret');
    expect(state.classifier).toBeNull();
    expect(state.classification).toMatchObject({ selected: 'custom', effective: 'custom' });
    expect(state.jevAvailable).toBe(true);

    // Falling back onto the custom endpoint hides the legacy view too.
    const fallback = await makeRuntime({ token: null, classifierSource: 'zen-key', customEndpoint, answers: {} }).runtime.describe();
    expect(fallback.classification.effective).toBe('custom');
    expect(fallback.classifier).toBeNull();

    const none = await makeRuntime({ token: null, answers: {} }).runtime.describe();
    expect(none.customEndpoint).toBeNull();
    expect(none.classification.sources.find((s) => s.id === 'custom')).toEqual({ id: 'custom', usable: false });
  });
});

describe('testClassifier', () => {
  const probe = { choice: 'blue', confidence: 0.98 };

  it('reports the source, model and round trip of the provider answering now', async () => {
    const { runtime, jev, store } = makeRuntime({ classifierSource: 'typesafe', answers: { probe } });
    expect(await runtime.testClassifier()).toEqual({ ok: true, source: 'typesafe', model: expect.any(String), ms: 12 });
    expect(jev.ask.mock.calls[0][1].headers.authorization).toBe('Bearer key');
    expect(store.writeClassifierSource).not.toHaveBeenCalled();
  });

  it('does not probe the saved provider after Settings confirms Off during access resolution', async () => {
    const classifierFetch = vi.fn(async () => Response.json({ answers: { probe } }));
    const { runtime, store } = makeRuntime({ classifierSource: 'typesafe', classifierFetch });
    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    store.readCustomEndpoint.mockImplementationOnce(() => {
      started.resolve();
      return resume.promise;
    });
    const pending = runtime.testClassifier();
    await started.promise;
    store.readClassifierSource.mockResolvedValue('off');
    await runtime.setClassifierSource('off');
    resume.resolve(null);

    const result = await pending;
    expect(classifierFetch).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('names the failure: HTTP status, timeout, unparsable answer, nothing usable', async () => {
    const http = makeRuntime({ classifierSource: 'typesafe', askError: Object.assign(new Error('Jev responded 401'), { status: 401 }) });
    expect(await http.runtime.testClassifier()).toMatchObject({ ok: false, reason: 'http', status: 401, source: 'typesafe' });
    const timeout = makeRuntime({ classifierSource: 'typesafe', askError: Object.assign(new Error('timed out'), { code: 'timeout' }) });
    expect(await timeout.runtime.testClassifier()).toMatchObject({ ok: false, reason: 'timeout' });
    const garbled = makeRuntime({ classifierSource: 'typesafe', answers: { probe: { nope: true } } });
    expect(await garbled.runtime.testClassifier()).toMatchObject({ ok: false, reason: 'unparsable' });
    const off = makeRuntime({ classifierSource: 'off' });
    expect(await off.runtime.testClassifier()).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('tests typed custom endpoint fields without saving them, reusing the saved key when the field is empty', async () => {
    const { runtime, jev, store } = makeRuntime({
      classifierSource: 'off',
      customEndpoint: { url: 'https://old.example/v1/decision', model: 'm', key: 'saved' },
      answers: { probe },
    });
    const result = await runtime.testClassifier({ url: 'https://new.example/v1/decision', model: 'jev-x', key: '' });
    expect(result).toMatchObject({ ok: true, source: 'custom', model: 'jev-x' });
    expect(jev.ask.mock.calls[0][1]).toMatchObject({ url: 'https://new.example/v1/decision', headers: { authorization: 'Bearer saved' } });
    expect(store.writeCustomEndpoint).not.toHaveBeenCalled();
  });

  it('refuses typed endpoints in enterprise mode', async () => {
    const { runtime } = makeRuntime({ enterprise: true });
    await expect(runtime.testClassifier({ url: 'https://x.example', model: 'm' })).rejects.toMatchObject({ status: 403 });
  });
});

describe('saved custom endpoint authorization', () => {
  const original = { url: 'https://old.example/decision', model: 'fixture' };
  const replacement = { ...original, url: 'https://new.example/decision' };
  const permission = { id: 'p1', action: 'read', resources: ['example.txt'] };
  const approved = () => Response.json({ answers: { ask: { noul: 0.01 }, kind: { choice: 'read_only' } } });
  const fixture = async (classifierFetch, run, options = {}) => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'routing-custom-test-'));
    const jev = createJevClient({ fetchImpl: classifierFetch });
    const runtime = createRoutingRuntime({
      dataDir, jev,
      buildOpenCodeUrl: () => 'http://localhost:1/',
      getOpenCodeAuthHeaders: () => ({}),
      enterpriseMode: () => false,
      readPinnedEndpoint: () => null,
      readOpenAI: async () => ({ status: 'api_key_required' }),
      readProviderKeys: () => ({}),
      ...options,
    });
    try {
      await runtime.setCustomEndpoint(original);
      await run(runtime, jev);
    } finally {
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  };

  it.each(['replace', 'delete'])('does not dispatch after Settings %ss the resolved endpoint without changing the pick', async (change) => {
    const classifierFetch = vi.fn(async () => Response.json({ answers: { probe: { choice: 'blue', confidence: 0.9 } } }));
    await fixture(classifierFetch, async (runtime, jev) => {
      const endpoint = await runtime.classifierEndpoint();
      const state = await (change === 'replace' ? runtime.setCustomEndpoint(replacement) : runtime.clearCustomEndpoint());
      expect(state.classification.selected).toBe('custom');

      const result = await jev.ask(buildProbeRequest(), endpoint).catch((error) => error.code);
      expect(classifierFetch.mock.calls.length).toBe(0);
      expect(result).toBe('classifier_unavailable');
      if (change === 'replace') {
        expect(await runtime.testClassifier()).toMatchObject({ ok: true });
        expect(classifierFetch.mock.calls.map(([url]) => url)).toEqual([replacement.url]);
      }
    });
  });

  it.each(['delete', 'off'])('rejects dispatch when Settings confirms %s while authorization waits on the old endpoint file', async (change) => {
    const classifierFetch = vi.fn(async () => Response.json({ answers: {} }));
    await fixture(classifierFetch, async (runtime, jev) => {
      const endpoint = await runtime.classifierEndpoint();
      const previousRead = Promise.withResolvers();
      const resume = Promise.withResolvers();
      const readFile = fs.readFile.bind(fs);
      let delay = true;
      const read = vi.spyOn(fs, 'readFile').mockImplementation(async (file, ...args) => {
        const previous = await readFile(file, ...args);
        if (delay && path.basename(file) === 'classifier-endpoint.json') {
          delay = false;
          previousRead.resolve();
          await resume.promise;
        }
        return previous;
      });
      const pending = jev.ask(buildProbeRequest(), endpoint).catch((error) => error.code);
      try {
        await previousRead.promise;
        if (change === 'delete') await runtime.clearCustomEndpoint();
        else await runtime.setClassifierSource('off');
      } finally {
        resume.resolve();
        read.mockRestore();
      }
      expect(await pending).toBe('classifier_unavailable');
      expect(classifierFetch.mock.calls.length).toBe(0);
    });
  });

  it('discards an approval returned by a custom endpoint replaced during the request', async () => {
    const sent = Promise.withResolvers();
    const response = Promise.withResolvers();
    const classifierFetch = vi.fn(async () => approved()).mockImplementationOnce(() => {
      sent.resolve();
      return response.promise;
    });
    await fixture(classifierFetch, async (runtime) => {
      const pending = runtime.evaluatePermission(permission);
      await sent.promise;
      await runtime.setCustomEndpoint(replacement);
      response.resolve(approved());

      await expect(pending).resolves.toEqual({ action: 'hold', unavailable: true });
      await expect(runtime.evaluatePermission(permission)).resolves.toMatchObject({ action: 'accept' });
      expect(classifierFetch.mock.calls.map(([url]) => url)).toEqual([original.url, replacement.url]);
    });
  });

  it('does not return a cached approval when the cached custom endpoint is deleted during access resolution', async () => {
    const classifierFetch = vi.fn(async () => approved());
    const readProviderKeys = vi.fn(async () => ({}));
    await fixture(classifierFetch, async (runtime) => {
      await expect(runtime.evaluatePermission(permission)).resolves.toMatchObject({ action: 'accept' });
      const started = Promise.withResolvers();
      const resume = Promise.withResolvers();
      readProviderKeys.mockImplementationOnce(() => {
        started.resolve();
        return resume.promise;
      });
      const pending = runtime.evaluatePermission(permission);
      await started.promise;
      await runtime.clearCustomEndpoint();
      resume.resolve({});

      await expect(pending).resolves.toEqual({ action: 'hold', unavailable: true });
      expect(classifierFetch).toHaveBeenCalledOnce();
    }, { readProviderKeys });
  });

  it('asks again when only the saved custom endpoint credential changes', async () => {
    const classifierFetch = vi.fn(async () => approved());
    const accept = { action: 'accept' };
    await fixture(classifierFetch, async (runtime) => {
      await expect(runtime.evaluatePermission(permission)).resolves.toMatchObject(accept);
      await expect(runtime.evaluatePermission(permission)).resolves.toMatchObject(accept);
      expect(classifierFetch).toHaveBeenCalledOnce();

      await runtime.setCustomEndpoint({ ...original, key: 'fictional-rotated-key' });
      await expect(runtime.evaluatePermission(permission)).resolves.toMatchObject(accept);
      expect(classifierFetch).toHaveBeenCalledTimes(2);
    });
  });
});
