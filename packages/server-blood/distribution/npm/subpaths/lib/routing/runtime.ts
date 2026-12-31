import { OpenCode } from '@opencode/client';
import { z } from 'zod';
import { binding } from '../../native.js';
import { attachmentHint } from '../../routing-attachments.js';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../enterprise-mode.js';
import { readOpenCodeCredentials } from '../opencode/auth.js';
import { waitForLocationPlugins } from '../opencode/location-plugins.js';
import { registerPermissionEvaluateRoute } from '../permission-auto-accept/hook.js';
import { hasProperties, isNumber } from '../shared/object-guards.js';
import { PROMPT_CACHE_TTL_MS, cacheHoldCategory, warmWindowMs } from './cache.js';
import { CLASSIFIER_SOURCES, classifierEndpoint, legacyClassifier, parseCustomEndpointUrl, readPinnedCustomEndpoint, resolveClassifier } from './classifier.js';
import type { Classifier, ClassifierEndpoint } from './classifier.js';
import { AUTO_MODEL_REF, BUILTIN_CATEGORIES, ZEN_JEV_PROMOTION_ACTIVE, isAutoModel } from './defaults.js';
import { loadRoutingHistory } from './history.js';
import { buildPermissionRequest, buildProbeRequest, buildRoutingRequest, createJevClient, decidePermission, decideRouting, isProbeAnswer } from './jev.js';
import { jsonObjectSchema, safetyActionFor } from './safety-action.js';
import { holdMessage, safetyRuleFor } from './safety-rules.js';
import { createRoutingStore, geminiModelSchema, parseEffectiveConfig, type CustomEndpoint, type RoutingCategory, type RoutingConfig } from './store.js';
import type { CacheHoldInput, CustomEndpointInput, HookPermissionVerdict, RoutingAttempt, RoutingBroadcastProperties, Selection, SessionScope } from './contracts.js';
import type * as API from '../../../contracts/lib/routing/runtime.js';

export { attachmentHint } from '../../routing-attachments.js';
type Runtime = ReturnType<typeof API.createRoutingRuntime>;
type State = Awaited<ReturnType<Runtime['describe']>>;
type Directory = SessionScope['directory'];
interface Access {
  classifier: Classifier; endpoint: ClassifierEndpoint | null; customEndpoint: CustomEndpoint | null; pinned: boolean;
  tokenPresent: boolean; geminiKeyPresent: boolean; geminiModel: State['geminiModel'];
}
interface Routed { agent: string; previous: string }
interface AgentChoice { agent: string | null; previous: string | null; forget: boolean }

const select = binding<(fallback: NonNullable<RoutingConfig['fallback']>, choice: RoutingCategory | null) => Selection>('jev.selection');
const chooseAgent = binding<(category: string | null, composer: string | null, routed: Routed | undefined, current: string | null) => AgentChoice>('jev.agent');
const remember = binding<<T>(map: Map<string, T>, key: string, value: T, limit: number) => void>('jev.remember');
const stateOf = binding<(config: RoutingConfig, access: Access, enterprise: boolean, legacy: State['classifier'], builtins: typeof BUILTIN_CATEGORIES) => State>('jev.state');

const reply = z.object({ answer: z.record(z.string(), z.unknown()) });
const command = z.object({ name: z.string().trim().min(1), text: z.string().nullish() });
const prompt = z.object({ text: z.string().nullish() });
const textOf = binding<(answer: z.output<typeof reply>['answer'] | undefined, name: string | undefined, text: string | null | undefined) => string>('jev.requestText');
export const requestTextOf: typeof API.requestTextOf = body => {
  const answer = reply.safeParse(body).data?.answer;
  const named = command.safeParse(body).data;
  return textOf(answer, named?.name, named ? named.text : prompt.safeParse(body).data?.text);
};
export const routingRequestTextOf: typeof API.routingRequestTextOf = body => `${requestTextOf(body)}${attachmentHint(body)}`.trim();

const agentOf = z.object({ agent: z.string().trim().min(1) });
const toolCall = z.object({ type: z.literal('tool'), id: z.string(), name: z.string(), state: z.object({ input: jsonObjectSchema }) });
const content = z.object({ content: z.array(z.unknown()) });
const catalog = z.object({ data: z.array(z.object({
  providerID: z.string(), modelID: z.string(), variants: z.array(z.object({ id: z.string() })).default([]),
})) });
const endpointInput = z.object({
  url: z.string().trim().min(1).max(2000), model: z.string().trim().min(1).max(200),
  key: z.string().trim().max(4000).nullable().optional(), format: z.literal('decisions').nullable().optional(),
});
const savedKey = z.object({ type: z.literal('api'), key: z.string().min(1) });
const plainKey = z.string().trim().min(1);
const geminiKey = z.string().trim().regex(/^[\x21-\x7e]{1,4000}$/);
const usableGeminiKey = (key: string | null | undefined) => geminiKey.safeParse(key).data ?? null;
const messageOf = <T>(cause: T) => cause instanceof Error ? cause.message : String(cause);
const failure = (message: string, status: number) => Object.assign(new Error(message), { status });

export const readOpenCodeKeys: typeof API.readOpenCodeKeys = async ({ readAuth = readOpenCodeCredentials, env = process.env } = {}) => {
  let auth: Awaited<ReturnType<typeof readAuth>> = {};
  try { auth = await readAuth(); } catch { auth = {}; }
  const saved = (id: string) => savedKey.safeParse(auth[id]).data?.key ?? null;
  const fromEnv = (names: string[], parse = (key: string | undefined) => plainKey.safeParse(key).data ?? null) =>
    names.map(name => parse(env[name])).find(Boolean) ?? null;
  return {
    zenKey: saved('opencode'),
    openrouterKey: saved('openrouter') ?? fromEnv(['OPENROUTER_API_KEY']),
    vercelKey: saved('vercel') ?? fromEnv(['AI_GATEWAY_API_KEY']),
    geminiKey: usableGeminiKey(saved('google')) ?? fromEnv(['GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'GEMINI_API_KEY'], usableGeminiKey),
  };
};
export const createRoutingRuntime: typeof API.createRoutingRuntime = options => {
  const {
    dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, broadcastGlobalUiEvent, fetchImpl = fetch,
    store = createRoutingStore({ dataDir }), jev = createJevClient({ fetchImpl }), readProviderKeys = () => readOpenCodeKeys(),
    zenPromotionActive = ZEN_JEV_PROMOTION_ACTIVE, enterpriseMode = isEnterpriseMode, readPinnedEndpoint = readPinnedCustomEndpoint,
    isSessionWarm = () => false, afterAgentSwitch, now = Date.now,
  } = options;
  const decisions = new Map<string, { at: number; result: Promise<HookPermissionVerdict> }>();
  const autoSessions = new Map<string, { directory: string | null; at: number }>();
  const routedAgents = new Map<string, Routed>();

  function broadcast(type: string, properties: RoutingBroadcastProperties) {
    try { broadcastGlobalUiEvent?.({ type, properties }); } catch (error) {
      console.warn(`[routing] failed to broadcast ${type}:`, messageOf(error));
    }
  }
  function requireOpen() {
    if (enterpriseMode()) throw failure(ENTERPRISE_MODE_ERROR, 403);
  }
  function requireUnpinned() {
    if (readPinnedEndpoint()) throw failure('The custom endpoint is set by your administrator and cannot be changed here', 409);
  }
  const enabled = (config: RoutingConfig) => config.categories.filter(category => category.enabled);
  async function resolveAccess(): Promise<Access> {
    const [typesafeKey, source, saved, own, geminiModel] = await Promise.all([
      store.readToken(), store.readClassifierSource(), store.readCustomEndpoint(), store.readGeminiKey().then(usableGeminiKey), store.readGeminiModel(),
    ]);
    const pinned = readPinnedEndpoint();
    const customEndpoint = pinned ?? saved;
    const provided = await readProviderKeys();
    const keys = { typesafeKey, customEndpoint, ...provided, geminiKey: own ?? provided.geminiKey ?? null, geminiModel };
    const selected = !enterpriseMode() ? source : pinned && source !== 'off' ? 'custom' : 'off';
    const classifier = resolveClassifier({ selected, ...keys, zenPromotionActive });
    const { effective } = classifier;
    let endpoint: ClassifierEndpoint | null = null;
    if (effective === 'custom') endpoint = customEndpoint && classifierEndpoint(effective, { ...keys, customEndpoint });
    else if (effective === 'gemini') endpoint = keys.geminiKey ? classifierEndpoint(effective, { ...keys, geminiKey: keys.geminiKey }) : null;
    else if (effective) endpoint = classifierEndpoint(effective, keys);
    return { classifier, endpoint, customEndpoint, geminiModel, pinned: pinned !== null, tokenPresent: !!typesafeKey, geminiKeyPresent: !!own };
  }
  async function describe() {
    const [config, access] = await Promise.all([store.readConfig(), resolveAccess()]);
    return stateOf(config, access, enterpriseMode(), legacyClassifier(access.classifier), BUILTIN_CATEGORIES);
  }
  async function publish() {
    decisions.clear();
    const state = await describe();
    const { available, autoReady, jevAvailable, tokenPresent, jevSource } = state;
    broadcast('openchamber:routing.updated', { available, autoReady, jevAvailable, tokenPresent, jevSource });
    return state;
  }
  function client(directory: Directory) {
    const headers = { ...getOpenCodeAuthHeaders() };
    const scope = plainKey.safeParse(directory).data;
    if (scope) headers['x-opencode-directory'] = encodeURIComponent(scope);
    return OpenCode.make({ baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers });
  }
  const readHistory = options.readSessionHistory ?? (({ sessionId, directory }: SessionScope) => {
    const { message } = client(directory);
    const signal = AbortSignal.timeout(2500);
    return loadRoutingHistory({ signal, readPage: ({ limit, cursor }) =>
      message.list({ sessionID: sessionId, limit, ...(cursor ? { cursor } : { order: 'desc' }) }, { signal }) });
  });
  const readConfig = options.readConfigEntries ?? ((directory: Directory) => client(directory).config.get());
  const readAgent = options.readSessionAgent ?? (async ({ sessionId, directory }: SessionScope) =>
    agentOf.safeParse(await client(directory).session.get({ sessionID: sessionId })).data?.agent ?? null);
  const readCatalog = options.listCatalogModels ?? (async (directory: Directory) => {
    const api = client(directory);
    await waitForLocationPlugins(api);
    return catalog.parse(await api.model.list()).data;
  });
  const readCall = options.readToolCall ?? (async ({ sessionID, messageID, id }) => {
    const message = await client(null).session.message.get({ sessionID, messageID }, { signal: AbortSignal.timeout(1000) });
    for (const part of content.safeParse(message).data?.content ?? []) {
      const { data } = toolCall.safeParse(part);
      if (data?.id === id) return { name: data.name, input: data.state.input };
    }
    return null;
  });
  async function cacheHold({ config, fallback, chosen, composerAgent, lastAnswer, sessionId, directory }: CacheHoldInput) {
    if (!config.preserveCache || !lastAnswer) return null;
    const held = cacheHoldCategory({ categories: enabled(config), fallback, composerAgent, chosen, current: lastAnswer });
    if (!held) return null;
    const idle = now() - lastAnswer.completed;
    if (idle < PROMPT_CACHE_TTL_MS || isSessionWarm(sessionId, PROMPT_CACHE_TTL_MS)) return held;
    try { return idle < warmWindowMs(await readConfig(directory)) ? held : null; } catch (error) {
      console.warn('[routing] OpenCode config unavailable, treating the prompt cache as cold:', messageOf(error));
      return null;
    }
  }
  async function agentForSend({ sessionId, directory }: SessionScope, category: string | null, composer: string | null,
    check: ((agent: string | null) => Promise<void>) | undefined) {
    const routed = routedAgents.get(sessionId);
    let choice: AgentChoice = { agent: category || composer, previous: null, forget: false };
    if (sessionId && (category || routed)) try {
      choice = chooseAgent(category, composer, routed, await readAgent({ sessionId, directory }));
    } catch (error) {
      console.warn('[routing] session agent unavailable, leaving it as it is:', messageOf(error));
    }
    const { agent, previous, forget } = choice;
    await check?.(agent);
    if (forget) routedAgents.delete(sessionId);
    if (agent && previous) remember(routedAgents, sessionId, { agent, previous }, 1000);
    return agent;
  }
  async function withKnownVariant(selection: Selection, directory: Directory): Promise<Selection> {
    const { providerID, id, variant } = selection.model;
    if (!variant) return selection;
    let models;
    try { models = await readCatalog(directory); } catch (error) {
      console.warn('[routing] model catalog unavailable, keeping the saved variant:', messageOf(error));
      return selection;
    }
    const entry = models.find(model => model.providerID === providerID && model.modelID === id);
    if (!entry || entry.variants.some(known => known.id === variant)) return selection;
    console.warn(`[routing] ${providerID}/${id} has no "${variant}" thinking level; using its default`);
    return { ...selection, model: { providerID, id }, decision: { ...selection.decision, variant: null } };
  }
  const resolveAutoSelection: Runtime['resolveAutoSelection'] = async ({ sessionId, directory, model, agent, requestText, checkAgent }) => {
    if (!isAutoModel(model)) return null;
    const { config, autoReady } = await describe();
    const { fallback } = config;
    if (!fallback) throw failure('Auto routing is selected but no fallback model is configured', 400);
    const attempt: RoutingAttempt = { sessionId, at: now(), category: null, confidence: 0, reason: 'not-ready', ms: 0 };
    let choice: RoutingCategory | null = null;
    if (autoReady) {
      const { history, lastAnswer } = await Promise.resolve().then(() => readHistory({ sessionId, directory })).catch(error => {
        console.warn('[routing] history unavailable, routing on the request alone:', messageOf(error));
        return { history: [], lastAnswer: null };
      });
      try {
        const { endpoint } = await resolveAccess();
        if (!endpoint) throw new Error('No classification provider is available');
        const categories = enabled(config);
        const { answers, ms } = await jev.ask(buildRoutingRequest({ categories, history, request: (requestText ?? '').trim() }), endpoint);
        const result = decideRouting(answers.category, { categories, minConfidence: config.minConfidence });
        Object.assign(attempt, { category: result.category?.id ?? null, confidence: result.confidence, reason: result.reason, ms });
        const routed = routedAgents.get(sessionId);
        const composerAgent = routed && agent === routed.agent ? routed.previous : agent;
        const held = await cacheHold({ config, fallback, chosen: result.category, composerAgent, lastAnswer, sessionId, directory });
        if (held && result.category) Object.assign(attempt, { category: held.id, cacheHold: { requested: result.category.id } });
        choice = held ?? result.category;
      } catch (error) {
        Object.assign(attempt, { reason: 'error', error: messageOf(error) });
      }
    }
    const selection = await withKnownVariant(select(fallback, choice), directory);
    const sendAgent = await agentForSend({ sessionId, directory }, selection.decision.agent, agent ?? null, checkAgent);
    const decision = Object.assign(attempt, selection.decision);
    broadcast('openchamber:routing.decision', decision);
    return { model: selection.model, agent: sendAgent, decision };
  };
  const applySessionSelection: Runtime['applySessionSelection'] = async (sessionID, directory, { model, agent }) => {
    const { session } = client(directory);
    await session.switchModel({ sessionID, model });
    if (agent) await session.switchAgent({ sessionID, agent });
  };
  async function classify(action: ReturnType<typeof safetyActionFor>): Promise<HookPermissionVerdict> {
    const { endpoint } = await resolveAccess();
    if (!endpoint) return { effect: 'ask', reason: 'unavailable', kind: null };
    const { hold, kind, category } = decidePermission((await jev.ask(buildPermissionRequest(action), endpoint)).answers);
    if (!hold) return { effect: 'allow', reason: 'classifier', kind: null, category };
    return { effect: 'ask', reason: 'classifier', kind, category, message: holdMessage(kind) };
  }
  const evaluateHookPermission: Runtime['evaluateHookPermission'] = async event => {
    const { sessionID, source } = event;
    let call = null;
    if (source) try { call = await readCall({ sessionID, messageID: source.messageID, id: source.id }); } catch (error) {
      console.warn('[routing] tool call unavailable, judging the permission request alone:', messageOf(error));
    }
    const action = safetyActionFor(event, call);
    const rule = safetyRuleFor(action);
    if (rule) return { effect: 'ask', reason: rule.rule, kind: rule.kind, message: holdMessage(rule.kind) };
    const key = JSON.stringify(action);
    const cached = decisions.get(key);
    if (cached && now() - cached.at < 60000) return cached.result;
    const result = classify(action).catch((cause): HookPermissionVerdict => {
      const error = messageOf(cause);
      broadcast('openchamber:routing.safety-skipped', { sessionId: sessionID, directory: null, error });
      return { effect: 'ask', reason: 'error', kind: null, error };
    });
    remember(decisions, key, { at: now(), result }, 500);
    const verdict = await result;
    if (verdict.reason !== 'classifier' && decisions.get(key)?.result === result) decisions.delete(key);
    return verdict;
  };
  function parseEndpoint(input: CustomEndpointInput) {
    const { data, error } = endpointInput.safeParse(input);
    if (!data) throw failure(error.issues[0]?.path[0] === 'format' ? 'Unknown endpoint format' : 'A URL and a model are required', 400);
    return data;
  }
  async function completeEndpoint({ url: raw, model, key, format }: z.output<typeof endpointInput>) {
    const endpoint: CustomEndpoint = { url: parseCustomEndpointUrl(raw), model };
    const previous = key === undefined || key === '' ? await store.readCustomEndpoint() : null;
    const chosen = key || (previous?.url === endpoint.url ? previous.key : undefined);
    if (chosen) endpoint.key = chosen;
    if (format) endpoint.format = format;
    return endpoint;
  }
  async function testTarget(draft: CustomEndpointInput | undefined, savedCustom: boolean) {
    if (draft !== undefined) {
      requireUnpinned();
      requireOpen();
      return { source: 'custom', endpoint: classifierEndpoint('custom', { customEndpoint: await completeEndpoint(parseEndpoint(draft)) }) };
    }
    if (savedCustom) {
      const pinned = readPinnedEndpoint();
      if (!pinned) requireOpen();
      const customEndpoint = pinned ?? await store.readCustomEndpoint();
      return { source: 'custom', endpoint: customEndpoint && classifierEndpoint('custom', { customEndpoint }) };
    }
    const { classifier, endpoint } = await resolveAccess();
    return { source: classifier.effective, endpoint };
  }
  return {
    describe, resolveAutoSelection, applySessionSelection, evaluateHookPermission,
    classifierEndpoint: async () => (await resolveAccess()).endpoint,
    isAutoSession: sessionId => !!sessionId && autoSessions.has(sessionId),
    noteModelSelection(sessionId, model, directory) {
      if (!sessionId) return false;
      if (isAutoModel(model)) {
        remember(autoSessions, sessionId, { directory: directory ?? null, at: now() }, 1000);
        return true;
      }
      autoSessions.delete(sessionId);
      routedAgents.delete(sessionId);
      return false;
    },
    async routeSend({ sessionId, directory, body }) {
      const resolved = await resolveAutoSelection({ sessionId, directory, model: AUTO_MODEL_REF,
        agent: agentOf.safeParse(body).data?.agent ?? null, requestText: routingRequestTextOf(body) });
      if (!resolved) return null;
      await applySessionSelection(sessionId, directory, resolved);
      if (resolved.agent && directory) await afterAgentSwitch?.(sessionId, directory);
      return resolved.decision;
    },
    registerRoutes: (app, express, authorizeRequest) =>
      registerPermissionEvaluateRoute(app, express, { authorizeRequest, evaluate: evaluateHookPermission }),
    async legacySafetyNetEnabled() {
      try { return (await store.readConfig()).safetyNet.enabled === true; } catch { return false; }
    },
    async updateConfig(input) {
      await store.writeConfig(parseEffectiveConfig(input));
      return publish();
    },
    async setToken(token) {
      const { data } = plainKey.max(4000).safeParse(token);
      if (!data) throw failure('A Jev API key is required', 400);
      requireOpen();
      await store.writeToken(data);
      await store.writeClassifierSource('typesafe');
      return publish();
    },
    async clearToken() {
      await store.clearToken();
      return publish();
    },
    async setGeminiKey(key) {
      const { data } = geminiKey.safeParse(key);
      if (!data) throw failure('A Gemini API key is required, without spaces or control characters', 400);
      requireOpen();
      await store.writeGeminiKey(data);
      await store.writeClassifierSource('gemini');
      return publish();
    },
    async setGeminiModel(model) {
      requireOpen();
      const { data } = geminiModelSchema.safeParse(model);
      if (!data) throw failure('Choose Gemini Decision 1 or Gemini Decision 2', 400);
      await store.writeGeminiModel(data);
      return publish();
    },
    async clearGeminiKey() {
      await store.clearGeminiKey();
      return publish();
    },
    async setClassifierSource(source) {
      const { data } = z.enum(CLASSIFIER_SOURCES).safeParse(source);
      if (!data) throw failure(`Unknown classification provider: ${String(source)}`, 400);
      if (data !== 'off' && !(data === 'custom' && readPinnedEndpoint())) requireOpen();
      await store.writeClassifierSource(data);
      return publish();
    },
    async setCustomEndpoint(input) {
      requireUnpinned();
      requireOpen();
      const parsed = parseEndpoint(input);
      await store.writeCustomEndpoint(await completeEndpoint(parsed));
      if (parsed.key !== null) await store.writeClassifierSource('custom');
      return publish();
    },
    async clearCustomEndpoint() {
      requireUnpinned();
      await store.clearCustomEndpoint();
      return publish();
    },
    async testClassifier(draft, savedCustom = false) {
      const { source, endpoint } = await testTarget(draft, savedCustom);
      if (!source || !endpoint) return { ok: false, reason: 'unavailable' };
      const { model } = endpoint;
      try {
        const { answers, ms } = await jev.ask(buildProbeRequest(), endpoint);
        return isProbeAnswer(answers.probe) ? { ok: true, source, model, ms } : { ok: false, reason: 'unparsable', source, model };
      } catch (error) {
        const fields = hasProperties(error) ? error : undefined;
        if (fields?.code === 'timeout') return { ok: false, reason: 'timeout', source, model };
        if (isNumber(fields?.status)) return { ok: false, reason: 'http', status: fields.status, source, model };
        const message = messageOf(error);
        if (error instanceof SyntaxError || message.includes('no answers')) return { ok: false, reason: 'unparsable', source, model };
        return { ok: false, reason: 'network', message, source, model };
      }
    },
  };
};
