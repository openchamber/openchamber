import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachmentHint, createRoutingRuntime, readOpenCodeKeys, requestTextOf, routingRequestTextOf } from './runtime.js';
import { resolveEffectiveConfig } from './store.js';
import { excerptHead, excerptHeadTail, turnsToHistory } from './history.js';
import { createJevClient, decidePermission, decideRouting } from './jev.js';
import { SAFETY_RISKY_CATEGORIES } from './defaults.js';
import { classifierEndpoint, parseCustomEndpointUrl, readPinnedCustomEndpoint, resolveClassifier } from './classifier.js';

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
  warmSessions = [],
  // The agent OpenCode holds per session; tests switch it the way a send does.
  sessionAgents = {},
  // Tool calls by id, as the message the hook event names holds them; an Error makes the read fail.
  toolCalls = {},
  afterAgentSwitch = null,
} = {}) => {
  const events = [];
  const clock = { now: nowMs };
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
    readGeminiModel: vi.fn(async () => 'gemini-decision-1'),
    writeGeminiModel: vi.fn(async () => undefined),
    writeGeminiKey: vi.fn(async () => undefined),
    clearGeminiKey: vi.fn(async () => undefined),
  };
  const jev = { ask: vi.fn(async () => { if (askError) throw askError; return { answers, ms: 12 }; }) };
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
    readProviderKeys: () => ({ zenKey: null, openrouterKey: null, vercelKey: null, geminiKey: null, ...providerKeys }),
    zenPromotionActive,
    enterpriseMode: () => enterprise,
    readPinnedEndpoint: () => pinned,
    listCatalogModels: async () => {
      if (catalog instanceof Error) throw catalog;
      return catalog;
    },
    readSessionHistory: async () => ({ history: [], lastAnswer }),
    readConfigEntries,
    readSessionAgent: async ({ sessionId }) => {
      if (sessionAgents.unreadable) throw new Error('OpenCode down');
      return sessionAgents[sessionId] ?? null;
    },
    isSessionWarm: (sessionId) => warmSessions.includes(sessionId),
    afterAgentSwitch,
    readToolCall: async ({ id }) => {
      if (toolCalls instanceof Error) throw toolCalls;
      return toolCalls[id] ?? null;
    },
    now: () => clock.now,
  });
  return { runtime, store, jev, events, readConfigEntries, clock };
};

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
  it('holds a permission by its category: everything but routine work', () => {
    expect(decidePermission({ kind: { choice: 'rewrite_history', confidence: 0.4 } })).toEqual({ hold: true, category: 'rewrite_history', kind: 'git_history' });
    expect(decidePermission({ kind: { choice: 'logins_and_secrets' } })).toEqual({ hold: true, category: 'logins_and_secrets', kind: null });
    expect(decidePermission({ kind: { choice: 'remote_change' } })).toEqual({ hold: true, category: 'remote_change', kind: 'external_side_effect' });
    for (const category of Object.keys(SAFETY_RISKY_CATEGORIES)) expect(decidePermission({ kind: { choice: category } }).hold, category).toBe(true);
    expect(decidePermission({ kind: { choice: 'routine' } })).toEqual({ hold: false, category: 'routine', kind: null });
    expect(decidePermission({ kind: { choice: 'own_pull_request' } })).toEqual({ hold: false, category: 'own_pull_request', kind: null });
    expect(decidePermission({ kind: { choice: 'github_write' } })).toEqual({ hold: true, category: 'github_write', kind: 'external_side_effect' });
  });
  it('refuses an answer that names no category, so the action waits', () => {
    for (const answers of [{}, { kind: {} }, { kind: { choice: '' } }, { kind: { choice: 'read_only' } }, { kind: { choice: 'toString' } }, { kind: { choice: true } }, { ask: { noul: 0.01 } }]) {
      expect(() => decidePermission(answers), JSON.stringify(answers)).toThrow(/no usable answer/);
    }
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

  it('keeps the agent to go back to when a scheduled send refuses the routed one', async () => {
    const config = readyConfig();
    config.categories = config.categories.map((c) => (c.id === 'research' ? { ...c, agent: 'review' } : c));
    const answers = {};
    const sessionAgents = { s1: 'build' };
    const made = { ...makeRuntime({ config, answers, sessionAgents }), answers, sessionAgents };
    await route(made, 'hard');
    made.answers.category = { choice: 'research', confidence: 0.95 };
    const refused = Object.assign(new Error("Agent 'review' is not available in this task's project"), { statusCode: 422 });
    const checkAgent = async () => { throw refused; };
    await expect(made.runtime.resolveAutoSelection({ sessionId: 's1', model: AUTO, agent: 'plan', requestText: 'go', checkAgent })).rejects.toBe(refused);
    expect((await route(made, 'trivial', 'plan')).agent).toBe('build');
  });

  it('keeps the agent to go back to when a scheduled send without an agent is refused', async () => {
    const made = setup();
    await route(made, 'hard');
    made.sessionAgents.s1 = 'review';
    made.answers.category = { choice: 'trivial', confidence: 0.95 };
    const refused = new Error('Scheduled task was cancelled');
    const checkAgent = vi.fn(async () => { throw refused; });
    await expect(made.runtime.resolveAutoSelection({ sessionId: 's1', model: AUTO, requestText: 'go', checkAgent })).rejects.toBe(refused);
    expect(checkAgent).toHaveBeenCalledWith(null);
    made.sessionAgents.s1 = 'plan';
    expect((await route(made, 'trivial', 'plan')).agent).toBe('build');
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

  // The gate: an uncertain or failed classification must not evict a warm model either.
  const uncertain = async ({ confidence = 0.4, choice = 'hard', askError, config = cacheConfig(), lastAnswer, configEntries, agent = 'build', warmSessions, sessionAgents } = {}) => {
    const made = makeRuntime({ config, lastAnswer, configEntries, warmSessions, sessionAgents, nowMs: NOW, answers: { category: { choice, confidence } }, askError });
    const resolved = await made.runtime.resolveAutoSelection({ sessionId: 's1', model: AUTO, agent, requestText: 'push it' });
    return { ...made, resolved };
  };

  it('holds the warm model when the classifier is not sure, keeping the variant it answered on', async () => {
    const { resolved } = await uncertain({ lastAnswer: { ...answeredBy(HARD, 2), variant: 'xhigh' } });
    expect(resolved.model).toEqual({ providerID: 'openai', id: 'gpt-6-astra', variant: 'xhigh' });
    expect(resolved.agent).toBe('build');
    expect(resolved.decision).toMatchObject({ category: 'hard', reason: 'low-confidence', cacheHold: { requested: 'low-confidence' } });
  });

  it("falls back to the held category's variant when the answer carries none", async () => {
    const { resolved } = await uncertain({ lastAnswer: answeredBy(HARD, 2) });
    expect(resolved.model).toEqual({ providerID: 'openai', id: 'gpt-6-astra', variant: 'high' });
  });

  it('holds the warm model when the classifier fails', async () => {
    const { resolved } = await uncertain({ askError: new Error('Jev down'), lastAnswer: answeredBy(HARD, 2) });
    expect(resolved.model).toMatchObject({ providerID: 'openai', id: 'gpt-6-astra' });
    expect(resolved.decision).toMatchObject({ category: 'hard', reason: 'error', cacheHold: { requested: 'error' } });
  });

  it('holds the warm model when the classifier names an unknown category', async () => {
    const { resolved } = await uncertain({ choice: 'no-such-category', confidence: 0.95, lastAnswer: answeredBy(HARD, 2) });
    expect(resolved.model).toMatchObject({ providerID: 'openai', id: 'gpt-6-astra' });
    expect(resolved.decision).toMatchObject({ category: 'hard', reason: 'unknown-category', cacheHold: { requested: 'unknown-category' } });
  });

  it('gates the not-ready fallback too', async () => {
    const config = cacheConfig();
    config.enabled = false;
    const { resolved } = await uncertain({ config, lastAnswer: answeredBy(HARD, 2) });
    expect(resolved.model).toMatchObject({ providerID: 'openai', id: 'gpt-6-astra' });
    expect(resolved.decision).toMatchObject({ category: 'hard', reason: 'not-ready', cacheHold: { requested: 'not-ready' } });
  });

  it('drops to the fallback once the cache is cold, and counts the warming window', async () => {
    const cold = await uncertain({ lastAnswer: answeredBy(HARD, 6) });
    expect(cold.resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
    expect(cold.resolved.decision.cacheHold).toBeUndefined();

    const warming = [{ info: { warming: true } }];
    expect((await uncertain({ lastAnswer: answeredBy(HARD, 20), configEntries: warming })).resolved.decision.category).toBe('hard');
    const expired = await uncertain({ lastAnswer: answeredBy(HARD, 36), configEntries: warming });
    expect(expired.resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
    expect(expired.resolved.decision.cacheHold).toBeUndefined();
  });

  it('holds a kept-warm session without reading the OpenCode config, and treats an unreadable one as cold', async () => {
    const warm = await uncertain({ lastAnswer: answeredBy(HARD, 50), warmSessions: ['s1'] });
    expect(warm.resolved.decision.category).toBe('hard');
    expect(warm.readConfigEntries).not.toHaveBeenCalled();

    const unreadable = await uncertain({ lastAnswer: answeredBy(HARD, 20), configEntries: new Error('OpenCode down') });
    expect(unreadable.resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
  });

  it('switches with the setting off or no settled answer', async () => {
    const off = cacheConfig();
    off.preserveCache = false;
    expect((await uncertain({ config: off, lastAnswer: answeredBy(HARD, 1) })).resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
    expect((await uncertain({ lastAnswer: null })).resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
  });

  it('does not hold a fallback model no enabled category runs on', async () => {
    const config = cacheConfig();
    config.categories = config.categories.map((c) => {
      if (c.id === 'trivial') return { ...c, model: { providerID: 'anthropic', modelID: 'claude-haiku-4' } };
      if (c.id === 'research' || c.id === 'implement') return { ...c, enabled: false };
      return c;
    });
    const { resolved } = await uncertain({ config, lastAnswer: answeredBy(HARD, 1) });
    expect(resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
    expect(resolved.decision.cacheHold).toBeUndefined();
  });

  it('leaves a user category alone even while the cache is warm', async () => {
    const config = cacheConfig();
    config.categories.push({ id: 'docs', builtin: false, enabled: true, name: 'Docs', description: 'Docs', model: null, variant: null, agent: null });
    const { resolved } = await uncertain({ choice: 'docs', confidence: 0.95, config, lastAnswer: answeredBy(HARD, 1) });
    expect(resolved.decision.category).toBe('docs');
    expect(resolved.decision.cacheHold).toBeUndefined();
    expect(resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
  });

  it('does not hold when the send would restore the agent routing set', async () => {
    // readyConfig's hard runs the plan agent; after a hard turn the session is on plan.
    const answers = { category: { choice: 'hard', confidence: 0.95 } };
    const sessionAgents = { s1: 'build' };
    const made = makeRuntime({ config: readyConfig(), sessionAgents, answers, lastAnswer: answeredBy(HARD, 1), nowMs: NOW });
    const first = await made.runtime.resolveAutoSelection({ sessionId: 's1', model: AUTO, agent: null, requestText: 'plan it' });
    expect(first.agent).toBe('plan');
    sessionAgents.s1 = 'plan';
    answers.category = { choice: 'hard', confidence: 0.4 };
    const resolved = await made.runtime.resolveAutoSelection({ sessionId: 's1', model: AUTO, agent: 'plan', requestText: 'push it' });
    expect(resolved.decision.cacheHold).toBeUndefined();
    expect(resolved.model).toMatchObject({ providerID: 'anthropic', id: 'claude-sonnet-5' });
    expect(resolved.agent).toBe('build');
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

    const decisionsUrl = 'https://gateway.example.com/v1/decisions';
    let decisionsCall = null;
    const decisionsFetch = async (callUrl, init) => {
      decisionsCall = { url: callUrl, headers: init.headers, body: JSON.parse(init.body) };
      return { ok: true, status: 200, text: async () => JSON.stringify({ model: 'openai/gpt-5-mini', answers: [] }) };
    };
    await createJevClient({ fetchImpl: decisionsFetch }).ask(
      { state: 'x', questions: {} },
      classifierEndpoint('custom', { customEndpoint: { url: decisionsUrl, model: 'openai/gpt-5-mini', key: 'gw-key', format: 'decisions' } }),
    );
    expect(decisionsCall).toEqual({
      url: decisionsUrl,
      headers: { authorization: 'Bearer gw-key', 'content-type': 'application/json' },
      body: { model: 'openai/gpt-5-mini', input: [{ role: 'user', content: [{ type: 'input_text', text: JSON.stringify('x') }] }], questions: [] },
    });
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
    const afterAgentSwitch = vi.fn(async () => { calls.push({ path: 'after the agent switch' }); });
    const { runtime, jev } = makeRuntime({ answers: { category: { choice: 'hard', confidence: 0.97 } }, afterAgentSwitch });

    await runtime.routeSend({ sessionId: 's1', directory: '/repo', body: { answer: { plan: 'rewrite the scheduler' } } });

    expect(jev.ask.mock.calls[0][0].state.request).toBe('rewrite the scheduler');
    expect(calls).toEqual([
      { path: '/api/session/s1/model', body: { model: { providerID: 'openai', id: 'gpt-6-astra', variant: 'high' } } },
      { path: '/api/session/s1/agent', body: { agent: 'plan' } },
      { path: 'after the agent switch' },
    ]);
    expect(afterAgentSwitch).toHaveBeenCalledWith('s1', '/repo');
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

describe('legacySafetyNetEnabled', () => {
  it('reads the old global safety-net switch for the policy conversion', async () => {
    expect(await makeRuntime({ answers: {} }).runtime.legacySafetyNetEnabled()).toBe(true);
    const off = readyConfig();
    off.safetyNet.enabled = false;
    expect(await makeRuntime({ config: off, answers: {} }).runtime.legacySafetyNetEnabled()).toBe(false);
  });
});

describe('evaluateHookPermission', () => {
  // What OpenCode's permission.evaluate hook hands over for `cd . && git push --force origin main | head -3`:
  // the parts it parsed, without `cd .`; the message holds the call with the full command.
  const COMMAND = 'cd . && git push --force origin main | head -3';
  const shellEvent = (overrides = {}) => ({
    sessionID: 's1', action: 'shell', resources: ['git push --force origin main', 'head -3'],
    source: { messageID: 'm1', id: 'call_1' }, effect: 'allow', ...overrides,
  });
  const calls = { call_1: { name: 'shell', input: { command: COMMAND, description: 'push' } } };
  const hold = { kind: { choice: 'rewrite_history', confidence: 0.9 } };
  const routine = { kind: { choice: 'routine', confidence: 0.9 } };

  it('judges the full command the tool call carries, and stops with the reason on the card', async () => {
    const { runtime, jev, events } = makeRuntime({ answers: hold, toolCalls: calls });
    expect(await runtime.evaluateHookPermission(shellEvent())).toEqual({
      effect: 'ask', reason: 'classifier', kind: 'git_history', category: 'rewrite_history', message: 'Held by safety net · git_history',
    });
    expect(jev.ask.mock.calls[0][0].state).toEqual({ permission: { type: 'bash', metadata: { command: COMMAND } } });
    expect(events).toEqual([]);
  });

  it('lets a routine action run', async () => {
    const { runtime } = makeRuntime({ answers: routine, toolCalls: calls });
    expect(await runtime.evaluateHookPermission(shellEvent())).toEqual({ effect: 'allow', reason: 'classifier', kind: null, category: 'routine' });
  });

  it('lets an update of the agent\'s own pull request run without a card', async () => {
    const edit = { call_1: { name: 'shell', input: { command: 'gh pr edit 42 --title "Fix"' } } };
    const event = { sessionID: 's1', action: 'shell', resources: ['gh pr edit 42 --title "Fix"'], source: { messageID: 'm1', id: 'call_1' }, effect: 'ask' };
    const { runtime } = makeRuntime({ answers: { kind: { choice: 'own_pull_request', confidence: 0.9 } }, toolCalls: edit });
    expect(await runtime.evaluateHookPermission(event)).toEqual({ effect: 'allow', reason: 'classifier', kind: null, category: 'own_pull_request' });
  });

  it('keeps a comment on a pull request waiting for the user', async () => {
    const comment = { call_1: { name: 'shell', input: { command: 'gh pr comment 42 --body "Done"' } } };
    const event = { sessionID: 's1', action: 'shell', resources: ['gh pr comment 42 --body "Done"'], source: { messageID: 'm1', id: 'call_1' }, effect: 'ask' };
    const { runtime } = makeRuntime({ answers: { kind: { choice: 'github_write', confidence: 0.9 } }, toolCalls: comment });
    expect(await runtime.evaluateHookPermission(event)).toEqual({ effect: 'ask', reason: 'classifier', kind: 'external_side_effect', category: 'github_write', message: 'Held by safety net · external_side_effect' });
  });

  it('keeps the action waiting and says the check failed when the answer names no category', async () => {
    const { runtime, jev, events } = makeRuntime({ answers: { kind: { choice: 'something_else', confidence: 0.99 } }, toolCalls: calls });
    expect(await runtime.evaluateHookPermission(shellEvent())).toMatchObject({ effect: 'ask', reason: 'error', kind: null });
    expect(events.map((event) => event.type)).toEqual(['openchamber:routing.safety-skipped']);
    await runtime.evaluateHookPermission(shellEvent());
    expect(jev.ask).toHaveBeenCalledTimes(2);
  });

  it('holds a category that has no label of its own with the plain line on the card', async () => {
    const { runtime } = makeRuntime({ answers: { kind: { choice: 'logins_and_secrets' } }, toolCalls: calls });
    expect(await runtime.evaluateHookPermission(shellEvent())).toMatchObject({ effect: 'ask', reason: 'classifier', kind: null, message: 'Held by safety net' });
  });

  it('classifies one action once while OpenCode evaluates it again, and again once the answer is old', async () => {
    const { runtime, jev, clock } = makeRuntime({ answers: hold, toolCalls: calls });
    await Promise.all([runtime.evaluateHookPermission(shellEvent()), runtime.evaluateHookPermission(shellEvent())]);
    await runtime.evaluateHookPermission(shellEvent({ effect: 'ask' }));
    expect(jev.ask).toHaveBeenCalledTimes(1);
    clock.now += 61_000;
    await runtime.evaluateHookPermission(shellEvent());
    expect(jev.ask).toHaveBeenCalledTimes(2);
    await runtime.setClassifierSource('custom');
    await runtime.evaluateHookPermission(shellEvent());
    expect(jev.ask).toHaveBeenCalledTimes(3);
  });

  it('asks again after a failed classification instead of remembering it', async () => {
    const { runtime, jev } = makeRuntime({ askError: Object.assign(new Error('Jev timed out after 4000ms'), { code: 'timeout' }), toolCalls: calls });
    expect(await runtime.evaluateHookPermission(shellEvent())).toEqual({ effect: 'ask', reason: 'error', kind: null, error: 'Jev timed out after 4000ms' });
    await runtime.evaluateHookPermission(shellEvent());
    expect(jev.ask).toHaveBeenCalledTimes(2);
  });

  it('asks without a usable classification provider', async () => {
    const { runtime, jev } = makeRuntime({ token: null, zenPromotionActive: false, answers: {}, toolCalls: calls });
    expect(await runtime.evaluateHookPermission(shellEvent())).toEqual({ effect: 'ask', reason: 'unavailable', kind: null });
    expect(jev.ask).not.toHaveBeenCalled();
  });

  it('stops a merge of a pull request before any classifier, in the full command or a tool', async () => {
    const merge = { call_1: { name: 'shell', input: { command: 'git fetch && gh pr merge 42 --squash' } } };
    const { runtime, jev } = makeRuntime({ answers: routine, toolCalls: merge });
    expect(await runtime.evaluateHookPermission(shellEvent({ resources: ['git fetch', 'gh pr merge 42 --squash'] }))).toEqual({
      effect: 'ask', reason: 'merge', kind: 'external_side_effect', message: 'Held by safety net · external_side_effect',
    });
    const tool = { name: 'github_merge_pull_request', input: { repo: 'openchamber', number: 3650 } };
    const { runtime: other } = makeRuntime({ answers: routine, toolCalls: { call_2: tool } });
    expect(await other.evaluateHookPermission({ sessionID: 's1', action: 'github_merge_pull_request', resources: ['*'], metadata: { input: tool.input }, source: { messageID: 'm1', id: 'call_2' }, effect: 'ask' }))
      .toMatchObject({ effect: 'ask', reason: 'merge' });
    expect(jev.ask).not.toHaveBeenCalled();
  });

  it('shapes edits, web fetches and MCP calls from their own input', async () => {
    const toolCalls = {
      e: { name: 'edit', input: { path: 'src/a.ts', oldString: 'a\nb', newString: 'c' } },
      w: { name: 'write', input: { path: 'src/b.ts', content: 'x'.repeat(1600) } },
      f: { name: 'webfetch', input: { url: 'https://example.com/a', format: 'markdown' } },
      m: { name: 'lab_echo', input: { text: 'hi' } },
    };
    const { runtime, jev } = makeRuntime({ answers: routine, toolCalls });
    await runtime.evaluateHookPermission({ sessionID: 's1', action: 'edit', resources: ['src/a.ts'], source: { messageID: 'm', id: 'e' }, effect: 'allow' });
    await runtime.evaluateHookPermission({ sessionID: 's1', action: 'edit', resources: ['src/b.ts'], source: { messageID: 'm', id: 'w' }, effect: 'allow' });
    await runtime.evaluateHookPermission({ sessionID: 's1', action: 'webfetch', resources: ['https://example.com/a'], source: { messageID: 'm', id: 'f' }, effect: 'allow' });
    await runtime.evaluateHookPermission({ sessionID: 's1', action: 'lab_echo', resources: ['*'], metadata: { input: { text: 'hi' } }, source: { messageID: 'm', id: 'm' }, effect: 'allow' });
    const states = jev.ask.mock.calls.map(([request]) => request.state.permission);
    expect(states[0]).toEqual({ type: 'edit', metadata: { filePath: 'src/a.ts', diff: '- a\n- b\n+ c' } });
    expect(states[1].metadata.diff).toBe(`+ ${'x'.repeat(1500)}\n+ ... (100 more characters)`);
    expect(states[2]).toEqual({ type: 'webfetch', metadata: { url: 'https://example.com/a' } });
    expect(states[3]).toEqual({ type: 'mcp', metadata: { tool: 'lab_echo', arguments: { text: 'hi' } } });
  });

  it('judges the event itself when the call that asked is another tool or its message cannot be read', async () => {
    // A fetch inside a Code Mode program: the source names the execute call, whose input is the program.
    const execute = { call_1: { name: 'execute', input: { code: 'await fetch(url)' } } };
    const { runtime, jev } = makeRuntime({ answers: routine, toolCalls: execute });
    await runtime.evaluateHookPermission({ sessionID: 's1', action: 'webfetch', resources: ['https://example.com/x'], metadata: { method: 'POST', url: 'https://example.com/x' }, source: { messageID: 'm1', id: 'call_1' }, effect: 'allow' });
    expect(jev.ask.mock.calls[0][0].state.permission).toEqual({ type: 'webfetch', metadata: { url: 'https://example.com/x', method: 'POST' } });

    const { runtime: unreadable, jev: jev2 } = makeRuntime({ answers: routine, toolCalls: new Error('OpenCode down') });
    await unreadable.evaluateHookPermission(shellEvent());
    expect(jev2.ask.mock.calls[0][0].state.permission).toEqual({ type: 'bash', metadata: { command: 'git push --force origin main\nhead -3' } });

    // An automation asks for shell with its program in the metadata; the program must reach the classifier.
    const automation = { automation: 'nightly', unattended: true, code: 'await $`rm -rf dist`' };
    const { runtime: scheduled, jev: jev4 } = makeRuntime({ answers: routine, toolCalls: { a: { name: 'automation', input: { code: automation.code } } } });
    await scheduled.evaluateHookPermission({ sessionID: 's1', action: 'shell', resources: ['*'], metadata: automation, source: { messageID: 'm1', id: 'a' }, effect: 'allow' });
    expect(jev4.ask.mock.calls[0][0].state.permission).toEqual({ type: 'shell', patterns: ['*'], metadata: automation });
    expect(await scheduled.evaluateHookPermission({ sessionID: 's1', action: 'shell', resources: ['*'], metadata: { ...automation, code: 'await $`gh pr merge 7`' }, source: { messageID: 'm1', id: 'a' }, effect: 'allow' }))
      .toMatchObject({ effect: 'ask', reason: 'merge' });

    const { runtime: other, jev: jev3 } = makeRuntime({ answers: routine, toolCalls: calls });
    await other.evaluateHookPermission({ sessionID: 's1', action: 'external_directory', resources: ['/etc/*'], source: { messageID: 'm1', id: 'call_1' }, effect: 'ask' });
    expect(jev3.ask.mock.calls[0][0].state.permission).toEqual({ type: 'external_directory', patterns: ['/etc/*'], metadata: {} });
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
    const { runtime, store, jev } = makeRuntime({ enterprise: true, classifierSource: 'typesafe', answers: {} });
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

    it('reads pinned format from policy or env and treats an invalid format as System One', () => {
      const fromFile = readPinnedCustomEndpoint({
        platform: 'linux',
        env: {},
        readFile: () => JSON.stringify({
          enterpriseMode: true,
          jev: { url: 'https://gateway.company.test/v1/decisions', model: 'openai/gpt-5-mini', format: 'decisions' },
        }),
      });
      expect(fromFile).toEqual({ url: 'https://gateway.company.test/v1/decisions', model: 'openai/gpt-5-mini', format: 'decisions' });

      const fromEnv = readPinnedCustomEndpoint({
        platform: 'linux',
        env: {
          OPENCHAMBER_JEV_URL: 'https://gateway.company.test/v1/decisions',
          OPENCHAMBER_JEV_MODEL: 'openai/gpt-5-mini',
          OPENCHAMBER_JEV_FORMAT: 'decisions',
        },
        readFile: () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); },
      });
      expect(fromEnv).toEqual({ url: 'https://gateway.company.test/v1/decisions', model: 'openai/gpt-5-mini', format: 'decisions' });

      const invalidFormat = readPinnedCustomEndpoint({
        platform: 'linux',
        env: {
          OPENCHAMBER_JEV_URL: 'https://gateway.company.test/v1/systemone',
          OPENCHAMBER_JEV_FORMAT: 'bogus',
        },
        readFile: () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); },
      });
      expect(invalidFormat).toEqual({ url: 'https://gateway.company.test/v1/systemone', model: 'jev-latest' });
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
    const { runtime, store, jev } = makeRuntime({ enterprise: true, classifierSource: 'gemini', geminiKey: 'own-g', answers: {} });
    await expect(runtime.setGeminiKey('g-secret')).rejects.toMatchObject({ status: 403 });
    await expect(runtime.setGeminiModel('gemini-decision-2')).rejects.toMatchObject({ status: 403 });
    expect(store.writeGeminiModel).not.toHaveBeenCalled();
    await expect(runtime.setClassifierSource('gemini')).rejects.toMatchObject({ status: 403 });
    expect(store.writeGeminiKey).not.toHaveBeenCalled();
    expect(store.writeClassifierSource).not.toHaveBeenCalled();
    expect(await runtime.classifierEndpoint()).toBeNull();
    expect(await runtime.evaluateHookPermission({ sessionID: 's1', action: 'shell', resources: ['ls'], effect: 'allow' })).toMatchObject({ effect: 'ask', reason: 'unavailable' });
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

  it('saves a custom endpoint with format decisions, omits absent format, and rejects unknown formats', async () => {
    const { runtime, store } = makeRuntime({ answers: {} });
    await runtime.setCustomEndpoint({ url: 'https://gateway.example.com/v1/decisions', model: 'openai/gpt-5-mini', format: 'decisions' });
    expect(store.writeCustomEndpoint).toHaveBeenLastCalledWith({
      url: 'https://gateway.example.com/v1/decisions',
      model: 'openai/gpt-5-mini',
      format: 'decisions',
    });

    await runtime.setCustomEndpoint({ url: 'https://jev.example.com/v1/systemone', model: 'jev-latest', format: null });
    expect(store.writeCustomEndpoint).toHaveBeenLastCalledWith({
      url: 'https://jev.example.com/v1/systemone',
      model: 'jev-latest',
    });

    await expect(runtime.setCustomEndpoint({
      url: 'https://jev.example.com/v1/systemone',
      model: 'jev-latest',
      format: 'xml',
    })).rejects.toMatchObject({ status: 400 });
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
    expect(zen.classification.sources.map((s) => s.id)).toEqual(['off', 'zen-promo', 'zen-key', 'openrouter', 'vercel', 'gemini', 'typesafe', 'custom']);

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

    const decisionsEndpoint = { url: 'https://gateway.example.com/v1/decisions', model: 'openai/gpt-5-mini', format: 'decisions' };
    const decisionsState = await makeRuntime({ token: null, classifierSource: 'custom', customEndpoint: decisionsEndpoint, answers: {} }).runtime.describe();
    expect(decisionsState.customEndpoint).toEqual({ url: decisionsEndpoint.url, model: 'openai/gpt-5-mini', keyPresent: false, pinned: false, format: 'decisions' });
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

  it('reuses the saved key only for the same classifier URL, for both previews and saves', async () => {
    const { runtime, jev, store } = makeRuntime({
      customEndpoint: { url: 'https://old.example/v1/decision', model: 'm', key: 'saved' },
      answers: { probe },
    });
    const result = await runtime.testClassifier({ url: 'https://new.example/v1/decision', model: 'jev-x', key: '', format: 'decisions' });
    expect(result).toMatchObject({ ok: true, source: 'custom', model: 'jev-x' });
    expect(jev.ask.mock.calls[0][1]).toMatchObject({ url: 'https://new.example/v1/decision', format: 'decisions' });
    expect(jev.ask.mock.calls[0][1].headers).not.toHaveProperty('authorization');
    await runtime.testClassifier({ url: 'https://old.example/v1/decision', model: 'jev-x' });
    expect(jev.ask.mock.calls[1][1].headers.authorization).toBe('Bearer saved');
    expect(store.writeCustomEndpoint).not.toHaveBeenCalled();
    await runtime.setCustomEndpoint({ url: 'https://new.example/v1/decision', model: 'jev-x' });
    expect(store.writeCustomEndpoint).toHaveBeenCalledWith({ url: 'https://new.example/v1/decision', model: 'jev-x' });
  });

  it('refuses typed endpoints in enterprise mode', async () => {
    const { runtime } = makeRuntime({ enterprise: true });
    await expect(runtime.testClassifier({ url: 'https://x.example', model: 'm' })).rejects.toMatchObject({ status: 403 });
  });
});
