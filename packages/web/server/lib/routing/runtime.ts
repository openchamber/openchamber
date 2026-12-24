import { OpenCode } from '@opencode/client';
import { z } from 'zod';
import { AUTO_MODEL_REF, BUILTIN_CATEGORIES, ZEN_JEV_PROMOTION_ACTIVE, isAutoModel } from './defaults.js';
import { createRoutingStore, geminiModelSchema, parseEffectiveConfig } from './store.js';
import { buildPermissionRequest, buildProbeRequest, buildRoutingRequest, createJevClient, decidePermission, decideRouting, isProbeAnswer } from './jev.js';
import { jsonObjectSchema, safetyActionFor } from './safety-action.js';
import type { SafetyAction, ToolCallInput } from './safety-action.js';
import { holdMessage, safetyRuleFor } from './safety-rules.js';
import { registerPermissionEvaluateRoute } from '../permission-auto-accept/hook.js';
import {
  CLASSIFIER_SOURCES,
  classifierEndpoint,
  legacyClassifier,
  parseCustomEndpointUrl,
  readPinnedCustomEndpoint,
  resolveClassifier,
} from './classifier.js';
import { loadRoutingHistory } from './history.js';
import { PROMPT_CACHE_TTL_MS, cacheGateHolds, cacheHoldCategory, highestCategoryForModel, warmWindowMs } from './cache.js';
import { readOpenCodeCredentials } from '../opencode/auth.js';
import { waitForLocationPlugins } from '../opencode/location-plugins.js';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../enterprise-mode.js';
import { isRecord } from '../shared/object-guards.js';
import type { LegacyAuthFile } from '../opencode/auth.js';
import type { CustomEndpoint, RoutingCategory, RoutingConfig, RoutingModel } from './store.js';
import type { HistoryEntry } from './history.js';
import type { JsonValue } from '../shared/json-values.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { AutoSelectionInput, CacheHoldInput, CustomEndpointInput, HookPermissionEvent, HookPermissionVerdict, PublicCustomEndpoint, RoutingAttempt, RoutingBody, RoutingBroadcastProperties, RoutingModelRef, RoutingRuntimeOptions, Selection, SessionScope } from './contracts.js';

const HISTORY_TIMEOUT_MS = 2500;
const HOOK_DECISION_TTL_MS = 60_000;
const HOOK_DECISION_LIMIT = 500;
const TOOL_CALL_READ_TIMEOUT_MS = 1000;

const errorMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

const hasTimeoutCode = (cause: unknown): cause is { code: 'timeout' } => cause !== null
  && (typeof cause === 'object' || typeof cause === 'function') && 'code' in cause && cause.code === 'timeout';
const hasHttpStatus = (cause: unknown): cause is { status: number } => cause !== null
  && (typeof cause === 'object' || typeof cause === 'function') && 'status' in cause && typeof cause.status === 'number';

const commandBodySchema = z.object({ name: z.string().trim().min(1), text: z.string().nullish() });
const promptBodySchema = z.object({ text: z.string().nullish() });
const formReplyBodySchema = z.object({ answer: z.record(z.string(), z.unknown()) });

export const requestTextOf = (body: RoutingBody) => {
  const formReply = formReplyBodySchema.safeParse(body);
  if (formReply.success) return Object.values(formReply.data.answer).flat().join('\n').trim();
  const command = commandBodySchema.safeParse(body);
  if (command.success) {
    const args = command.data.text?.trim();
    return `/${command.data.name}${args ? ` ${args}` : ''}`;
  }
  const prompt = promptBodySchema.safeParse(body);
  return (prompt.success ? prompt.data.text ?? '' : '').trim();
};

const attachmentFileSchema = z.object({ uri: z.string().nullish(), name: z.string().nullish() });
const attachmentListSchema = z.array(attachmentFileSchema);
const IMAGE_EXTENSIONS = new Set(['avif', 'bmp', 'gif', 'heic', 'heif', 'ico', 'jpeg', 'jpg', 'png', 'svg', 'webp']);

const isImageFile = (file: z.infer<typeof attachmentFileSchema>) => {
  const uri = file.uri ?? '';
  if (uri.startsWith('data:')) return uri.startsWith('data:image/');
  const name = (file.name ?? '').toLowerCase();
  const dot = name.lastIndexOf('.');
  return dot > 0 && IMAGE_EXTENSIONS.has(name.slice(dot + 1));
};

export const attachmentHint = (body: RoutingBody) => {
  const files = attachmentListSchema.safeParse(isRecord(body) ? body.files : undefined).data ?? [];
  const images = files.filter((file) => isImageFile(file));
  if (images.length === 0) return '';
  const names = images.map((file) => file.name).filter(Boolean).slice(0, 3);
  const count = images.length === 1 ? 'an image' : `${images.length} images`;
  return `\n\n[The user attached ${count}${names.length > 0 ? `: ${names.join(', ')}` : ''}]`;
};

export const routingRequestTextOf = (body: RoutingBody) => `${requestTextOf(body)}${attachmentHint(body)}`.trim();

const agentBodySchema = z.object({ agent: z.string().trim().min(1) });

const toolCallSchema = z.object({ type: z.literal('tool'), id: z.string(), name: z.string(), state: z.object({ input: jsonObjectSchema }) });
const messageContentSchema = z.object({ content: z.array(z.unknown()) });


const catalogResponseSchema = z.object({
  data: z.array(z.object({
    providerID: z.string(),
    modelID: z.string(),
    variants: z.array(z.object({ id: z.string() })).default([]),
  })),
});

const customEndpointInputSchema = z.object({
  url: z.string().trim().min(1).max(2000),
  model: z.string().trim().min(1).max(200),
  key: z.string().trim().max(4000).nullable().optional(),
  format: z.literal('decisions').nullable().optional(),
});

const toModelRef = (model: RoutingModel, variant: string | null) => {
  const ref: RoutingModelRef = { providerID: model.providerID, id: model.modelID };
  if (variant) ref.variant = variant;
  return ref;
};

const apiKeySchema = z.object({ type: z.literal('api'), key: z.string().min(1) });
const envKeySchema = z.string().trim().min(1);
const geminiKeySchema = z.string().trim().regex(/^[\x21-\x7e]{1,4000}$/);
const usableGeminiKey = (key: string | null | undefined) => geminiKeySchema.safeParse(key).data ?? null;

const PROVIDER_ENV_KEYS = {
  openrouter: ['OPENROUTER_API_KEY'],
  vercel: ['AI_GATEWAY_API_KEY'],
  google: ['GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'GEMINI_API_KEY'],
};

export const readOpenCodeKeys = async ({ readAuth = readOpenCodeCredentials, env = process.env }: { readAuth?: () => LegacyAuthFile | Promise<LegacyAuthFile>; env?: NodeJS.ProcessEnv } = {}) => {
  let auth: LegacyAuthFile = {};
  try {
    auth = await readAuth();
  } catch {
    auth = {};
  }
  const saved = (providerId: string) => apiKeySchema.safeParse(auth[providerId]).data?.key ?? null;
  const fromEnv = (providerId: keyof typeof PROVIDER_ENV_KEYS, parse: (value: string | undefined) => string | null | undefined = (value) => envKeySchema.safeParse(value).data) => PROVIDER_ENV_KEYS[providerId]
    .map((name) => parse(env[name]))
    .find(Boolean) ?? null;
  return {
    zenKey: saved('opencode'),
    openrouterKey: saved('openrouter') ?? fromEnv('openrouter'),
    vercelKey: saved('vercel') ?? fromEnv('vercel'),
    geminiKey: usableGeminiKey(saved('google')) ?? fromEnv('google', usableGeminiKey),
  };
};

export function createRoutingRuntime({
  dataDir,
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  broadcastGlobalUiEvent,
  fetchImpl = fetch,
  store = createRoutingStore({ dataDir }),
  jev = createJevClient({ fetchImpl }),
  readProviderKeys = () => readOpenCodeKeys(),
  zenPromotionActive = ZEN_JEV_PROMOTION_ACTIVE,
  enterpriseMode = isEnterpriseMode,
  readPinnedEndpoint = readPinnedCustomEndpoint,
  listCatalogModels = null,
  readSessionHistory = null,
  readConfigEntries = null,
  readSessionAgent = null,
  isSessionWarm = () => false,
  readToolCall = null,
  afterAgentSwitch = null,
  now = Date.now,
}: RoutingRuntimeOptions) {
  const hookDecisions = new Map<string, { at: number; result: Promise<HookPermissionVerdict> }>();
  const autoSessions = new Map<string, { directory: string | null; at: number }>();
  const AUTO_SESSION_LIMIT = 1000;
  const routedAgents = new Map<string, { agent: string; previous: string }>();

  const broadcast = (type: string, properties: RoutingBroadcastProperties) => {
    try {
      broadcastGlobalUiEvent?.({ type, properties });
    } catch (error) {
      console.warn(`[routing] failed to broadcast ${type}:`, errorMessage(error));
    }
  };

  const enabledCategories = (config: RoutingConfig) => config.categories.filter((category) => category.enabled);

  const resolveAccess = async () => {
    const [typesafeKey, stored, savedEndpoint, ownGeminiKey, geminiModel] = await Promise.all([
      store.readToken(),
      store.readClassifierSource(),
      store.readCustomEndpoint(),
      store.readGeminiKey().then(usableGeminiKey),
      store.readGeminiModel(),
    ]);
    const pinned = readPinnedEndpoint();
    const customEndpoint = pinned ?? savedEndpoint;
    const providerKeys = await readProviderKeys();
    const keys = { typesafeKey, customEndpoint, ...providerKeys, geminiKey: ownGeminiKey ?? providerKeys.geminiKey ?? null, geminiModel };
    const selected = !enterpriseMode() ? stored : pinned && stored !== 'off' ? 'custom' : 'off';
    const classifier = resolveClassifier({ selected, ...keys, zenPromotionActive });
    const source = classifier.effective;
    const endpoint = source === 'custom'
      ? customEndpoint ? classifierEndpoint(source, { ...keys, customEndpoint }) : null
      : source === 'gemini'
        ? keys.geminiKey ? classifierEndpoint(source, { ...keys, geminiKey: keys.geminiKey }) : null
        : source ? classifierEndpoint(source, keys) : null;
    return {
      classifier, endpoint, tokenPresent: Boolean(typesafeKey), geminiKeyPresent: Boolean(ownGeminiKey), geminiModel, customEndpoint, pinned: pinned !== null,
    };
  };

  const describeCustomEndpoint = (endpoint: CustomEndpoint | null, pinned: boolean): PublicCustomEndpoint | null => {
    if (!endpoint) return null;
    const described: PublicCustomEndpoint = {
      url: endpoint.url,
      model: endpoint.model,
      keyPresent: Boolean(endpoint.key),
      pinned,
    };
    if (endpoint.format) described.format = endpoint.format;
    return described;
  };

  const pinnedEndpointError = () => Object.assign(
    new Error('The custom endpoint is set by your administrator and cannot be changed here'),
    { status: 409 },
  );

  const describe = async () => {
    const [config, access] = await Promise.all([store.readConfig(), resolveAccess()]);
    const jevAvailable = access.endpoint !== null;
    const autoReady = jevAvailable && config.enabled && Boolean(config.fallback) && enabledCategories(config).length >= 2;
    return {
      available: true,
      autoReady,
      jevAvailable,
      tokenPresent: access.tokenPresent,
      geminiKeyPresent: access.geminiKeyPresent,
      geminiModel: access.geminiModel,
      customEndpoint: describeCustomEndpoint(access.customEndpoint, access.pinned),
      enterpriseMode: enterpriseMode(),
      jevSource: access.classifier.effective === 'typesafe' ? 'typesafe' : 'zen-free',
      classifier: legacyClassifier(access.classifier),
      classification: access.classifier,
      config,
      builtins: BUILTIN_CATEGORIES,
    };
  };

  const publishUpdated = async () => {
    hookDecisions.clear();
    const state = await describe();
    broadcast('openchamber:routing.updated', {
      available: state.available,
      autoReady: state.autoReady,
      jevAvailable: state.jevAvailable,
      tokenPresent: state.tokenPresent,
      jevSource: state.jevSource,
    });
    return state;
  };

  const openCodeClient = (directory: SessionScope['directory']) => {
    const headers = { ...getOpenCodeAuthHeaders() };
    const scope = z.string().trim().min(1).safeParse(directory);
    if (scope.success) headers['x-opencode-directory'] = encodeURIComponent(scope.data);
    return OpenCode.make({ baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers });
  };

  const readHistory = readSessionHistory ?? (async ({ sessionId, directory }: SessionScope) => {
    const client = openCodeClient(directory);
    const signal = AbortSignal.timeout(HISTORY_TIMEOUT_MS);
    return loadRoutingHistory({
      signal,
      readPage: ({ limit, cursor }) => client.message.list(
        { sessionID: sessionId, limit, ...(cursor ? { cursor } : { order: 'desc' }) },
        { signal },
      ),
    });
  });

  const readConfig = readConfigEntries ?? ((directory: SessionScope['directory']) => openCodeClient(directory).config.get());

  const cacheWarm = async (lastAnswer: NonNullable<CacheHoldInput['lastAnswer']>, sessionId: string, directory: SessionScope['directory']) => {
    const idle = now() - lastAnswer.completed;
    if (idle < PROMPT_CACHE_TTL_MS) return true;
    if (isSessionWarm(sessionId, PROMPT_CACHE_TTL_MS)) return true;
    try {
      return idle < warmWindowMs(await readConfig(directory));
    } catch (error) {
      console.warn('[routing] OpenCode config unavailable, treating the prompt cache as cold:', errorMessage(error));
      return false;
    }
  };

  const cacheHold = async ({ config, fallback, chosen, composerAgent, lastAnswer, sessionId, directory }: CacheHoldInput): Promise<RoutingCategory | null> => {
    if (!config.preserveCache || !lastAnswer) return null;
    const held = cacheHoldCategory({
      categories: enabledCategories(config), fallback, composerAgent, chosen, current: lastAnswer,
    });
    if (!held) return null;
    return await cacheWarm(lastAnswer, sessionId, directory) ? held : null;
  };

  const chooseSelection = (fallback: NonNullable<RoutingConfig['fallback']>, choice: RoutingCategory | null): Selection => {
    const model = choice?.model ? choice.model : fallback.model;
    const variant = choice?.model ? choice.variant : fallback.variant;
    return {
      model: toModelRef(model, variant),
      decision: { providerID: model.providerID, modelID: model.modelID, variant: variant ?? null, agent: choice?.agent ?? null },
    };
  };

  const cacheGate = async ({ config, fallback, selection, chosenCategory, lastAnswer, decision, sessionId, directory, composerAgent }: {
    config: RoutingConfig; fallback: NonNullable<RoutingConfig['fallback']>; selection: Selection; chosenCategory: RoutingCategory | null; lastAnswer: CacheHoldInput['lastAnswer']; decision: RoutingAttempt; sessionId: string; directory: SessionScope['directory']; composerAgent: string | null;
  }): Promise<Selection> => {
    if (!config.preserveCache || !lastAnswer || selection.decision.agent || routedAgents.has(sessionId)) return selection;
    if (chosenCategory && !chosenCategory.builtin) return selection;
    const agentOf = (category: RoutingCategory) => category.agent || composerAgent || null;
    const categories = enabledCategories(config).filter((category) => agentOf(category) === (composerAgent || null));
    const selected = { providerID: selection.model.providerID, modelID: selection.model.id };
    if (!cacheGateHolds({ categories, fallback, selected, current: lastAnswer })) return selection;
    if (!await cacheWarm(lastAnswer, sessionId, directory)) return selection;
    const held = highestCategoryForModel({ categories, fallback, model: lastAnswer });
    const variant = lastAnswer.variant ?? held?.variant ?? null;
    decision.category = held?.id ?? decision.category;
    decision.cacheHold = { requested: decision.reason };
    return {
      model: toModelRef(lastAnswer, variant),
      decision: { providerID: lastAnswer.providerID, modelID: lastAnswer.modelID, variant, agent: null },
    };
  };

  const readAgent = readSessionAgent ?? (async ({ sessionId, directory }: SessionScope) => (
    agentBodySchema.safeParse(await openCodeClient(directory).session.get({ sessionID: sessionId })).data?.agent ?? null
  ));

  const agentForSend = async ({ sessionId, directory, categoryAgent, composerAgent, checkAgent }: SessionScope & { categoryAgent: string | null; composerAgent: string | null; checkAgent: AutoSelectionInput['checkAgent'] }) => {
    const sending = async (agent: string | null) => { await checkAgent?.(agent); return agent; };
    const routed = routedAgents.get(sessionId);
    if (!sessionId || (!categoryAgent && !routed)) return sending(categoryAgent || composerAgent);
    let current;
    try {
      current = await readAgent({ sessionId, directory });
    } catch (error) {
      console.warn('[routing] session agent unavailable, leaving it as it is:', errorMessage(error));
      return sending(categoryAgent || composerAgent);
    }
    const stillRouted = routed && routed.agent === current;
    if (categoryAgent) {
      await sending(categoryAgent);
      const previous = stillRouted ? routed.previous : current;
      routedAgents.delete(sessionId);
      if (previous && previous !== categoryAgent) {
        routedAgents.set(sessionId, { agent: categoryAgent, previous });
        while (routedAgents.size > AUTO_SESSION_LIMIT) {
          const oldest = routedAgents.keys().next();
          if (!oldest.done) routedAgents.delete(oldest.value);
        }
      }
      return categoryAgent;
    }
    if (!stillRouted || (composerAgent && composerAgent !== routed.agent)) {
      await sending(composerAgent);
      routedAgents.delete(sessionId);
      return composerAgent;
    }
    return sending(routed.previous);
  };

  const readCatalog = listCatalogModels
    ?? (async (directory: SessionScope['directory']) => {
      const client = openCodeClient(directory);
      await waitForLocationPlugins(client);
      return catalogResponseSchema.parse(await client.model.list()).data;
    });

  const withKnownVariant = async (selection: Selection, directory: SessionScope['directory']) => {
    const variant = selection.model.variant;
    if (!variant) return selection;
    let models;
    try {
      models = await readCatalog(directory);
    } catch (error) {
      console.warn('[routing] model catalog unavailable, keeping the saved variant:', errorMessage(error));
      return selection;
    }
    const { providerID, id } = selection.model;
    const entry = models.find((model) => model.providerID === providerID && model.modelID === id);
    if (!entry || entry.variants.some((known) => known.id === variant)) return selection;
    console.warn(`[routing] ${providerID}/${id} has no "${variant}" thinking level; using its default`);
    return {
      ...selection,
      model: { providerID, id },
      decision: { ...selection.decision, variant: null },
    };
  };

  const resolveAutoSelection = async ({ sessionId, directory, model, agent, requestText, checkAgent }: AutoSelectionInput) => {
    if (!isAutoModel(model)) return null;
    const state = await describe();
    const config = state.config;
    if (!config?.fallback) {
      throw Object.assign(new Error('Auto routing is selected but no fallback model is configured'), { status: 400 });
    }
    const decision: RoutingAttempt = { sessionId, at: now(), category: null, confidence: 0, reason: 'not-ready', ms: 0 };
    let selection;
    let chosenCategory: RoutingCategory | null = null;
    let history: HistoryEntry[] = [];
    let lastAnswer: CacheHoldInput['lastAnswer'] = null;
    try {
      ({ history, lastAnswer } = await readHistory({ sessionId, directory }));
    } catch (error) {
      console.warn('[routing] history unavailable, routing on the request alone:', errorMessage(error));
    }
    if (state.autoReady) {
      try {
        const { endpoint } = await resolveAccess();
        if (!endpoint) throw new Error('No classification provider is available');
        const request = (requestText ?? '').trim();
        const { answers, ms } = await jev.ask(buildRoutingRequest({ categories: enabledCategories(config), history, request }), endpoint);
        const result = decideRouting(answers.category, { categories: enabledCategories(config), minConfidence: config.minConfidence });
        decision.category = result.category?.id ?? null;
        decision.confidence = result.confidence;
        decision.reason = result.reason;
        decision.ms = ms;
        chosenCategory = result.category;
        const routed = routedAgents.get(sessionId);
        const composerAgent = routed && agent === routed.agent ? routed.previous : agent;
        const held = await cacheHold({ config, fallback: config.fallback, chosen: result.category, composerAgent, lastAnswer, sessionId, directory });
        if (held && result.category) {
          decision.category = held.id;
          decision.cacheHold = { requested: result.category.id };
        }
        selection = chooseSelection(config.fallback, held ?? result.category);
      } catch (error) {
        decision.reason = 'error';
        decision.error = errorMessage(error);
        selection = chooseSelection(config.fallback, null);
      }
    } else {
      selection = chooseSelection(config.fallback, null);
    }
    selection = await cacheGate({ config, fallback: config.fallback, selection, chosenCategory, lastAnswer, decision, sessionId, directory, composerAgent: agent ?? null });
    selection = await withKnownVariant(selection, directory);
    const sendAgent = await agentForSend({
      sessionId, directory, categoryAgent: selection.decision.agent, composerAgent: agent ?? null, checkAgent,
    });
    const completeDecision = Object.assign(decision, selection.decision);
    broadcast('openchamber:routing.decision', completeDecision);
    return { model: selection.model, agent: sendAgent, decision: completeDecision };
  };

  const noteModelSelection = (sessionId: string, model: JsonValue | undefined, directory?: string | null) => {
    if (!sessionId) return false;
    if (!isAutoModel(model)) {
      autoSessions.delete(sessionId);
      routedAgents.delete(sessionId);
      return false;
    }
    autoSessions.delete(sessionId);
    autoSessions.set(sessionId, { directory: directory ?? null, at: now() });
    while (autoSessions.size > AUTO_SESSION_LIMIT) {
      const oldest = autoSessions.keys().next();
      if (!oldest.done) autoSessions.delete(oldest.value);
    }
    return true;
  };

  const isAutoSession = (sessionId: string) => Boolean(sessionId) && autoSessions.has(sessionId);

  const applySessionSelection = async (sessionId: string, directory: SessionScope['directory'], selection: { model: RoutingModelRef; agent: string | null }) => {
    const client = openCodeClient(directory);
    await client.session.switchModel({ sessionID: sessionId, model: selection.model });
    if (selection.agent) await client.session.switchAgent({ sessionID: sessionId, agent: selection.agent });
  };

  const routeSend = async ({ sessionId, directory, body }: SessionScope & { body: RoutingBody }) => {
    const resolved = await resolveAutoSelection({
      sessionId,
      directory,
      model: AUTO_MODEL_REF,
      agent: agentBodySchema.safeParse(body).data?.agent ?? null,
      requestText: routingRequestTextOf(body),
    });
    if (!resolved) return null;
    await applySessionSelection(sessionId, directory, resolved);
    if (resolved.agent && directory) await afterAgentSwitch?.(sessionId, directory);
    return resolved.decision;
  };

  const readCall = readToolCall ?? (async ({ sessionID, messageID, id }: { sessionID: string; messageID: string; id: string }): Promise<ToolCallInput | null> => {
    const message = await openCodeClient(null).session.message.get(
      { sessionID, messageID },
      { signal: AbortSignal.timeout(TOOL_CALL_READ_TIMEOUT_MS) },
    );
    for (const part of messageContentSchema.safeParse(message).data?.content ?? []) {
      const call = toolCallSchema.safeParse(part);
      if (call.success && call.data.id === id) return { name: call.data.name, input: call.data.state.input };
    }
    return null;
  });

  const classifyHookAction = async (action: SafetyAction): Promise<HookPermissionVerdict> => {
    const { endpoint } = await resolveAccess();
    if (!endpoint) return { effect: 'ask', reason: 'unavailable', kind: null };
    const { answers } = await jev.ask(buildPermissionRequest(action), endpoint);
    const verdict = decidePermission(answers);
    return verdict.hold
      ? { effect: 'ask', reason: 'classifier', kind: verdict.kind, category: verdict.category, message: holdMessage(verdict.kind) }
      : { effect: 'allow', reason: 'classifier', kind: null, category: verdict.category };
  };

  const evaluateHookPermission = async (event: HookPermissionEvent): Promise<HookPermissionVerdict> => {
    let call: ToolCallInput | null = null;
    if (event.source) {
      try {
        call = await readCall({ sessionID: event.sessionID, messageID: event.source.messageID, id: event.source.id });
      } catch (error) {
        console.warn('[routing] tool call unavailable, judging the permission request alone:', errorMessage(error));
      }
    }
    const action = safetyActionFor(event, call);
    const rule = safetyRuleFor(action);
    if (rule) return { effect: 'ask', reason: rule.rule, kind: rule.kind, message: holdMessage(rule.kind) };

    const key = JSON.stringify(action);
    const cached = hookDecisions.get(key);
    if (cached && now() - cached.at < HOOK_DECISION_TTL_MS) return cached.result;
    const result = classifyHookAction(action).catch((error): HookPermissionVerdict => {
      broadcast('openchamber:routing.safety-skipped', { sessionId: event.sessionID, directory: null, error: errorMessage(error) });
      return { effect: 'ask', reason: 'error', kind: null, error: errorMessage(error) };
    });
    hookDecisions.delete(key);
    hookDecisions.set(key, { at: now(), result });
    while (hookDecisions.size > HOOK_DECISION_LIMIT) {
      const oldest = hookDecisions.keys().next();
      if (!oldest.done) hookDecisions.delete(oldest.value);
    }
    const verdict = await result;
    if (verdict.reason !== 'classifier' && hookDecisions.get(key)?.result === result) hookDecisions.delete(key);
    return verdict;
  };

  const registerRoutes = (app: Application, express: Pick<ExpressFactory, 'json'>, authorize: (req: Pick<Request, 'socket' | 'headers'>) => boolean) => {
    registerPermissionEvaluateRoute(app, express, { authorizeRequest: authorize, evaluate: evaluateHookPermission });
  };

  const legacySafetyNetEnabled = async () => {
    try {
      return (await store.readConfig()).safetyNet.enabled === true;
    } catch {
      return false;
    }
  };

  const updateConfig = async (input: Parameters<typeof parseEffectiveConfig>[0]) => {
    const config = parseEffectiveConfig(input);
    await store.writeConfig(config);
    return publishUpdated();
  };

  const setToken = async (token: JsonValue | undefined) => {
    const parsed = z.string().trim().min(1).max(4000).safeParse(token);
    if (!parsed.success) throw Object.assign(new Error('A Jev API key is required'), { status: 400 });
    if (enterpriseMode()) throw Object.assign(new Error(ENTERPRISE_MODE_ERROR), { status: 403 });
    await store.writeToken(parsed.data);
    await store.writeClassifierSource('typesafe');
    return publishUpdated();
  };

  const clearToken = async () => {
    await store.clearToken();
    return publishUpdated();
  };

  const setGeminiModel = async (model: JsonValue | undefined) => {
    if (enterpriseMode()) throw Object.assign(new Error(ENTERPRISE_MODE_ERROR), { status: 403 });
    const parsed = geminiModelSchema.safeParse(model);
    if (!parsed.success) throw Object.assign(new Error('Choose Gemini Decision 1 or Gemini Decision 2'), { status: 400 });
    await store.writeGeminiModel(parsed.data);
    return publishUpdated();
  };

  const setGeminiKey = async (key: JsonValue | undefined) => {
    const parsed = geminiKeySchema.safeParse(key);
    if (!parsed.success) throw Object.assign(new Error('A Gemini API key is required, without spaces or control characters'), { status: 400 });
    if (enterpriseMode()) throw Object.assign(new Error(ENTERPRISE_MODE_ERROR), { status: 403 });
    await store.writeGeminiKey(parsed.data);
    await store.writeClassifierSource('gemini');
    return publishUpdated();
  };

  const clearGeminiKey = async () => {
    await store.clearGeminiKey();
    return publishUpdated();
  };

  const setClassifierSource = async (source: JsonValue | undefined) => {
    const parsed = z.enum(CLASSIFIER_SOURCES).safeParse(source);
    if (!parsed.success) throw Object.assign(new Error(`Unknown classification provider: ${String(source)}`), { status: 400 });
    const allowedInEnterprise = parsed.data === 'off' || (parsed.data === 'custom' && readPinnedEndpoint() !== null);
    if (enterpriseMode() && !allowedInEnterprise) throw Object.assign(new Error(ENTERPRISE_MODE_ERROR), { status: 403 });
    await store.writeClassifierSource(parsed.data);
    return publishUpdated();
  };

  const parseCustomEndpointInput = (input: CustomEndpointInput) => {
    const parsed = customEndpointInputSchema.safeParse(input);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.path[0] === 'format'
        ? 'Unknown endpoint format'
        : 'A URL and a model are required';
      throw Object.assign(new Error(message), { status: 400 });
    }
    return parsed.data;
  };

  const setCustomEndpoint = async (input: CustomEndpointInput) => {
    if (readPinnedEndpoint()) throw pinnedEndpointError();
    if (enterpriseMode()) throw Object.assign(new Error(ENTERPRISE_MODE_ERROR), { status: 403 });
    const { url: rawUrl, model, key, format } = parseCustomEndpointInput(input);
    const url = parseCustomEndpointUrl(rawUrl);
    const keepKey = key === undefined || key === '';
    const previous = keepKey ? await store.readCustomEndpoint() : null;
    const savedKey = previous?.url === url ? previous.key : key;
    const endpoint: CustomEndpoint = { url, model };
    if (savedKey) endpoint.key = savedKey;
    if (format) endpoint.format = format;
    await store.writeCustomEndpoint(endpoint);
    if (key !== null) await store.writeClassifierSource('custom');
    return publishUpdated();
  };

  const clearCustomEndpoint = async () => {
    if (readPinnedEndpoint()) throw pinnedEndpointError();
    await store.clearCustomEndpoint();
    return publishUpdated();
  };

  const testClassifier = async (draft?: CustomEndpointInput, savedCustom = false) => {
    let source;
    let endpoint;
    if (draft !== undefined) {
      if (readPinnedEndpoint()) throw pinnedEndpointError();
      if (enterpriseMode()) throw Object.assign(new Error(ENTERPRISE_MODE_ERROR), { status: 403 });
      const parsed = parseCustomEndpointInput(draft);
      source = 'custom';
      const customEndpoint: CustomEndpoint = { url: parseCustomEndpointUrl(parsed.url), model: parsed.model };
      const previous = parsed.key === null || parsed.key ? null : await store.readCustomEndpoint();
      const key = parsed.key || (previous?.url === customEndpoint.url ? previous.key : undefined);
      if (key) customEndpoint.key = key;
      if (parsed.format) customEndpoint.format = parsed.format;
      endpoint = classifierEndpoint('custom', {
        customEndpoint,
      });
    } else if (savedCustom) {
      const pinned = readPinnedEndpoint();
      if (enterpriseMode() && !pinned) throw Object.assign(new Error(ENTERPRISE_MODE_ERROR), { status: 403 });
      const customEndpoint = pinned ?? await store.readCustomEndpoint();
      source = 'custom';
      endpoint = customEndpoint ? classifierEndpoint('custom', { customEndpoint }) : null;
    } else {
      const access = await resolveAccess();
      source = access.classifier.effective;
      endpoint = access.endpoint;
    }
    if (!source || !endpoint) return { ok: false, reason: 'unavailable' };
    try {
      const { answers, ms } = await jev.ask(buildProbeRequest(), endpoint);
      if (!isProbeAnswer(answers.probe)) return { ok: false, reason: 'unparsable', source, model: endpoint.model };
      return { ok: true, source, model: endpoint.model, ms };
    } catch (error) {
      if (hasTimeoutCode(error)) return { ok: false, reason: 'timeout', source, model: endpoint.model };
      if (hasHttpStatus(error)) return { ok: false, reason: 'http', status: error.status, source, model: endpoint.model };
      if (error instanceof SyntaxError || /no answers/.test(errorMessage(error))) {
        return { ok: false, reason: 'unparsable', source, model: endpoint.model };
      }
      return { ok: false, reason: 'network', message: errorMessage(error), source, model: endpoint.model };
    }
  };

  const currentClassifierEndpoint = async () => (await resolveAccess()).endpoint;

  return {
    describe,
    classifierEndpoint: currentClassifierEndpoint,
    noteModelSelection,
    isAutoSession,
    resolveAutoSelection,
    applySessionSelection,
    routeSend,
    evaluateHookPermission,
    registerRoutes,
    legacySafetyNetEnabled,
    updateConfig,
    setToken,
    clearToken,
    setGeminiKey,
    setGeminiModel,
    clearGeminiKey,
    setClassifierSource,
    setCustomEndpoint,
    clearCustomEndpoint,
    testClassifier,
  };
}
