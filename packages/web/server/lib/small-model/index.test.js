import fs from 'fs';
import { registerSmallModelRoutes } from './routes.js';
import http from 'node:http';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { GUEST_GENERATE_PROMPT_MAX, GUEST_GENERATE_SYSTEM_MAX, GUEST_GENERATE_TIMEOUT_MS } from '@openchamber/sdk';

// The settings override is read straight from disk, so without this the suite
// would resolve whatever small model the developer running it has configured.
const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'small-model-settings-'));
process.env.OPENCHAMBER_DATA_DIR = TEMP_DATA_DIR;

const { generateSmallModelText, describeSmallModel, listAuthenticatedProviders, setUnavailableRetryDelaysForTest, generationBudgetMs } = await import('./index.js');
const { configureOpenCodeRuntimeProviders, resetOpenCodeRuntimeProviders } = await import('./client.js');

// A real OpenCode stub over HTTP. The module talks to OpenCode through
// `@opencode/client`, so driving it with a socket exercises the same request
// shapes the running server sees — no module substitution involved.
const state = {
  models: [],
  modelsByDirectory: null,
  plugins: [{ id: 'core' }],
  providers: [],
  defaultModel: null,
  defaultResponse: undefined,
  // The model OpenCode's `title` agent carries from config, or null for none.
  titleModel: null,
  // OpenCode's config documents, from lowest to highest priority.
  configEntries: [],
  // OpenCode answers 404 for `title` while a cold location loads its agents.
  titleMissing: false,
  generate: () => ({ text: 'generated' }),
  requests: [],
  generateErrors: [],
  trustRefusal: false,
  trustAll: false,
  // Holds each /api/experimental/generate/text response open, so a client-side
  // deadline can fire mid-request.
  generateDelayMs: 0,
};

const MODEL = (overrides = {}) => ({
  id: 'claude-haiku-4-5',
  modelID: 'claude-haiku-4-5',
  providerID: 'anthropic',
  name: 'Claude Haiku',
  enabled: true,
  limit: { context: 8_000, output: 4_000 },
  ...overrides,
});

const LOCATION = { directory: '/proj', project: { id: 'p', directory: '/proj', canonical: '/proj' } };

let server;
let baseUrl;

const readBody = (req) => new Promise((resolve) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    try {
      resolve(raw ? JSON.parse(raw) : {});
    } catch {
      resolve({});
    }
  });
});

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const body = req.method === 'POST' ? await readBody(req) : {};
    state.requests.push({ method: req.method, path: url.pathname, body, headers: req.headers });
    const send = (payload) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    if (state.trustAll) {
      res.writeHead(403, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ code: 'opencode_trust_required', directory: '/proj', error: 'Trust required' }));
    }
    if (url.pathname === '/api/plugin') return send({ location: LOCATION, data: state.plugins });
    if (url.pathname === '/api/model') {
      const rawDir = req.headers['x-opencode-directory'];
      const dir = typeof rawDir === 'string' ? decodeURIComponent(rawDir) : '';
      const models = state.modelsByDirectory?.[dir] ?? state.models;
      return send({ location: LOCATION, data: models });
    }
    if (url.pathname === '/api/model/default') return send(state.defaultResponse ?? { location: LOCATION, data: state.defaultModel });
    if (url.pathname === '/api/provider') return send({ location: LOCATION, data: state.providers });
    if (url.pathname === '/api/config') return send(state.configEntries);
    if (url.pathname === '/api/agent/title') {
      if (state.titleMissing) {
        res.writeHead(404, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ _tag: 'AgentNotFoundError', agentID: 'title', message: 'Agent not found: title' }));
      }
      const agent = {
        id: 'title',
        name: 'Title',
        request: { settings: {}, headers: {}, body: {} },
        mode: 'primary',
        hidden: true,
        permissions: [],
      };
      if (state.titleModel) agent.model = state.titleModel;
      return send({ location: LOCATION, data: agent });
    }
    if (url.pathname === '/api/experimental/generate/text') {
      if (state.trustRefusal) {
        res.writeHead(403, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ code: 'opencode_trust_required', directory: '/proj', error: 'Trust required' }));
      }
      const error = state.generateErrors.shift();
      if (error) {
        res.writeHead({ ModelNotFoundError: 404, ServiceUnavailableError: 503 }[error._tag] ?? 400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(error));
      }
      if (state.generateDelayMs) await new Promise((resolve) => setTimeout(resolve, state.generateDelayMs));
      return send({ location: LOCATION, data: state.generate(body) });
    }
    res.writeHead(404).end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => {
  server?.close();
  fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
});

beforeEach(() => {
  state.models = [MODEL()];
  state.modelsByDirectory = null;
  state.plugins = [{ id: 'core' }];
  state.providers = [{ id: 'anthropic', name: 'Anthropic', activation: 'auto', package: 'x' }];
  state.defaultModel = MODEL();
  state.defaultResponse = undefined;
  state.titleModel = null;
  state.titleMissing = false;
  state.configEntries = [];
  state.generate = () => ({ text: 'generated' });
  state.requests = [];
  state.generateErrors = [];
  state.trustRefusal = false;
  state.trustAll = false;
  state.generateDelayMs = 0;
  configureOpenCodeRuntimeProviders({
    buildOpenCodeUrl: (requestPath) => `${baseUrl}${requestPath.startsWith('/') ? requestPath : `/${requestPath}`}`,
    getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic test' }),
  });
  resetOpenCodeRuntimeProviders();
});

const lastGenerate = () => state.requests.filter((entry) => entry.path === '/api/experimental/generate/text').at(-1);

describe('generateSmallModelText', () => {
  const unavailable = {
    _tag: 'ModelNotFoundError',
    providerID: 'zai-coding-plan',
    modelID: 'glm-5.3-flash',
    message: 'Model not found: zai-coding-plan/glm-5.3-flash',
  };
  const options = { prompt: 'write a commit', model: 'zai-coding-plan/glm-5.3-flash' };

  beforeEach(() => setUnavailableRetryDelaysForTest([1, 1, 1]));
  afterEach(() => setUnavailableRetryDelaysForTest());

  it('retries a cold catalog with the same model and prompt', async () => {
    state.generateErrors = [unavailable];
    const result = await generateSmallModelText(options);
    expect(result.text).toBe('generated');
    const calls = state.requests.filter((entry) => entry.path === '/api/experimental/generate/text');
    expect(calls).toHaveLength(2);
    expect(calls[0].body).toEqual(calls[1].body);
  });

  it('keeps backing off while the plugin model loads', async () => {
    state.generateErrors = [unavailable, unavailable, unavailable];
    const result = await generateSmallModelText(options);
    expect(result.text).toBe('generated');
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(4);
  });

  it('reports persistent model unavailability once the backoff runs out', async () => {
    state.generateErrors = [unavailable, unavailable, unavailable, unavailable];
    await expect(generateSmallModelText(options)).rejects.toMatchObject({
      message: 'Model unavailable: zai-coding-plan/glm-5.3-flash', statusCode: 503, code: 'small-model-unavailable',
    });
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(4);
  });

  it('fails fast with guidance when a custom provider exists only in the project catalog', async () => {
    const globalDir = process.env.XDG_CONFIG_HOME
      ? path.join(process.env.XDG_CONFIG_HOME, 'opencode')
      : path.join(os.homedir(), '.config', 'opencode');
    const customModel = MODEL({ id: 'claude-sonnet-5-5', modelID: 'claude-sonnet-5-5', providerID: 'bonzai' });
    state.modelsByDirectory = {
      '/proj': [MODEL(), customModel],
      [globalDir]: [MODEL()],
    };
    const missing = {
      _tag: 'ModelNotFoundError',
      providerID: 'bonzai',
      modelID: 'claude-sonnet-5-5',
      message: 'Model not found: bonzai/claude-sonnet-5-5',
    };
    state.generateErrors = [missing, missing];
    await expect(generateSmallModelText({ prompt: 'walkthrough', directory: '/proj', model: 'bonzai/claude-sonnet-5-5' }))
      .rejects.toMatchObject({
        statusCode: 503,
        code: 'small-model-unavailable',
        message: expect.stringContaining('only configured in this project'),
      });
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(2);
  });

  it('recovers on retry when a project-only model reloads transiently', async () => {
    const globalDir = process.env.XDG_CONFIG_HOME
      ? path.join(process.env.XDG_CONFIG_HOME, 'opencode')
      : path.join(os.homedir(), '.config', 'opencode');
    const customModel = MODEL({ id: 'claude-sonnet-5-5', modelID: 'claude-sonnet-5-5', providerID: 'bonzai' });
    state.modelsByDirectory = {
      '/proj': [MODEL(), customModel],
      [globalDir]: [MODEL()],
    };
    state.generateErrors = [{
      _tag: 'ModelNotFoundError',
      providerID: 'bonzai',
      modelID: 'claude-sonnet-5-5',
      message: 'Model not found: bonzai/claude-sonnet-5-5',
    }];
    const result = await generateSmallModelText({ prompt: 'walkthrough', directory: '/proj', model: 'bonzai/claude-sonnet-5-5' });
    expect(result.text).toBe('generated');
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(2);
  });

  it('still retries a cold global catalog when the model is present in the global catalog', async () => {
    const globalDir = process.env.XDG_CONFIG_HOME
      ? path.join(process.env.XDG_CONFIG_HOME, 'opencode')
      : path.join(os.homedir(), '.config', 'opencode');
    const zaiModel = MODEL({ id: 'glm-5.3-flash', modelID: 'glm-5.3-flash', providerID: 'zai-coding-plan' });
    state.modelsByDirectory = {
      '/proj': [MODEL(), zaiModel],
      [globalDir]: [MODEL(), zaiModel],
    };
    state.generateErrors = [unavailable];
    const result = await generateSmallModelText({ ...options, directory: '/proj' });
    expect(result.text).toBe('generated');
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(2);
  });

  it('retries while the location plugins are still activating', async () => {
    state.generateErrors = [{ _tag: 'ServiceUnavailableError', service: 'plugin', message: 'Location plugins did not finish activating' }];
    const result = await generateSmallModelText(options);
    expect(result.text).toBe('generated');
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(2);
  });

  it('does not retry other invalid requests', async () => {
    state.generateErrors = [{ _tag: 'InvalidRequestError', message: 'Invalid prompt' }];
    await expect(generateSmallModelText(options)).rejects.toMatchObject({ message: 'Invalid prompt' });
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(1);
  });

  it('does not retry provider failures with the same message', async () => {
    state.generateErrors = [{ _tag: 'ServiceUnavailableError', message: unavailable.message }];
    await expect(generateSmallModelText(options)).rejects.toMatchObject({ _tag: 'ServiceUnavailableError' });
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(1);
  });

  it('cancels without sending the retry', async () => {
    setUnavailableRetryDelaysForTest();
    const controller = new AbortController();
    state.generateErrors = [unavailable];
    const pending = generateSmallModelText({ ...options, signal: controller.signal });
    const timer = setTimeout(() => controller.abort(), 100);
    try {
      await expect(pending).rejects.toThrow();
      expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(1);
    } finally {
      clearTimeout(timer);
    }
  });

  it('honors the timeout during the retry delay', async () => {
    setUnavailableRetryDelaysForTest();
    state.generateErrors = [unavailable];
    await expect(generateSmallModelText({ ...options, timeoutMs: 100 })).rejects.toThrow();
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(1);
  });

  it('reports a blown deadline as a 504 generation-timeout naming the model and budget', async () => {
    state.generateDelayMs = 2_500;
    // The explicit timeoutMs also proves override: the derived budget for this
    // small prompt would be ~60 s, so only the caller's 1 s deadline can fire.
    await expect(generateSmallModelText({ prompt: 'hi', directory: '/proj', timeoutMs: 1_000 }))
      .rejects.toMatchObject({
        statusCode: 504,
        code: 'generation-timeout',
        message: expect.stringContaining('anthropic/claude-haiku-4-5 did not finish within the 1s budget for this prompt size'),
      });
  });

  it('completes a request with a custom budget through the OpenCode client', async () => {
    state.generateDelayMs = 20;
    const signal = AbortSignal.timeout(360_000);
    await expect(generateSmallModelText({ prompt: 'hi', directory: '/proj', timeoutMs: 360_000, signal }))
      .resolves.toMatchObject({ text: 'generated' });
    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(1);
  });

  it('sends the prompt to /api/generate on the resolved model', async () => {
    const result = await generateSmallModelText({ prompt: 'summarize this', directory: '/proj' });

    // No provider to stay on and no Settings pick: OpenCode's default.
    expect(result).toMatchObject({ text: 'generated', providerID: 'anthropic', modelID: 'claude-haiku-4-5', source: 'default' });
    expect(lastGenerate().body).toEqual({
      prompt: 'summarize this',
      model: { id: 'claude-haiku-4-5', providerID: 'anthropic' },
    });
  });

  it('scopes the request to the directory', async () => {
    await generateSmallModelText({ prompt: 'hi', directory: '/proj/sub dir' });

    expect(lastGenerate().headers['x-opencode-directory']).toBe(encodeURIComponent('/proj/sub dir'));
  });

  // The model lists are read through a location; without a directory OpenCode
  // would start its own working directory, MCP servers included.
  it('scopes a request without a directory to the server default', async () => {
    configureOpenCodeRuntimeProviders({
      buildOpenCodeUrl: (requestPath) => `${baseUrl}${requestPath.startsWith('/') ? requestPath : `/${requestPath}`}`,
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic test' }),
      getDefaultDirectory: () => '/last/project',
    });

    await generateSmallModelText({ prompt: 'hi' });

    const unscoped = state.requests.filter((entry) => entry.headers['x-opencode-directory'] !== encodeURIComponent('/last/project'));
    expect(unscoped).toEqual([]);
  });

  it('leads the prompt with the system instructions', async () => {
    await generateSmallModelText({ prompt: 'the task', system: 'you are terse', directory: '/proj' });

    expect(lastGenerate().body.prompt).toBe('you are terse\n\nthe task');
  });

  it('honours an explicit request model', async () => {
    const result = await generateSmallModelText({ prompt: 'hi', model: 'openai/gpt-5.6-luna', directory: '/proj' });

    expect(result.source).toBe('request');
    expect(lastGenerate().body.model).toEqual({ id: 'gpt-5.6-luna', providerID: 'openai' });
  });

  it('forwards a default envelope id without inventing a provider', async () => {
    state.defaultResponse = { location: LOCATION, data: null, id: 'model' };

    const result = await generateSmallModelText({ prompt: 'hi' });

    expect(result).toMatchObject({ modelID: 'model', providerID: undefined, source: 'default' });
    expect(lastGenerate().body.model).toEqual({ id: 'model' });
  });

  it('forwards unchecked identifiers and uses the default directory for non-strings', async () => {
    const result = await generateSmallModelText({
      prompt: 'hi',
      directory: 17,
      preferredProviderID: 23,
      preferredModelID: { name: 'model' },
    });

    expect(result).toMatchObject({ providerID: 23, modelID: { name: 'model' }, source: 'session-model' });
    expect(lastGenerate().body.model).toEqual({ providerID: 23, id: { name: 'model' } });
    expect(lastGenerate().headers['x-opencode-directory']).toBeUndefined();
  });

  it('keeps the malformed generation-text fallback', async () => {
    state.generate = () => ({ text: 17 });
    expect((await generateSmallModelText({ prompt: 'hi' })).text).toBe('');
  });

  it('sends an explicit Claude Code model like any other', async () => {
    const result = await generateSmallModelText({ prompt: 'hi', model: 'claude-code/haiku', directory: '/proj' });

    expect(result).toMatchObject({ providerID: 'claude-code', modelID: 'haiku', source: 'request' });
    expect(lastGenerate().body.model).toEqual({ id: 'haiku', providerID: 'claude-code' });
  });

  it('falls back to the session model when its provider has no small one', async () => {
    const result = await generateSmallModelText({
      prompt: 'hi',
      directory: '/proj',
      preferredProviderID: 'openai',
      preferredModelID: 'gpt-5.6-luna',
    });

    expect(result).toMatchObject({ providerID: 'openai', modelID: 'gpt-5.6-luna', source: 'session-model' });
  });

  it('prefers the small model of the session provider over the session model itself', async () => {
    state.models = [
      MODEL({ id: 'claude-sonnet-5', modelID: 'claude-sonnet-5', family: 'claude-sonnet' }),
      MODEL({ id: 'claude-haiku-4-5', modelID: 'claude-haiku-4-5', family: 'claude-haiku', time: { released: 1 } }),
      MODEL({ id: 'claude-haiku-5', modelID: 'claude-haiku-5', family: 'claude-haiku', time: { released: 2 } }),
      MODEL({ id: 'claude-haiku-6', modelID: 'claude-haiku-6', family: 'claude-haiku', time: { released: 3 }, status: 'beta' }),
      MODEL({ id: 'gpt-5.6-luna', modelID: 'gpt-5.6-luna', providerID: 'openai', family: 'gpt-luna' }),
    ];

    const result = await generateSmallModelText({
      prompt: 'hi',
      directory: '/proj',
      preferredProviderID: 'anthropic',
      preferredModelID: 'claude-sonnet-5',
    });

    // Newest active haiku of the session provider; the other provider's
    // gpt-luna ranks higher in the family list but is another subscription.
    expect(result).toMatchObject({ providerID: 'anthropic', modelID: 'claude-haiku-5', source: 'session-provider-small' });
    expect(lastGenerate().body.model).toEqual({ id: 'claude-haiku-5', providerID: 'anthropic' });
  });

  it('never takes a small model from another connected provider', async () => {
    state.models = [
      MODEL({ id: 'claude-sonnet-5', modelID: 'claude-sonnet-5', family: 'claude-sonnet' }),
      MODEL({ id: 'gemini-3.6-flash', modelID: 'gemini-3.6-flash', providerID: 'google', family: 'gemini-flash' }),
    ];
    state.defaultModel = state.models[0];

    // Anthropic has no small family here, yet the connected Google flash is
    // not someone's pick for this content.
    const withProvider = await generateSmallModelText({
      prompt: 'hi',
      directory: '/proj',
      preferredProviderID: 'anthropic',
      preferredModelID: 'claude-sonnet-5',
    });
    expect(withProvider).toMatchObject({ providerID: 'anthropic', modelID: 'claude-sonnet-5', source: 'session-model' });

    const withoutProvider = await generateSmallModelText({ prompt: 'hi', directory: '/proj' });
    expect(withoutProvider).toMatchObject({ providerID: 'anthropic', modelID: 'claude-sonnet-5', source: 'default' });
    expect(state.requests.some((entry) => entry.body?.model?.providerID === 'google')).toBe(false);
  });

  it('reads the family from the model id when the catalog has none (custom provider)', async () => {
    state.models = [
      MODEL({ id: 'my-big-model', modelID: 'my-big-model', providerID: 'my-proxy' }),
      MODEL({ id: 'gemini-3.6-flash', modelID: 'gemini-3.6-flash', providerID: 'my-proxy' }),
      MODEL({ id: 'gpt-5.4-nano', modelID: 'gpt-5.4-nano', providerID: 'my-proxy' }),
    ];

    const result = await generateSmallModelText({
      prompt: 'hi',
      directory: '/proj',
      preferredProviderID: 'my-proxy',
      preferredModelID: 'my-big-model',
    });

    expect(result).toMatchObject({ providerID: 'my-proxy', modelID: 'gemini-3.6-flash', source: 'session-provider-small' });
  });

  it('counts every lab\'s flash as a flash, keeps a session already on a small model, and ranks flash before luna', async () => {
    state.models = [
      MODEL({ id: 'deepseek-v4-pro', modelID: 'deepseek-v4-pro', providerID: 'deepseek', family: 'deepseek-thinking' }),
      MODEL({ id: 'deepseek-v4.1-flash', modelID: 'deepseek-v4.1-flash', providerID: 'deepseek', family: 'deepseek-flash' }),
      MODEL({ id: 'glm-5.3', modelID: 'glm-5.3', providerID: 'zai', family: 'glm' }),
      MODEL({ id: 'glm-5.3-flash', modelID: 'glm-5.3-flash', providerID: 'zai', family: 'glm-flash' }),
      MODEL({ id: 'mimo-v2.6-pro', modelID: 'mimo-v2.6-pro', providerID: 'xiaomi', family: 'mimo' }),
      MODEL({ id: 'mimo-v2.6-flash', modelID: 'mimo-v2.6-flash', providerID: 'xiaomi', family: 'mimo' }),
      MODEL({ id: 'kimi-k3', modelID: 'kimi-k3', providerID: 'gateway', family: 'kimi-k3' }),
      MODEL({ id: 'deepseek-v4.1-flash', modelID: 'deepseek-v4.1-flash', providerID: 'gateway', family: 'deepseek-flash' }),
      MODEL({ id: 'glm-5.3-flash', modelID: 'glm-5.3-flash', providerID: 'gateway', family: 'glm-flash', time: { released: 2 } }),
      MODEL({ id: 'gpt-6-luna', modelID: 'gpt-6-luna', providerID: 'gateway', family: 'gpt-luna', time: { released: 3 } }),
      MODEL({ id: 'claude-sonnet-5', modelID: 'claude-sonnet-5', providerID: 'luna-only', family: 'claude-sonnet' }),
      MODEL({ id: 'gpt-6-luna', modelID: 'gpt-6-luna', providerID: 'luna-only', family: 'gpt-luna' }),
    ];

    const pick = (providerID, modelID) => generateSmallModelText({ prompt: 'hi', directory: '/proj', preferredProviderID: providerID, preferredModelID: modelID });

    expect(await pick('deepseek', 'deepseek-v4-pro')).toMatchObject({ modelID: 'deepseek-v4.1-flash', source: 'session-provider-small' });
    expect(await pick('zai', 'glm-5.3')).toMatchObject({ modelID: 'glm-5.3-flash', source: 'session-provider-small' });
    expect(await pick('xiaomi', 'mimo-v2.6-pro')).toMatchObject({ modelID: 'mimo-v2.6-flash', source: 'session-provider-small' });
    expect(await pick('gateway', 'deepseek-v4.1-flash')).toMatchObject({ modelID: 'deepseek-v4.1-flash', source: 'session-model' });
    expect(await pick('gateway', 'kimi-k3')).toMatchObject({ modelID: 'glm-5.3-flash', source: 'session-provider-small' });
    expect(await pick('luna-only', 'claude-sonnet-5')).toMatchObject({ modelID: 'gpt-6-luna', source: 'session-provider-small' });
  });

  it('moves past a small session model that OpenCode reports unusable', async () => {
    state.models = [
      MODEL({ id: 'claude-haiku-4-5', modelID: 'claude-haiku-4-5', family: 'claude-haiku', enabled: false }),
      MODEL({ id: 'claude-haiku-4-6', modelID: 'claude-haiku-4-6', family: 'claude-haiku', status: 'deprecated' }),
      MODEL({ id: 'claude-haiku-5', modelID: 'claude-haiku-5', family: 'claude-haiku', capabilities: { input: ['image'], output: ['image'] } }),
      MODEL({ id: 'claude-haiku-5-5', modelID: 'claude-haiku-5-5', family: 'claude-haiku' }),
    ];
    for (const modelID of ['claude-haiku-4-5', 'claude-haiku-4-6', 'claude-haiku-5']) {
      expect(await generateSmallModelText({ prompt: 'hi', directory: '/proj', preferredProviderID: 'anthropic', preferredModelID: modelID }))
        .toMatchObject({ modelID: 'claude-haiku-5-5', source: 'session-provider-small' });
    }
  });

  it('picks Claude Code haiku as the small model like any other provider', async () => {
    state.models = [MODEL({ id: 'haiku', modelID: 'haiku', providerID: 'claude-code', family: 'claude-haiku' })];

    const result = await generateSmallModelText({ prompt: 'hi', directory: '/proj', preferredProviderID: 'claude-code' });

    expect(result).toMatchObject({ providerID: 'claude-code', modelID: 'haiku', source: 'session-provider-small' });
  });

  it('ignores a disabled small model and falls back to the session model', async () => {
    state.models = [
      MODEL({ id: 'claude-sonnet-5', modelID: 'claude-sonnet-5', family: 'claude-sonnet' }),
      MODEL({ id: 'claude-haiku-5', modelID: 'claude-haiku-5', family: 'claude-haiku', enabled: false }),
    ];

    const result = await generateSmallModelText({
      prompt: 'hi',
      directory: '/proj',
      preferredProviderID: 'anthropic',
      preferredModelID: 'claude-sonnet-5',
    });

    expect(result).toMatchObject({ providerID: 'anthropic', modelID: 'claude-sonnet-5', source: 'session-model' });
  });

  it('sends a session title to the small model configured for OpenCode', async () => {
    state.titleModel = { id: 'gpt-5-mini', providerID: 'openai' };

    const result = await generateSmallModelText({
      prompt: 'hi',
      directory: '/proj',
      preferredProviderID: 'anthropic',
      preferredModelID: 'claude-haiku-4-5',
    });

    // Configured on purpose, so it may leave the session provider the way
    // OpenCode's own titles do.
    expect(result).toMatchObject({ providerID: 'openai', modelID: 'gpt-5-mini', source: 'config' });
    expect(lastGenerate().body.model).toEqual({ id: 'gpt-5-mini', providerID: 'openai' });
  });

  it('sends the thinking variant a caller names with its own model', async () => {
    state.models = [MODEL({ variants: [{ id: 'low' }, { id: 'high' }] })];

    const result = await generateSmallModelText({
      prompt: 'hi', directory: '/proj', model: 'anthropic/claude-haiku-4-5', variant: 'high',
    });
    expect(result).toMatchObject({ providerID: 'anthropic', modelID: 'claude-haiku-4-5', source: 'request' });
    expect(lastGenerate().body.model).toEqual({ id: 'claude-haiku-4-5', providerID: 'anthropic', variant: 'high' });
  });

  it('sends the thinking variant saved beside the small model override', async () => {
    state.models = [MODEL({ variants: [{ id: 'low' }, { id: 'high' }] })];
    fs.writeFileSync(
      path.join(TEMP_DATA_DIR, 'settings.json'),
      JSON.stringify({
        smallModelUseDefault: false,
        smallModelOverride: 'anthropic/claude-haiku-4-5',
        smallModelVariant: 'high',
      }),
    );

    try {
      const result = await generateSmallModelText({ prompt: 'hi', directory: '/proj' });
      expect(result).toMatchObject({ providerID: 'anthropic', modelID: 'claude-haiku-4-5', source: 'settings' });
      expect(lastGenerate().body.model).toEqual({
        id: 'claude-haiku-4-5',
        providerID: 'anthropic',
        variant: 'high',
      });
    } finally {
      fs.rmSync(path.join(TEMP_DATA_DIR, 'settings.json'), { force: true });
    }
  });

  it('reads the saved variant from the profile preferences file', async () => {
    state.models = [MODEL({ variants: [{ id: 'high' }] })];
    const preferencesPath = path.join(TEMP_DATA_DIR, 'preferences.json');
    fs.writeFileSync(
      preferencesPath,
      JSON.stringify({
        version: 1,
        fields: {
          smallModelUseDefault: { value: false, updatedAt: 1 },
          smallModelOverride: { value: 'anthropic/claude-haiku-4-5', updatedAt: 1 },
          smallModelVariant: { value: 'high', updatedAt: 1 },
        },
      }),
    );

    try {
      await generateSmallModelText({ prompt: 'hi', directory: '/proj' });
      expect(lastGenerate().body.model).toEqual({
        id: 'claude-haiku-4-5',
        providerID: 'anthropic',
        variant: 'high',
      });
    } finally {
      fs.rmSync(preferencesPath, { force: true });
    }
  });

  it('drops a saved variant the catalog does not list for the model', async () => {
    state.models = [MODEL({ variants: [{ id: 'low' }] })];
    fs.writeFileSync(
      path.join(TEMP_DATA_DIR, 'settings.json'),
      JSON.stringify({
        smallModelUseDefault: false,
        smallModelOverride: 'anthropic/claude-haiku-4-5',
        smallModelVariant: 'high',
      }),
    );

    try {
      await generateSmallModelText({ prompt: 'hi', directory: '/proj' });
      expect(lastGenerate().body.model).toEqual({ id: 'claude-haiku-4-5', providerID: 'anthropic' });
    } finally {
      fs.rmSync(path.join(TEMP_DATA_DIR, 'settings.json'), { force: true });
    }
  });

  it('drops a saved variant when the known model lists no variants', async () => {
    state.models = [MODEL()];
    fs.writeFileSync(
      path.join(TEMP_DATA_DIR, 'settings.json'),
      JSON.stringify({
        smallModelUseDefault: false,
        smallModelOverride: 'anthropic/claude-haiku-4-5',
        smallModelVariant: 'high',
      }),
    );

    try {
      await generateSmallModelText({ prompt: 'hi', directory: '/proj' });
      expect(lastGenerate().body.model).toEqual({ id: 'claude-haiku-4-5', providerID: 'anthropic' });
    } finally {
      fs.rmSync(path.join(TEMP_DATA_DIR, 'settings.json'), { force: true });
    }
  });

  it('treats a malformed variant dictionary as no variants', async () => {
    state.models = [MODEL({ variants: { constructor: { id: 'high' } } })];

    await generateSmallModelText({ prompt: 'hi', model: 'anthropic/claude-haiku-4-5', variant: 'high' });

    expect(lastGenerate().body.model).toEqual({ id: 'claude-haiku-4-5', providerID: 'anthropic' });
  });

  it('keeps a saved variant when the catalog does not know the model', async () => {
    state.models = [];
    fs.writeFileSync(
      path.join(TEMP_DATA_DIR, 'settings.json'),
      JSON.stringify({
        smallModelUseDefault: false,
        smallModelOverride: 'anthropic/claude-haiku-4-5',
        smallModelVariant: 'high',
      }),
    );

    try {
      await generateSmallModelText({ prompt: 'hi', directory: '/proj' });
      expect(lastGenerate().body.model).toEqual({
        id: 'claude-haiku-4-5',
        providerID: 'anthropic',
        variant: 'high',
      });
    } finally {
      fs.rmSync(path.join(TEMP_DATA_DIR, 'settings.json'), { force: true });
    }
  });

  it('ignores the saved variant while the default small model is used', async () => {
    state.models = [MODEL({ variants: [{ id: 'high' }] })];
    state.defaultModel = state.models[0];
    fs.writeFileSync(
      path.join(TEMP_DATA_DIR, 'settings.json'),
      JSON.stringify({
        smallModelUseDefault: true,
        smallModelOverride: 'openai/gpt-5.6-luna',
        smallModelVariant: 'high',
      }),
    );

    try {
      const result = await generateSmallModelText({ prompt: 'hi', directory: '/proj' });
      expect(result).toMatchObject({ providerID: 'anthropic', modelID: 'claude-haiku-4-5', source: 'default' });
      expect(lastGenerate().body.model).toEqual({ id: 'claude-haiku-4-5', providerID: 'anthropic' });
    } finally {
      fs.rmSync(path.join(TEMP_DATA_DIR, 'settings.json'), { force: true });
    }
  });

  it('sends the thinking variant on OpenCode\'s title agent model', async () => {
    state.titleModel = { id: 'gpt-5-mini', providerID: 'openai', variant: 'low' };
    state.models = [MODEL({
      id: 'gpt-5-mini',
      modelID: 'gpt-5-mini',
      providerID: 'openai',
      variants: [{ id: 'low' }],
    })];

    const result = await generateSmallModelText({
      prompt: 'hi',
      directory: '/proj',
      preferredProviderID: 'anthropic',
      preferredModelID: 'claude-haiku-4-5',
    });

    expect(result).toMatchObject({ providerID: 'openai', modelID: 'gpt-5-mini', source: 'config' });
    expect(lastGenerate().body.model).toEqual({
      id: 'gpt-5-mini',
      providerID: 'openai',
      variant: 'low',
    });
  });

  // A commit message or a spoken summary names the composer's provider and
  // model; OpenCode's default (its first available model when none is set)
  // can be another provider's.
  it('takes the composer model, not OpenCode\'s default from another provider', async () => {
    state.models = [
      MODEL({ id: 'claude-opus-5', modelID: 'claude-opus-5', family: 'claude-opus' }),
      MODEL({ id: 'gpt-5.6', modelID: 'gpt-5.6', providerID: 'openai', family: 'gpt' }),
    ];
    state.defaultModel = state.models[1];

    const result = await generateSmallModelText({
      prompt: 'hi',
      directory: '/proj',
      preferredProviderID: 'anthropic',
      preferredModelID: 'claude-opus-5',
    });

    expect(result).toMatchObject({ providerID: 'anthropic', modelID: 'claude-opus-5', source: 'session-model' });
    expect(state.requests.some((entry) => entry.body?.model?.providerID === 'openai')).toBe(false);
  });

  it('keeps OpenCode\'s default when it is on the named provider', async () => {
    state.models = [MODEL({ id: 'claude-opus-5', modelID: 'claude-opus-5', family: 'claude-opus' })];
    state.defaultModel = state.models[0];

    const result = await generateSmallModelText({ prompt: 'hi', directory: '/proj', preferredProviderID: 'anthropic' });

    expect(result).toMatchObject({ providerID: 'anthropic', modelID: 'claude-opus-5', source: 'default' });
  });

  it('refuses rather than switch provider when the session has no model of its own', async () => {
    await expect(generateSmallModelText({
      prompt: 'hi',
      directory: '/proj',
      preferredProviderID: 'openai',
    })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('reports a missing OpenCode as no small model', async () => {
    configureOpenCodeRuntimeProviders(null);

    await expect(generateSmallModelText({ prompt: 'hi', directory: '/proj' }))
      .rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('oversized input', () => {
  // 8k context leaves 4k input tokens after the default output reserve → 16k chars.
  const huge = (overrides = {}) => ({ prompt: 'x'.repeat(20_000), directory: '/proj', ...overrides });

  it('truncates and flags the response by default', async () => {
    const result = await generateSmallModelText(huge());

    expect(result.inputTruncated).toBe(true);
    const sent = lastGenerate().body.prompt;
    expect(sent.length).toBeLessThan(20_000);
    expect(sent.endsWith('…')).toBe(true);
  });

  it('refuses without calling the model when the caller cannot survive truncation', async () => {
    await expect(generateSmallModelText(huge({ onOverflow: 'error' }))).rejects.toMatchObject({
      statusCode: 413,
      code: 'context-too-small',
      requiredChars: 20_000,
      availableChars: 16_000,
    });

    expect(lastGenerate()).toBeUndefined();
  });

  it('reserves exactly the requested output budget from the input allowance', async () => {
    state.models = [MODEL({ limit: { context: 100_000, output: 32_000 } })];
    state.defaultModel = state.models[0];

    await expect(generateSmallModelText({
      prompt: 'x'.repeat(304_001),
      directory: '/proj',
      maxOutputTokens: 24_000,
      onOverflow: 'error',
    })).rejects.toMatchObject({ code: 'context-too-small', availableChars: 304_000 });
  });

  it('falls back to a conservative context when OpenCode does not list the model', async () => {
    state.models = [];

    await expect(generateSmallModelText({ prompt: 'x'.repeat(300_000), directory: '/proj', onOverflow: 'error' }))
      .rejects.toMatchObject({ availableChars: 60_000 * 4 });
  });
});

// Issue #5873: 4 chars/token let a diff of 1.1M tokens through to a 1M model.
describe('input the model cannot take', () => {
  const CODE = 'if (row.id !== null) { return items[0]?.map((x) => x + 1); }\n';
  const withLimit = (limit) => {
    state.models = [MODEL({ limit })];
    state.defaultModel = state.models[0];
  };
  const generate = (overrides) => generateSmallModelText({ directory: '/proj', ...overrides });

  it('refuses code that passes 4 chars/token and cannot fit the context', async () => {
    withLimit({ context: 100_000, output: 4_000 });
    const prompt = CODE.repeat(6_000);

    await expect(generate({ prompt, onOverflow: 'error' })).rejects.toMatchObject({ code: 'context-too-small', requiredChars: prompt.trim().length });
    expect(lastGenerate()).toBeUndefined();
  });

  it('keeps sending a prompt that fits the context by eating into the requested reserve', async () => {
    withLimit({ context: 100_000, output: 32_000 });
    const prompt = CODE.repeat(4_000).trim();

    await generate({ prompt, maxOutputTokens: 25_000, onOverflow: 'error' });
    expect(lastGenerate().body.prompt).toBe(prompt);
  });

  it('keeps English prose whole up to 4 chars/token', async () => {
    withLimit({ context: 100_000, output: 4_000 });
    const prompt = 'The reader opens the panel and looks through every changed file before merging the request. '.repeat(4_100).trim();

    expect((await generate({ prompt })).inputTruncated).toBeUndefined();
    expect(lastGenerate().body.prompt).toBe(prompt);
  });

  it('honours the input limit a model declares below its context', async () => {
    withLimit({ context: 1_050_000, input: 20_000, output: 128_000 });

    await expect(generate({ prompt: CODE.repeat(2_000), onOverflow: 'error' })).rejects.toMatchObject({ code: 'context-too-small' });
  });

  it('counts the system and schema text against the cap', async () => {
    withLimit({ context: 1_050_000, input: 20_000 });
    const prompt = CODE.repeat(800);

    await generate({ prompt, onOverflow: 'error' });
    await expect(generate({ prompt, system: CODE.repeat(800), onOverflow: 'error' })).rejects.toMatchObject({ code: 'context-too-small' });
  });

  it('keeps the part of a long run that fits', async () => {
    withLimit({ context: 1_050_000, input: 4_000 });

    expect((await generate({ prompt: '7'.repeat(14_000) })).inputTruncated).toBe(true);
    expect(lastGenerate().body.prompt.length).toBeGreaterThan(10_000);
  });

  it('truncates a Chinese prompt to what fits', async () => {
    withLimit({ context: 20_000, output: 4_000 });
    const result = await generate({ prompt: '这份差异超出了模型可读取的长度'.repeat(4_000) });

    expect(result.inputTruncated).toBe(true);
    expect(lastGenerate().body.prompt.length).toBeLessThan(40_000);
  });

  it.each([
    "This model's maximum context length is 1048576 tokens. However, you requested 1088253 tokens (1088253 in the messages, 0 in the completion). Please reduce the length of the messages or completion.",
    'prompt is too long: 215000 tokens > 200000 maximum',
    'Request exceeds the maximum size',
    'Requested token count of 4330 exceeds the limit of 4096',
    'prompt token count of 140000 exceeds the limit of 128000',
  ])('reports a provider overflow as its own failure: %s', async (message) => {
    state.generateErrors = [{ _tag: 'ProviderRequestError', providerID: 'anthropic', reason: 'invalid_request', status: 400, message }];

    const error = await generate({ prompt: 'hi', onOverflow: 'error' }).catch((caught) => caught);
    expect(error).toMatchObject({ statusCode: 413, code: 'context-too-small' });
    expect(error.message).not.toContain(message);
    expect(error.requiredChars).toBeUndefined();
  });

  it('does not resend a short prompt as an empty one', async () => {
    state.generateErrors = [{ _tag: 'ProviderRequestError', reason: 'invalid_request', status: 400, message: 'prompt is too long' }];

    await expect(generate({ prompt: '9', system: CODE.repeat(50) })).rejects.toMatchObject({ code: 'context-too-small' });
    expect(state.requests.filter((entry) => entry.body?.prompt)).toHaveLength(1);
  });

  it('clips further for a caller that accepts it when the provider counts more tokens', async () => {
    state.generateErrors = [1, 2].map(() => ({ _tag: 'ProviderRequestError', reason: 'invalid_request', status: 400, message: 'prompt is too long' }));
    const result = await generate({ prompt: 'x'.repeat(8_000), system: 'Summarize.' });

    expect(result).toMatchObject({ text: 'generated', inputTruncated: true });
    expect(lastGenerate().body.prompt).toMatch(/^Summarize\.\n\nx+…$/);
    expect(lastGenerate().body.prompt.length).toBeLessThan(8_000 * 0.6);
  });

  it.each([
    { reason: 'rate_limit', status: 429, message: 'Too many tokens, please wait before trying again' },
    { reason: 'invalid_request', status: 400, message: "'messages' must contain the word 'json'" },
  ])('leaves other refusals alone: $message', async (failure) => {
    state.generateErrors = [{ _tag: 'ProviderRequestError', providerID: 'anthropic', ...failure }];

    await expect(generate({ prompt: 'hi' })).rejects.toMatchObject({ reason: failure.reason, status: failure.status });
  });
});

describe('generationBudgetMs', () => {
  it('keeps small prompts at the historical 60 s base', () => {
    expect(generationBudgetMs(0)).toBe(60_000);
    // A few hundred chars — a title, a commit message without diffs — sits
    // within a breath of the old flat default.
    expect(generationBudgetMs(400)).toBe(64_000);
  });

  it('covers the ~43 KB commit-message diff from issue #5017 (~11k tokens)', () => {
    // ~490 s: well above the 1.5-2 min prefill the issue measured on 4 GB-VRAM
    // local models, and far above the flat 60 s that always killed the request.
    const budget = generationBudgetMs(43_000);
    expect(budget).toBe(60_000 + 10_750 * 40);
    expect(budget).toBeGreaterThan(120_000);
  });

  it('caps at the 900 s walkthrough ceiling', () => {
    expect(generationBudgetMs(10_000_000)).toBe(900_000);
  });

  it('finishes before an extension stops waiting for the largest guest request', () => {
    // The SDK's guest wait must outlast this deadline, or the guest gives up
    // while the model still works and the answer is thrown away. Changing the
    // formula here fails this test instead of silently breaking that order.
    const budget = generationBudgetMs(GUEST_GENERATE_PROMPT_MAX + GUEST_GENERATE_SYSTEM_MAX);
    expect(budget).toBe(780_000);
    expect(budget).toBeLessThan(GUEST_GENERATE_TIMEOUT_MS);
  });
});

describe('structured output', () => {
  const schema = { type: 'object', properties: { title: { type: 'string' } } };

  it('puts the schema in the prompt and returns the parsed JSON text', async () => {
    state.generate = () => ({ text: '{"title":"ok"}' });

    const result = await generateSmallModelText({ prompt: 'describe', directory: '/proj', responseSchema: schema });

    expect(result.text).toBe('{"title":"ok"}');
    expect(lastGenerate().body.prompt).toContain('Reply with JSON matching this schema and nothing else:');
    expect(lastGenerate().body.prompt).toContain('"title"');
  });

  it('tolerates a json fence', async () => {
    state.generate = () => ({ text: '```json\n{"title":"ok"}\n```' });

    const result = await generateSmallModelText({ prompt: 'describe', directory: '/proj', responseSchema: schema });

    expect(JSON.parse(result.text)).toEqual({ title: 'ok' });
  });

  it('retries once when the reply is not JSON', async () => {
    let calls = 0;
    state.generate = () => {
      calls += 1;
      return { text: calls === 1 ? 'Sure! Here you go.' : '{"title":"ok"}' };
    };

    const result = await generateSmallModelText({ prompt: 'describe', directory: '/proj', responseSchema: schema });

    expect(calls).toBe(2);
    expect(result.text).toBe('{"title":"ok"}');
  });

  it('gives up with structured-output-unsupported after the retry', async () => {
    state.generate = () => ({ text: 'I cannot do that.' });

    await expect(generateSmallModelText({ prompt: 'describe', directory: '/proj', responseSchema: schema }))
      .rejects.toMatchObject({ statusCode: 422, code: 'structured-output-unsupported' });

    expect(state.requests.filter((entry) => entry.path === '/api/experimental/generate/text')).toHaveLength(2);
  });
});

describe('describeSmallModel', () => {
  it('reports the default model and its budget', async () => {
    const described = await describeSmallModel({ directory: '/proj' });

    expect(described).toMatchObject({
      providerID: 'anthropic',
      modelID: 'claude-haiku-4-5',
      source: 'default',
      inputCharBudget: 16_000,
      contextTokens: 8_000,
      contextKnown: true,
      hasLogin: true,
      outputTokenLimit: 4_000,
      // /api/generate has no structured-output mode, so the capability is
      // never a settled `false` — callers must try it.
      structuredOutput: null,
    });
  });

  it('reports the override model instead of the default', async () => {
    fs.writeFileSync(
      path.join(TEMP_DATA_DIR, 'settings.json'),
      JSON.stringify({ smallModelUseDefault: false, smallModelOverride: 'openai/gpt-5.6-luna' }),
    );

    try {
      const described = await describeSmallModel({ directory: '/proj' });
      expect(described).toMatchObject({ providerID: 'openai', modelID: 'gpt-5.6-luna', source: 'settings' });
    } finally {
      fs.rmSync(path.join(TEMP_DATA_DIR, 'settings.json'), { force: true });
    }
  });

  it('reports the override thinking variant', async () => {
    state.models = [MODEL({ variants: [{ id: 'low' }, { id: 'high' }] })];
    fs.writeFileSync(
      path.join(TEMP_DATA_DIR, 'settings.json'),
      JSON.stringify({
        smallModelUseDefault: false,
        smallModelOverride: 'anthropic/claude-haiku-4-5',
        smallModelVariant: 'high',
      }),
    );

    try {
      const described = await describeSmallModel({ directory: '/proj' });
      expect(described).toMatchObject({
        providerID: 'anthropic',
        modelID: 'claude-haiku-4-5',
        variant: 'high',
        source: 'settings',
      });
    } finally {
      fs.rmSync(path.join(TEMP_DATA_DIR, 'settings.json'), { force: true });
    }
  });

  it('reports the small model configured for OpenCode before its own pick', async () => {
    state.titleModel = { id: 'gpt-5-mini', providerID: 'openai' };

    const described = await describeSmallModel({ directory: '/proj', preferredProviderID: 'anthropic' });

    expect(described).toMatchObject({ providerID: 'openai', modelID: 'gpt-5-mini', source: 'config' });
    const agentRead = state.requests.find((entry) => entry.path === '/api/agent/title');
    expect(agentRead.headers['x-opencode-directory']).toBe(encodeURIComponent('/proj'));
  });

  it('skips a configured small model whose provider has lost its login', async () => {
    state.titleModel = { id: 'gpt-5-mini', providerID: 'openai' };
    state.models = [
      MODEL({ id: 'gpt-5-mini', modelID: 'gpt-5-mini', providerID: 'openai', enabled: false }),
      MODEL({ family: 'claude-haiku' }),
    ];

    const described = await describeSmallModel({ directory: '/proj', preferredProviderID: 'anthropic' });

    expect(described).toMatchObject({ providerID: 'anthropic', modelID: 'claude-haiku-4-5', source: 'session-provider-small' });
  });

  it('falls through to its own pick when OpenCode has no title agent yet', async () => {
    state.titleMissing = true;

    expect(await describeSmallModel({ directory: '/proj' })).toMatchObject({ source: 'default' });
  });

  it('lets the settings override outrank the OpenCode config', async () => {
    state.titleModel = { id: 'gpt-5-mini', providerID: 'openai' };
    fs.writeFileSync(
      path.join(TEMP_DATA_DIR, 'settings.json'),
      JSON.stringify({ smallModelUseDefault: false, smallModelOverride: 'anthropic/claude-haiku-4-5' }),
    );

    try {
      const described = await describeSmallModel({ directory: '/proj' });
      expect(described).toMatchObject({ providerID: 'anthropic', modelID: 'claude-haiku-4-5', source: 'settings' });
    } finally {
      fs.rmSync(path.join(TEMP_DATA_DIR, 'settings.json'), { force: true });
    }
  });

  it('reports hasLogin false for a model OpenCode has disabled', async () => {
    state.models = [MODEL({ enabled: false })];

    expect(await describeSmallModel({ directory: '/proj' })).toMatchObject({ hasLogin: false });
  });

  it('lets the reserve be decided from the resolved model limits', async () => {
    state.models = [MODEL({ limit: { context: 100_000, output: 8_000 } })];
    state.defaultModel = state.models[0];

    const described = await describeSmallModel({
      directory: '/proj',
      outputReserveTokens: ({ contextTokens, outputTokenLimit }) => Math.min(contextTokens / 10, outputTokenLimit),
    });

    // 100k context, 8k output limit → 8k reserved, leaving 92k tokens.
    expect(described.outputTokens).toBe(8_000);
    expect(described.inputCharBudget).toBe(92_000 * 4);
  });

  it('answers null when OpenCode is not reachable', async () => {
    configureOpenCodeRuntimeProviders(null);

    expect(await describeSmallModel({ directory: '/proj' })).toBeNull();
  });

  describe('free zen models without a login', () => {
    const zen = (id, apiKey = 'public') => MODEL({ id, modelID: id, providerID: 'opencode', family: id, settings: { apiKey } });

    afterEach(() => fs.rmSync(path.join(TEMP_DATA_DIR, 'settings.json'), { force: true }));

    it('answers null on a setup with no login, where OpenCode\'s default is a free zen model', async () => {
      state.models = [zen('big-pickle'), zen('deepseek-v4.1-flash-free')];
      state.defaultModel = state.models[0];

      expect(await describeSmallModel({ directory: '/proj' })).toBeNull();
      expect(await describeSmallModel({ directory: '/proj', preferredProviderID: 'opencode', preferredModelID: 'big-pickle' })).toBeNull();
    });

    it('moves past a saved free zen model as if none were saved', async () => {
      state.models = [MODEL(), zen('deepseek-v4.1-flash-free')];
      fs.writeFileSync(
        path.join(TEMP_DATA_DIR, 'settings.json'),
        JSON.stringify({ smallModelUseDefault: false, smallModelOverride: 'opencode/deepseek-v4.1-flash-free' }),
      );

      expect(await describeSmallModel({ directory: '/proj' })).toMatchObject({ providerID: 'anthropic', source: 'default' });
    });

    it('moves past a free zen walkthrough model and OpenCode title model', async () => {
      state.models = [MODEL(), zen('big-pickle')];
      state.titleModel = { id: 'big-pickle', providerID: 'opencode' };

      expect(await describeSmallModel({ directory: '/proj', overrideModel: 'opencode/big-pickle' }))
        .toMatchObject({ providerID: 'anthropic', source: 'default' });
    });

    it('keeps a zen model behind a real zen credential', async () => {
      state.models = [MODEL(), zen('gpt-5-nano', 'zen-key')];
      fs.writeFileSync(
        path.join(TEMP_DATA_DIR, 'settings.json'),
        JSON.stringify({ smallModelUseDefault: false, smallModelOverride: 'opencode/gpt-5-nano' }),
      );

      expect(await describeSmallModel({ directory: '/proj' })).toMatchObject({ providerID: 'opencode', modelID: 'gpt-5-nano', source: 'settings' });
    });
  });

  it.each([
    ['http://127.0.0.1:8080/v1', true],
    ['http://localhost:1234/v1', true],
    ['http://[::1]:11434/v1', true],
    ['http://192.168.1.20:8080/v1', true],
    ['http://100.101.102.103:8080/v1', true],
    ['http://gpu-box:8080/v1', true],
    ['http://llm.home.arpa/v1', true],
    ['https://api.example.com/v1', false],
    ['http://8.8.8.8/v1', false],
    [undefined, false],
  ])('reports whether %s is a local endpoint', async (baseURL, local) => {
    state.models = [MODEL({ id: 'qwen3', modelID: 'qwen3', providerID: 'llama', settings: baseURL ? { baseURL } : {} })];

    const described = await describeSmallModel({ directory: '/proj', preferredProviderID: 'llama', preferredModelID: 'qwen3' });

    expect(described).toMatchObject({ source: 'session-model', localEndpoint: local });
  });
});

describe('listAuthenticatedProviders', () => {
  it('offers a provider that has at least one enabled model', async () => {
    expect(await listAuthenticatedProviders()).toEqual(['anthropic']);
  });

  it('hides a provider whose models are all disabled', async () => {
    state.models = [MODEL({ enabled: false })];

    expect(await listAuthenticatedProviders()).toEqual([]);
  });

  // The provider list comes back empty on setups where models are perfectly
  // usable, so it can only add names, never remove them.
  it('derives providers from the model list when the provider list is empty', async () => {
    state.providers = [];

    expect(await listAuthenticatedProviders()).toEqual(['anthropic']);
  });

  it('leaves out zen without a login and offers it with a real credential', async () => {
    const zen = (apiKey) => MODEL({ id: 'big-pickle', modelID: 'big-pickle', providerID: 'opencode', settings: { apiKey } });
    state.providers = [{ id: 'opencode', name: 'OpenCode', activation: 'enabled', package: 'x' }];

    state.models = [zen('public')];
    expect(await listAuthenticatedProviders()).toEqual([]);

    resetOpenCodeRuntimeProviders();
    state.models = [zen('zen-key')];
    expect(await listAuthenticatedProviders()).toEqual(['opencode']);
  });

  it('offers Claude Code', async () => {
    state.models = [MODEL(), MODEL({ id: 'sonnet', modelID: 'sonnet', providerID: 'claude-code' })];

    expect(await listAuthenticatedProviders()).toContain('claude-code');
  });

  // OpenCode 2 answers with an empty catalog while it starts; caching that
  // kept the pickers empty after the models arrived.
  it('offers a provider as soon as a cold catalog fills in', async () => {
    state.models = [];
    expect(await listAuthenticatedProviders()).toEqual([]);

    state.models = [MODEL()];
    expect(await listAuthenticatedProviders()).toEqual(['anthropic']);
  });

  it('answers an empty list when OpenCode is not reachable', async () => {
    configureOpenCodeRuntimeProviders(null);

    expect(await listAuthenticatedProviders()).toEqual([]);
  });

  // The model list is directory-scoped, so an unscoped read answers for
  // OpenCode's own working directory, which need not be where the user works.
  it('scopes the model and provider reads to the requested directory', async () => {
    configureOpenCodeRuntimeProviders({
      buildOpenCodeUrl: (requestPath) => `${baseUrl}${requestPath.startsWith('/') ? requestPath : `/${requestPath}`}`,
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic test' }),
      getDefaultDirectory: () => '/last/project',
    });

    await listAuthenticatedProviders('/proj/sub dir');

    const reads = state.requests.filter((entry) => entry.path === '/api/model' || entry.path === '/api/provider');
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((entry) => entry.headers['x-opencode-directory'] === encodeURIComponent('/proj/sub dir'))).toBe(true);
  });
});

describe('small model routes', () => {
  it.each([null, undefined])('rejects the preview handler when the service rejects with %s', async (failure) => {
    let preview;
    registerSmallModelRoutes({
      get(_path, handler) { preview = handler; },
      post() {},
    }, {
      getSmallModelService: async () => { throw failure; },
    });
    const response = { json() {}, status() { return response; } };

    await expect(preview({ query: {} }, response)).rejects.toThrow(
      new TypeError(process.versions.bun
        ? `${failure} is not an object (evaluating 'error.message')`
        : `Cannot read properties of ${failure} (reading 'message')`),
    );
  });

  it.each(['failed', 17, false, Symbol('failure')])('keeps the preview fallback for primitive rejection %s', async (failure) => {
    let preview;
    registerSmallModelRoutes({
      get(_path, handler) { preview = handler; },
      post() {},
    }, { getSmallModelService: async () => { throw failure; } });
    let payload;
    const response = { json(value) { payload = value; }, status() { return response; } };

    await preview({ query: {} }, response);

    expect(payload).toEqual({ error: 'Failed to resolve small model' });
  });

  it('forwards inherited and unchecked generation fields', async () => {
    let generate;
    let received;
    registerSmallModelRoutes({
      get() {},
      post(_path, handler) { generate = handler; },
    }, {
      getSmallModelService: async () => ({
        generateSmallModelText: async (input) => { received = input; return { text: '' }; },
      }),
    });
    const response = { json() {}, status() { return response; } };
    const body = Object.create({ prompt: 'hi', directory: 17, preferredProviderID: 'constructor' });

    await generate({ body }, response);

    expect(received).toEqual({
      prompt: 'hi', directory: 17, preferredProviderID: 'constructor',
      system: undefined, maxOutputTokens: undefined, model: undefined, preferredModelID: undefined,
    });
  });

  it('forwards the request directory to the provider list', async () => {
    let getHandler;
    const providerCalls = [];
    registerSmallModelRoutes({
      get(_path, handler) { getHandler = handler; },
      post() {},
    }, {
      getSmallModelService: async () => ({
        describeSmallModel: async () => null,
        listAuthenticatedProviders: async (directory) => {
          providerCalls.push(directory);
          return ['anthropic'];
        },
      }),
    });
    const response = { json() {}, status() { return response; } };

    await getHandler({ query: { directory: '/proj/sub dir' } }, response);

    expect(providerCalls).toEqual(['/proj/sub dir']);
  });
});


describe('session title model', () => {
  const settingsPath = path.join(TEMP_DATA_DIR, 'settings.json');
  const save = (settings) => fs.writeFileSync(settingsPath, JSON.stringify(settings));
  const call = async (method, request) => {
    const handlers = {};
    registerSmallModelRoutes({ get(_path, handler) { handlers.get = handler; }, post(_path, handler) { handlers.post = handler; } }, {
      getSmallModelService: async () => ({ generateSmallModelText, describeSmallModel, listAuthenticatedProviders }),
    });
    let payload;
    const response = { status() { return response; }, json(value) { payload = value; } };
    await handlers[method](request, response);
    return payload;
  };
  const rename = () => call('post', { body: { prompt: 'name it', purpose: 'session-title', directory: '/proj' } });
  const summarize = () => call('post', { body: { prompt: 'summarize', directory: '/proj' } });
  const managedDocument = (model) => ({ type: 'document', path: '/data/run/instances/1/opencode.managed.json', info: { agents: { title: { model } } } });

  beforeEach(() => {
    state.models = [
      MODEL(),
      MODEL({ id: 'titles', modelID: 'titles', providerID: 'gateway', variants: [{ id: 'low' }] }),
      MODEL({ id: 'summaries', modelID: 'summaries', providerID: 'gateway' }),
    ];
  });
  afterEach(() => fs.rmSync(settingsPath, { force: true }));

  it('names sessions on its own model while other helpers keep the explicit small model', async () => {
    save({ smallModelUseDefault: false, smallModelOverride: 'gateway/summaries', titleModelOverride: 'gateway/titles', titleModelVariant: 'low' });

    await rename();
    expect(lastGenerate().body.model).toEqual({ id: 'titles', providerID: 'gateway', variant: 'low' });
    await summarize();
    expect(lastGenerate().body.model).toEqual({ id: 'summaries', providerID: 'gateway' });
  });

  it('names sessions on the small model while no title model is picked', async () => {
    save({ smallModelUseDefault: false, smallModelOverride: 'gateway/summaries' });

    await rename();
    expect(lastGenerate().body.model).toEqual({ id: 'summaries', providerID: 'gateway' });
  });

  it('keeps the default small model on the user\'s own OpenCode choice, never on the title pick', async () => {
    save({ titleModelOverride: 'gateway/titles' });
    state.titleModel = { id: 'titles', providerID: 'gateway' };
    state.configEntries = [
      { type: 'document', path: '/home/me/.config/opencode/opencode.json', info: { agents: { title: { model: 'gateway/summaries' } } } },
      managedDocument('gateway/titles'),
    ];
    await summarize();
    expect(lastGenerate().body.model).toEqual({ id: 'summaries', providerID: 'gateway' });

    state.configEntries = [managedDocument('gateway/titles')];
    await summarize();
    expect(lastGenerate().body.model).toEqual({ id: 'claude-haiku-4-5', providerID: 'anthropic' });
  });

  it('reports titles as available on the picked model when there is no small model', async () => {
    state.defaultModel = null;
    expect(await call('get', { query: {} })).toMatchObject({ available: false, titlesAvailable: false });
    save({ titleModelOverride: 'gateway/titles' });
    expect(await call('get', { query: {} })).toMatchObject({ available: false, titlesAvailable: true });
  });
});

describe('small model failure response', () => {
  it('reports a folder trust refusal instead of blaming the model', async () => {
    let generate;
    registerSmallModelRoutes({ get() {}, post(_path, handler) { generate = handler; } }, {
      getSmallModelService: async () => ({ generateSmallModelText }),
    });
    state.trustRefusal = true;
    let status;
    let payload;
    const response = { status(value) { status = value; return response; }, json(value) { payload = value; } };
    await generate({ body: { prompt: 'commit', model: 'anthropic/claude-haiku-4-5', directory: '/proj' } }, response);
    expect(status).toBe(403);
    expect(payload.code).toBe('opencode_trust_required');
    expect(payload.error).toContain('/proj');
  });

  it('reports trust refusal during model resolution without an explicit model', async () => {
    state.trustAll = true;
    await expect(generateSmallModelText({ prompt: 'commit', directory: '/proj' })).rejects.toMatchObject({
      statusCode: 403,
      code: 'opencode_trust_required',
      message: expect.stringContaining('/proj'),
    });
    expect(state.requests.some((request) => request.path === '/api/experimental/generate/text')).toBe(false);
  });

  it('preserves the trust refusal on the model preview route', async () => {
    let preview;
    registerSmallModelRoutes({ get(_path, handler) { preview = handler; }, post() {} }, {
      getSmallModelService: async () => ({ describeSmallModel, listAuthenticatedProviders }),
    });
    state.trustAll = true;
    let status;
    let payload;
    const response = { status(value) { status = value; return response; }, json(value) { payload = value; } };
    await preview({ query: { directory: '/proj' } }, response);
    expect(status).toBe(403);
    expect(payload).toMatchObject({ code: 'opencode_trust_required', directory: '/proj' });
  });

  it('preserves trust refusal from the provider list when the model catalog is cached', async () => {
    expect(await listAuthenticatedProviders('/proj')).toEqual(['anthropic']);
    state.trustAll = true;
    await expect(listAuthenticatedProviders('/proj')).rejects.toMatchObject({
      statusCode: 403,
      code: 'opencode_trust_required',
    });
  });
  it('preserves the model-specific reason without advice to change settings', async () => {
    let generate;
    registerSmallModelRoutes({
      get() {},
      post(_path, handler) { generate = handler; },
    }, {
      getSmallModelService: async () => ({ generateSmallModelText }),
    });
    setUnavailableRetryDelaysForTest([1]);
    const missing = {
      _tag: 'ModelNotFoundError',
      providerID: 'zai-coding-plan',
      modelID: 'glm-5.3-flash',
      message: 'Model not found: zai-coding-plan/glm-5.3-flash',
    };
    state.generateErrors = [missing, missing];
    let status;
    let payload;
    const response = {
      status(value) { status = value; return response; },
      json(value) { payload = value; },
    };
    await generate({ body: { prompt: 'commit', model: 'zai-coding-plan/glm-5.3-flash' } }, response);
    expect(status).toBe(503);
    expect(payload).toEqual({
      error: 'Model unavailable: zai-coding-plan/glm-5.3-flash',
      code: 'small-model-unavailable',
    });
    setUnavailableRetryDelaysForTest();
  });

  const registerWithFailure = (failure) => {
    let generate;
    registerSmallModelRoutes({
      get() {},
      post(_path, handler) { generate = handler; },
    }, {
      getSmallModelService: async () => ({ generateSmallModelText: () => Promise.reject(failure) }),
    });
    return generate;
  };

  const respond = () => {
    let status;
    let payload;
    const response = {
      status(value) { status = value; return response; },
      json(value) { payload = value; },
    };
    return { response, read: () => ({ status, payload }) };
  };

  it.each(['direct', 'wrapped'])('preserves a %s trust refusal in both routes', async (wrapping) => {
    const refusal = Object.assign(new Error('Open /proj and trust its configuration.'), {
      statusCode: 403,
      code: 'opencode_trust_required',
      directory: '/proj',
    });
    const fail = async () => {
      throw wrapping === 'wrapped' ? new Error('Fetch failed', { cause: refusal }) : refusal;
    };
    const handlers = [];
    registerSmallModelRoutes({
      get(_path, handler) { handlers.push(handler); },
      post(_path, handler) { handlers.push(handler); },
    }, {
      getSmallModelService: async () => ({ describeSmallModel: fail, generateSmallModelText: fail }),
    });
    for (const handler of handlers) {
      const { response, read } = respond();
      await handler({ query: { directory: '/proj' }, body: { prompt: 'commit', directory: '/proj' } }, response);
      expect(read()).toEqual({
        status: 403,
        payload: { error: refusal.message, code: refusal.code, directory: refusal.directory },
      });
    }
  });

  it('keeps other 403 failures separate from folder trust refusals', async () => {
    const generate = registerWithFailure(Object.assign(new Error('Access denied'), {
      statusCode: 403,
      code: 'access_denied',
      directory: '/proj',
    }));
    const { response, read } = respond();
    await generate({ body: { prompt: 'commit' } }, response);
    expect(read()).toEqual({
      status: 403,
      payload: {
        error: 'The selected Small Model could not complete this action. Choose another model in Settings → Sessions → Small Model and try again.',
        code: 'access_denied',
      },
    });
  });

  it('surfaces a generation-timeout as its own message with status 504', async () => {
    const message = 'ollama/qwen2.5:latest did not finish within the 490s budget for this prompt size';
    const generate = registerWithFailure(Object.assign(new Error(message), { statusCode: 504, code: 'generation-timeout' }));
    const { response, read } = respond();
    await generate({ body: { prompt: 'commit' } }, response);
    expect(read()).toEqual({ status: 504, payload: { error: message, code: 'generation-timeout' } });
  });

  it('keeps the generic text for other 5xx failures', async () => {
    const generate = registerWithFailure(Object.assign(new Error('boom'), { statusCode: 500 }));
    const { response, read } = respond();
    await generate({ body: { prompt: 'commit' } }, response);
    expect(read()).toEqual({
      status: 500,
      payload: { error: 'The selected Small Model could not complete this action. Choose another model in Settings → Sessions → Small Model and try again.' },
    });
  });
});
