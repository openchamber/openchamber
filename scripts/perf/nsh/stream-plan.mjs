// external: https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/session/runner/publish-stream-event.ts
// The provider chunks and the live bus are gone. Keep stored boundaries, interpolate
// only inside a part and never turn streamed tool arguments into public deltas.
export const cutoff = 1797270600000;
export const until = 1797271500000;
const stepLimit = 300_000;
const emptyTokens = () => ({ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } });
const clamp = (value, from, to) => Math.max(from, Math.min(to, value));
const eventId = id => id.replace(/^msg_/, 'evt_');
const ephemeral = new Set(['session.text.delta', 'session.reasoning.delta', 'session.usage.updated']);

// Sequence numbers belong to this replay, never to an upstream journal.
export function wireEvent({ sessionID, type, at, fields, id }, seq, number) {
  const data = { sessionID, ...fields };
  let durable;
  if (!ephemeral.has(type)) {
    const version = type === 'session.tool.success' || type === 'session.tool.failed' || type === 'session.instructions.updated' ? 2 : 1;
    durable = { aggregateID: sessionID, seq: seq.get(sessionID) ?? 0, version };
    seq.set(sessionID, durable.seq + 1);
  }
  return { id: id ?? `evt_${String(number).padStart(26, '0')}`, type, created: at, data, durable };
}

function usage(session, message) {
  const { tokens, cost } = message;
  if (!tokens || cost === undefined) return;
  const total = session.tokens ?? emptyTokens();
  const next = emptyTokens();
  for (const field of ['input', 'output', 'reasoning']) next[field] = total[field] + tokens[field];
  for (const field of ['read', 'write']) next.cache[field] = total.cache[field] + tokens.cache[field];
  return { cost: (session.cost ?? 0) + cost, tokens: next };
}

function assistant(message, times, push, store, session, random, burst) {
  const { id, time, content, agent, model, snapshot } = message;
  const base = { assistantMessageID: id };
  const end = time.completed ?? times.reduce((last, part) => Math.max(last, part.updated), time.streamed ?? time.firstToken ?? time.created);
  const first = clamp(time.firstToken ?? times[0]?.created ?? time.streamed ?? end, time.created, end);
  const streamed = clamp(time.streamed ?? end, first, end);
  const current = { id, type: 'assistant', agent, model, time: { created: time.created }, content: [] };
  if (snapshot?.start) current.snapshot = { start: snapshot.start };
  push(first, 'step.started', { ...base, agent, model, started: time.created, snapshot: snapshot?.start }, () => {
    store.set(id, current);
    session.time.updated = first;
  });
  if (time.firstToken != null) push(first, 'step.first-token', base, () => { current.time.firstToken = first; });
  const ordinal = { text: 0, reasoning: 0 };
  let previous = first;
  for (const [index, part] of content.entries()) {
    const at = clamp(part.time?.created ?? times[index]?.created ?? previous, previous, streamed);
    const next = content[index + 1]?.time?.created ?? times[index + 1]?.created ?? streamed;
    previous = at;
    if (part.type === 'tool') {
      const tool = { ...base, id: part.id };
      const live = { type: 'tool', id: part.id, name: part.name, time: { created: at }, state: { status: 'streaming', input: '' } };
      push(at, 'tool.input.started', { ...tool, name: part.name }, () => { current.content[index] = live; });
      const { state, executed = false, native } = part;
      if (state.status === 'streaming') continue;
      const ran = clamp(part.time.ran ?? part.time.completed ?? streamed, at, end);
      const text = JSON.stringify(state.input);
      push(ran, 'tool.input.ended', { ...tool, text }, () => { live.state.input = text; });
      if (part.time.ran != null) push(ran, 'tool.called', { ...tool, input: state.input, executed }, () => {
        live.state = { status: 'running', input: state.input, metadata: {} };
        live.time.ran = ran;
        live.executed = executed;
      });
      if (part.time.completed != null) {
        const { content: output, metadata, error } = state;
        push(clamp(part.time.completed, ran, end), error ? 'tool.failed' : 'tool.success',
          { ...tool, content: output, metadata, error, executed, native }, () => { current.content[index] = part; });
      }
      continue;
    }
    const { type, text, native } = part;
    const key = { ...base, ordinal: ordinal[type]++ };
    const done = clamp(part.time?.completed ?? times[index]?.updated ?? next, at, streamed);
    previous = done;
    const live = { type, text: '' };
    if (type === 'reasoning') live.time = { created: at };
    push(at, `${type}.started`, key, () => { current.content[index] = live; });
    // Uneven provider throughput, a trailing flush, and no split UTF-16 pairs.
    let offset = 0;
    const stride = burst ? 500 : 100;
    for (let tick = at; offset < text.length; ) {
      tick = Math.min(done, tick + stride);
      const fraction = (tick - at + (random() - 0.5) * 60) / Math.max(1, done - at);
      let to = tick === done ? text.length : clamp(Math.floor(fraction * text.length), offset, text.length - 1);
      if (to && /[\uD800-\uDBFF]/.test(text[to - 1])) to--;
      if (to <= offset && tick < done) continue;
      if (tick === done) to = text.length;
      const delta = text.slice(offset, to);
      push(tick, `${type}.delta`, { ...key, delta }, () => { live.text += delta; });
      offset = to;
    }
    push(done, `${type}.ended`, { ...key, text, native }, () => {
      current.content[index] = part;
      return live.text === text;
    });
  }
  if (time.streamed != null) push(streamed, 'step.streamed', base, () => { current.time.streamed = streamed; });
  if (time.completed == null) return;
  const { finish, rawFinish, native, cost, tokens, error } = message;
  push(end, error ? 'step.failed' : 'step.ended', {
    ...base, finish: error && finish !== 'content-filter' ? undefined : finish,
    rawFinish, native, cost, tokens, error, snapshot: snapshot?.end, files: snapshot?.files,
  }, () => {
    store.set(id, message);
    session.time.updated = end;
    Object.assign(session, usage(session, message));
  });
  if (tokens && cost !== undefined) push(end, 'usage.updated', {
    get tokens() { return session.tokens; },
    get cost() { return session.cost; },
  });
}

function newSession({ id, parentID, projectID, agent, model, location, title, subpath, time, metadata }) {
  return { id, parentID, projectID, agent, model, location, subpath, title, metadata, cost: 0, tokens: emptyTokens(),
    time: { created: time.created, updated: time.created } };
}

function randomSource(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function historical(data, start, end, sessions, live, active, random, burst) {
  const events = [];
  const rows = data.timeline(start, end);
  const bySession = new Map();
  const stats = { sourceMessages: 0, firstFive: { messages: 0, assistants: 0, sessions: 0 }, peakSteps: 0, inferredStarts: 0, unsupported: 0 };
  const unique = new Set();
  const edges = [];
  for (const row of rows) {
    const { sessionID, time, type } = row;
    if (!bySession.has(sessionID)) bySession.set(sessionID, []);
    bySession.get(sessionID).push(row);
    if (time.created >= start && time.created < end) {
      stats.sourceMessages++;
      if (time.created < start + stepLimit) {
        stats.firstFive.messages++;
        if (type === 'assistant') stats.firstFive.assistants++;
        unique.add(sessionID);
      }
    }
    if (type === 'assistant') {
      const left = Math.max(start, time.created);
      const right = Math.min(end, time.completed ?? Infinity, time.created + stepLimit);
      if (left < right) edges.push([left, 1], [right, -1]);
    }
  }
  stats.firstFive.sessions = unique.size;
  let count = 0;
  for (const [, change] of edges.sort(([a, x], [b, y]) => a - b || x - y)) {
    count += change;
    stats.peakSteps = Math.max(stats.peakSteps, count);
  }
  for (const source of data.timelineSessions) {
    const { id: sessionID } = source;
    if (source.time.created >= end) continue;
    const session = sessions.get(sessionID) ?? newSession(source);
    const store = new Map();
    live.set(sessionID, store);
    const push = (at, type, fields, apply, id) => {
      if (at < end) events.push({ at, sessionID, type: `session.${type}`, fields, apply, id });
    };
    if (!sessions.has(sessionID)) {
      const { projectID, location, title, parentID, model, agent, subpath } = session;
      push(session.time.created, 'created', { projectID, location, title, parentID, model, agent, subpath, metadata: session.metadata,
        slug: sessionID.slice(4), version: '2.5.1' }, () => sessions.set(sessionID, session));
    }
    let running = (session.time.busy ?? -1) > (session.time.idle ?? -1);
    if (running) active.add(sessionID);
    const timeline = bySession.get(sessionID) ?? [];
    for (const row of timeline) {
      const { sessionID: _, partTimes = [], updatedMs, ...message } = row;
      const { id, type, time, ...payload } = message;
      const at = time.created;
      const save = () => { store.set(id, message); session.time.updated = at; };
      if (type === 'idle') {
        const outcome = message.outcome;
        if (!running) {
          // The DB can contain two consecutive terminal markers without an
          // intervening message. Preserve both outcomes and infer the short turn.
          stats.inferredStarts++;
          push(at, 'execution.started', {}, () => { active.add(sessionID); session.time.busy = at; });
        }
        push(at, `execution.${outcome}`, { error: message.error, reason: outcome === 'interrupted' ? 'user' : undefined }, () => {
          save();
          active.delete(sessionID);
          session.time.idle = at;
          session.outcome = outcome;
        }, eventId(id));
        running = false;
        continue;
      }
      if (type === 'user' || type === 'synthetic') {
        push(at, 'inbox.enqueued', { inboxID: id, item: { type, payload, delivery: 'steer' } });
      }
      // The five-minute comparison cap never shortens a known execution.
      const expired = type === 'assistant' && !time.completed && at + stepLimit <= start;
      if (!running && !expired && ['assistant', 'user', 'synthetic'].includes(type)) {
        stats.inferredStarts++;
        push(at, 'execution.started', {}, () => {
          active.add(sessionID);
          session.time.busy = at;
          session.time.updated = at;
        });
        running = true;
      }
      if (type === 'assistant') {
        assistant(message, partTimes, push, store, session, random, burst);
      } else if (type === 'compaction') {
        const { reason, status, summary, model, native, cost, tokens, error } = message;
        push(at, 'compaction.started', { reason, inputID: id }, () => {
          store.set(id, { id, type, time, status: 'running', reason, summary: '' });
        });
        if (status !== 'running' && updatedMs >= at) {
          push(updatedMs, error ? 'compaction.failed' : 'compaction.ended',
            { reason, model, native, cost, tokens, error, text: summary }, () => {
              store.set(id, message);
              session.time.updated = updatedMs;
            }, eventId(id));
        }
      } else if (type === 'user' || type === 'synthetic') {
        push(at, 'inbox.delivered', { inboxID: id }, save);
      } else if (type === 'system' && message.metadata?.instructionDelta) {
        push(at, 'instructions.updated', { delta: message.metadata.instructionDelta, text: message.text }, save, eventId(id));
      } else if (type === 'model-switched' || type === 'agent-switched') {
        const field = type.split('-')[0];
        push(at, `${field}.selected`, payload, () => { save(); session[field] = payload[field]; }, eventId(id));
      } else {
        // Unknown boundaries stay snapshot-only. Count them rather than inventing wire events.
        stats.unsupported++;
        push(time.completed ?? at, 'snapshot', {}, save);
      }
    }
  }
  events.sort((a, b) => a.at - b.at);
  let cursor = 0;
  while (events[cursor]?.at < start) events[cursor++].apply?.();
  return { stats, peek: () => events[cursor], next: () => events[cursor++] };
}

// An independent pressure control: exactly N simultaneous synthetic sessions.
// Generate one wave at a time instead of retaining 1.8 million frames at 200 lanes.
function synthetic(data, lanes, start, end, sessions, live, active, random, burst, backgroundOnly) {
  const excluded = new Set(Object.values(data.targets ?? {}).map(target => target.sessionId));
  const directory = data.targets?.nsh?.directory;
  const reserved = new Set(data.timelineSessions.map(row => row.id));
  const candidates = Array.from(reserved, id => sessions.get(id)).filter(row => row && !row.time.archived
    && (!backgroundOnly || (directory && row.location?.directory === directory && !excluded.has(row.id))));
  const source = candidates.find(row => row.model);
  if (!source) throw new Error('No NSH session with a model reference');
  // Future NSH rows are reserved too. Publish overflow only after the catalog audit.
  let serial = 0;
  function syntheticId() {
    let id;
    do {
      id = `ses_nsh${String(++serial).padStart(23, '0')}`;
    } while (sessions.has(id) || reserved.has(id) || excluded.has(id));
    return id;
  }
  const target = data.targets?.nsh?.sessionId;
  candidates.sort((a, b) => Number(b.id === target) - Number(a.id === target) || b.time.updated - a.time.updated);
  const streams = Array.from({ length: lanes }, (_, i) => {
    const id = candidates[i]?.id ?? syntheticId();
    const session = candidates[i] ?? newSession({ ...source, id, parentID: undefined, metadata: undefined,
      title: `Synthetic NSH load ${i + 1}`, time: { created: start } });
    const store = new Map();
    live.set(id, store);
    return { id, session, store, lane: i, phase: burst ? 0 : Math.floor(random() * 100) };
  });
  let wave = start;
  let events = [];
  let index = 0;
  function fill() {
    if (index < events.length || wave >= end) return;
    events = [];
    index = 0;
    const to = Math.min(end - 1, wave + 9999);
    for (const { id: sessionID, session, store, lane, phase } of streams) {
      const push = (at, type, fields, apply) => events.push({ at, sessionID, type: `session.${type}`, fields, apply });
      if (wave === start && !sessions.has(sessionID)) {
        const { projectID, location, title, subpath, model, agent } = session;
        push(start, 'created', { projectID, location, title, subpath, model, agent, slug: sessionID.slice(4),
          version: '2.5.1' }, () => sessions.set(sessionID, session));
      }
      if (wave === start) push(start, 'execution.started', {}, () => { active.add(sessionID); session.time.busy = start; });
      const firstToken = Math.min(to, wave + phase);
      const text = 'Measured output. '.repeat(80 + Math.floor(random() * 70));
      assistant({
        id: `msg_${wave}${String(lane).padStart(13, '0')}`, type: 'assistant', agent: session.agent ?? 'build', model: session.model ?? source.model,
        time: { created: wave, firstToken, streamed: to, completed: to },
        content: [{ type: 'text', text }], finish: 'stop', tokens: emptyTokens(), cost: 0,
      }, [], push, store, session, random, burst);
      if (to === end - 1) push(to, 'execution.succeeded', {}, () => {
        active.delete(sessionID);
        session.time.idle = to;
        session.outcome = 'succeeded';
      });
    }
    events.sort((a, b) => a.at - b.at);
    wave += 10_000;
  }
  const initialArchived = data.sessions.filter(row => row.time.archived).length;
  const stats = { lanes, backgroundOnly, initialActive: sessions.size - initialArchived, initialArchived,
    syntheticSessions: Math.max(0, lanes - candidates.length) };
  return { stats, peek() { fill(); return events[index]; }, next: () => events[index++] };
}

export function buildPlan({ data, start, end, lanes, seed, burst, backgroundOnly = false }) {
  const sessions = new Map(data.sessions.map(row => [row.id, { ...row, time: { ...row.time } }]));
  const live = new Map();
  const active = new Set();
  const args = [start, end, sessions, live, active, randomSource(seed), burst];
  const plan = lanes ? synthetic(data, lanes, ...args, backgroundOnly) : historical(data, ...args);
  return { sessions, live, active, ...plan };
}
