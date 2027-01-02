import type { Json } from '../model.ts';

type Doc = Record<string, Json | undefined>;
type Fields = Record<string, Json>;
type Message = Fields & { id: string; type: string };
export type Chat = Doc & { id: string; title: string; location: { directory: string }; time: Record<string, number> };
type StoredChat = Fields & { id: string; title: string; location: { directory: string }; time: Record<string, number>; projectID: string };
type Reply = Json | Doc | Doc[] | Reply[] | { [key: string]: Reply | undefined };
export type Sent = { method: string; path: string; body: Json };
export type Control =
  | { do: 'chat'; chat: { id: string; [key: string]: Json }; messages?: Json[] }
  | { do: 'end'; id: string; text?: string; outcome?: 'succeeded' | 'failed' | 'interrupted'; reason?: string; input?: number }
  | { do: 'start'; id: string }
  | { do: 'compact'; id: string; outcome?: 'succeeded' | 'failed' }
  | { do: 'emit'; type: string; data: Json; directory?: string; created?: number }
  | { do: 'answer'; match: string; status?: number; body?: Json; times?: number; hang?: boolean; delay?: number }
  | { do: 'set'; path: string; body: Json }
  | { do: 'automation'; id: string; change: Json }
  | { do: 'entry'; id: string; key: string; value: string }
  | { do: 'jobs'; jobs: { id: string; kind: string; sessionID: string; status?: string; command?: string; title?: string; childSessionID?: string }[] }
  | { do: 'stream'; open: boolean };

const isFields = (value: Json | undefined): value is Fields =>
  value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
const fieldsOf = (value: Json | undefined): Fields | undefined => (isFields(value) ? value : undefined);
const stringOf = (value: Json | undefined): string | undefined => (typeof value === 'string' ? value : undefined);
const numberOf = (value: Json | undefined): number | undefined => (typeof value === 'number' ? value : undefined);
const numbersOf = (value: Json | undefined) => {
  const entries: [string, number][] = [];
  const fields = fieldsOf(value);
  if (!fields) return Object.fromEntries(entries);
  for (const [key, item] of Object.entries(fields)) {
    if (typeof item === 'number') entries.push([key, item]);
  }
  return Object.fromEntries(entries);
};
const messageOf = (value: Json): value is Message => {
  if (!isFields(value)) return false;
  return typeof value.id === 'string' && typeof value.type === 'string';
};
const messagesOf = (items: Json[]): Message[] => {
  if (!items.every(messageOf)) throw new Error('A message of a scene needs an id and a type');
  return items;
};
const readBody = (raw: string): Json => {
  if (!raw) return null;
  try {
    const parsed: Json = JSON.parse(raw);
    return parsed;
  } catch {
    return raw;
  }
};

const model = (id: string, name: string, more: Doc = {}) => ({ id, modelID: id, providerID: 'stub', name, enabled: true, status: 'active', package: '@ai-sdk/openai-compatible',
  cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }], limit: { context: 100000, output: 1000 }, capabilities: { tools: true, input: ['text', 'image'], output: ['text'] },
  variants: [{ id: 'high' }, { id: 'low' }], time: { released: 0 }, ...more });
const agents = [{ id: 'build', name: 'build', mode: 'primary', hidden: false, permissions: [{ action: '*', resource: '*', effect: 'allow' }] },
  { id: 'plan', name: 'plan', mode: 'primary', hidden: false, permissions: [] }, { id: 'explore', name: 'explore', mode: 'subagent', hidden: false, permissions: [] },
  { id: 'bare', name: 'bare', mode: 'primary', hidden: false, permissions: [{ action: 'openchamber*', resource: '*', effect: 'deny' }] }];
const answer = (status: number, body?: Reply) => (body === undefined ? new Response(null, { status }) : Response.json(body, { status }));

export function startOpenCode(known: string[] = ['/p/project'], now: () => number = Date.now, order: string[] = []) {
  let ahead = 0;
  const clock = () => now() + ahead;
  let jobs: Doc[] = [];
  const log: Sent[] = [];
  const chats = new Map<string, StoredChat>();
  const messages = new Map<string, Message[]>();
  const inbox = new Map<string, Message[]>();
  const active = new Map<string, number>();
  const rules: (Extract<Control, { do: 'answer' }> & { left: number })[] = [];
  const fixed = new Map<string, Json>();
  const entries = new Map<string, Map<string, Json>>();
  const automations = new Map<string, Doc & { id: string }>();
  const readers = new Set<ReadableStreamDefaultController<Uint8Array>>();
  const text = new TextEncoder();
  let streaming = true;
  const given = new Map<string, string>();
  const naming = (id: Json | undefined) => {
    const value = stringOf(id);
    if (value === undefined || value.includes('scene')) return value ?? next('msg');
    if (!given.has(value)) given.set(value, next('msg'));
    return value;
  };
  const counts = new Map<string, number>();
  const next = (prefix: string) => { const count = (counts.get(prefix) ?? 0) + 1; counts.set(prefix, count); return `${prefix}_stub${String(count).padStart(8, '0')}`; };
  const named = new Map<string, string>();
  const known_as = (id: string) => [...named].find(([, called]) => called === id)?.[0] ?? id;
  const where = (directory: string) => ({ directory, project: { id: `project-${directory.split('/').at(-1)}`, directory } });
  const emit = (type: string, data: Json, directory?: string, created = clock()) => {
    const event = directory ? { id: next('evt'), created, type, location: { directory }, data } : { id: next('evt'), created, type, data };
    for (const reader of readers) try { reader.enqueue(text.encode(`data: ${JSON.stringify(event)}\n\n`)); } catch { readers.delete(reader); }
  };
  const directoryOf = (id: string) => chats.get(id)?.location.directory;
  const listOf = (id: string) => { const list = messages.get(id) ?? []; messages.set(id, list); return list; };
  const begin = (id: string) => {
    if (active.has(id)) return;
    const at = clock();
    active.set(id, at);
    const chat = chats.get(id);
    if (chat) chat.time.busy = at;
    emit('session.execution.started', { sessionID: id }, directoryOf(id), at);
  };
  const reply = (id: string, words: string, input = 10) => {
    const chat = chats.get(id);
    const messageID = next('msg');
    const tokens = { input, output: 5, reasoning: 0, cache: { read: 0, write: 0 } };
    const used = chat?.model ?? { providerID: 'stub', id: 'alpha' };
    emit('session.step.started', { sessionID: id, assistantMessageID: messageID, agent: chat?.agent ?? 'build', model: used }, directoryOf(id));
    const at = clock();
    listOf(id).push({ id: messageID, type: 'assistant', agent: chat?.agent ?? 'build', model: used, content: [{ type: 'text', id: next('txt'), text: words }], finish: 'stop', cost: 0.5, tokens, time: { created: at, completed: at } });
    emit('session.text.ended', { sessionID: id, assistantMessageID: messageID, ordinal: 0, text: words }, directoryOf(id));
    emit('session.step.ended', { sessionID: id, assistantMessageID: messageID, finish: 'stop', cost: 0.5, tokens }, directoryOf(id));
  };
  const end = (id: string, outcome: string, reason = 'user') => {
    if (!active.delete(id)) return;
    const at = clock();
    const chat = chats.get(id);
    if (chat) { chat.time.idle = at; chat.time.updated = at; chat.outcome = outcome; }
    listOf(id).push({ id: next('idl'), type: 'idle', outcome, time: { created: at } });
    const data = { sessionID: id };
    if (outcome === 'interrupted') Object.assign(data, { reason });
    else if (outcome === 'failed') Object.assign(data, { error: { type: 'provider', message: 'The model is unavailable' } });
    emit(`session.execution.${outcome}`, data, directoryOf(id), at);
    const waiting = inbox.get(id)?.splice(0) ?? [];
    for (const item of waiting) deliver(id, item);
  };
  const deliver = (id: string, item: Message) => {
    emit('session.inbox.delivered', { sessionID: id, inboxID: item.id }, directoryOf(id));
    if (item.type === 'synthetic') { listOf(id).push(item); if (item.resume !== false) begin(id); return; }
    begin(id);
    if (item.type !== 'compaction') listOf(id).push(item);
  };
  const admit = (id: string, item: Message, payload: Fields) => {
    emit('session.inbox.enqueued', { sessionID: id, inboxID: item.id, item: { type: item.type, payload } }, directoryOf(id));
    if (active.has(id)) { inbox.set(id, [...inbox.get(id) ?? [], item]); return; }
    deliver(id, item);
  };
  const placeOf = (input: Doc): string => {
    const location = fieldsOf(input.location);
    const chosen = location?.directory ?? stringOf(input.directory) ?? known[0] ?? '/p/project';
    if (typeof chosen !== 'string') throw new TypeError('The folder of a chat is not a text');
    return chosen;
  };
  const make = (input: Doc): StoredChat => {
    const at = clock();
    const place1 = order.indexOf(String(input.title));
    const givenId = stringOf(input.id);
    const id = givenId ?? (place1 < 0 ? next('ses') : `ses_stub${String(place1 + 1).padStart(8, '0')}`);
    if (givenId !== undefined && !givenId.startsWith('ses_scene') && !named.has(id)) named.set(id, next('ses'));
    const place = placeOf(input);
    const { directory: _d, time, ...rest } = input;
    const chat: StoredChat = { cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, title: '', ...rest, id, projectID: where(place).project.id,
      location: { directory: place }, time: { created: at, updated: at, ...numbersOf(time) } };
    chats.set(id, chat);
    return chat;
  };
  const created = (chat: StoredChat) => {
    const data = { sessionID: chat.id, projectID: chat.projectID, location: chat.location, title: chat.title, slug: chat.id, version: '2.7.0' };
    const parentID = chat.parentID;
    if (parentID) Object.assign(data, { parentID });
    const agent = chat.agent;
    if (agent) Object.assign(data, { agent });
    const chatModel = chat.model;
    if (chatModel) Object.assign(data, { model: chatModel });
    const metadata = chat.metadata;
    if (metadata) Object.assign(data, { metadata });
    const permissions = chat.permissions;
    if (permissions) Object.assign(data, { permissions });
    emit('session.created', data, chat.location.directory);
  };
  const gone = (id: string) => answer(404, { _tag: 'SessionNotFoundError', sessionID: id, message: `Session not found: ${id}` });
  const page = (list: Fields[], url: URL) => {
    const from = Number(url.searchParams.get('cursor')?.replace(/\D/g, '') || 0);
    const size = Number(url.searchParams.get('limit') ?? 50);
    const data = list.slice(from, from + size);
    return { data, cursor: { previous: from > 0 ? `c${Math.max(0, from - size)}` : null, next: from + size < list.length ? `c${from + size}` : null } };
  };

  const session = (method: string, url: URL, parts: string[], body: Fields): Response => {
    const [id = '', what, item] = parts;
    const chat = chats.get(id);
    if (!chat) return gone(id);
    const directory = chat.location.directory;
    if (!what) {
      if (method === 'GET') return answer(200, { data: chat });
      if (method === 'DELETE') { chats.delete(id); active.delete(id); emit('session.deleted', { sessionID: id }, directory); return answer(204); }
      if (method === 'PATCH') {
        if (typeof body.title === 'string') { chat.title = body.title; emit('session.renamed', { sessionID: id, title: body.title }, directory); }
        if (body.metadata !== undefined) { chat.metadata = body.metadata; emit('session.metadata.updated', { sessionID: id, metadata: body.metadata }, directory); }
        if (body.permissions !== undefined) chat.permissions = body.permissions;
        if (typeof body.archived === 'boolean') {
          if (body.archived) chat.time.archived = clock(); else delete chat.time.archived;
          emit(body.archived ? 'session.archived' : 'session.unarchived', { sessionID: id }, directory);
        }
        return answer(204);
      }
    }
    if (method === 'GET') {
      if (what === 'message' && item) { const found = listOf(id).find((entry) => entry.id === item); return found ? answer(200, { data: found }) : answer(404, { _tag: 'MessageNotFoundError', sessionID: id, messageID: item, message: `Message not found: ${item}` }); }
      if (what === 'message') {
        const type = url.searchParams.get('type');
        const list = listOf(id).filter((entry) => !type || entry.type === type);
        return answer(200, page(url.searchParams.get('order') === 'asc' ? list : list.toReversed(), url));
      }
      if (what === 'inbox') return answer(200, { data: inbox.get(id) ?? [] });
      if (what === 'context') return answer(200, { data: listOf(id) });
      return answer(200, { data: [] });
    }
    switch (what) {
      case 'prompt': case 'command': case 'skill': {
        const messageID = naming(body.id);
        const told = stringOf(body.id) ?? messageID;
        const { id: _id, delivery: _way, resume: _resume, ...payload } = body;
        const message: Message = { id: messageID, type: 'user', text: '', ...payload, time: { created: clock() } };
        if ([...listOf(id), ...inbox.get(id) ?? []].some((entry) => entry.id === messageID)) return what !== 'prompt' ? answer(204) : answer(200, { data: { id: told, sessionID: id } });
        admit(id, message, payload);
        if (what !== 'prompt') return answer(204);
        return answer(200, { data: { id: told, sessionID: id, type: 'user', data: payload, delivery: body.delivery ?? 'steer', timeCreated: clock() } });
      }
      case 'synthetic': {
        const messageID = naming(body.id);
        const message: Message = { ...body, id: messageID, type: 'synthetic', time: { created: clock() } };
        if (body.resume === false && !active.has(id)) listOf(id).push(message); else admit(id, message, body);
        return answer(200, { data: { id: messageID } });
      }
      case 'compact': {
        const messageID = stringOf(body.id) ?? next('msg');
        admit(id, { id: messageID, type: 'compaction', time: { created: clock() } }, {});
        return answer(200, { data: { id: messageID, sessionID: id, type: 'compaction' } });
      }
      case 'interrupt': { const runs = active.has(id); if (runs) end(id, 'interrupted'); return answer(200, { interrupted: runs }); }
      case 'model': chat.model = body.model; emit('session.model.switched', { sessionID: id, model: body.model }, directory); return answer(204);
      case 'agent': chat.agent = body.agent; emit('session.agent.switched', { sessionID: id, agent: body.agent }, directory); return answer(204);
      case 'view': chat.time.viewed = numberOf(body.idle) ?? clock(); emit('session.viewed', { sessionID: id, idle: chat.time.viewed }, directory); return answer(204);
      case 'move': chat.location = { directory: String(fieldsOf(body.location)?.directory ?? body.directory ?? directory) }; emit('session.moved', { sessionID: id, location: chat.location, projectID: chat.projectID }, directory); return answer(204);
      case 'fork': {
        const copy = make({ title: chat.title, location: chat.location, agent: chat.agent, model: chat.model, metadata: chat.metadata, permissions: chat.permissions, fork: { sessionID: id, boundary: body.boundary ?? { type: 'end' } } });
        messages.set(copy.id, [...listOf(id)]);
        emit('session.forked', { sessionID: copy.id, parentID: id }, directory);
        return answer(200, { data: copy });
      }
      default: return answer(204);
    }
  };

  const handle = (method: string, url: URL, body: Fields, request: Request): Response => {
    const path = url.pathname;
    if (path === '/api/event') {
      if (!streaming) return answer(503, { error: 'not now' });
      let mine: ReadableStreamDefaultController<Uint8Array>;
      return new Response(new ReadableStream<Uint8Array>({
        start: (reader) => { mine = reader; readers.add(reader); reader.enqueue(text.encode('data: {"id":"evt_connected","type":"server.connected","data":{}}\n\n')); },
        cancel: () => { readers.delete(mine); },
        pull: async (reader) => { await Bun.sleep(10_000); if (readers.has(reader)) reader.enqueue(text.encode(': still here\n\n')); },
      }), { headers: { 'content-type': 'text/event-stream' } });
    }
    if (fixed.has(path) && method === 'GET') return answer(200, fixed.get(path));
    const directory = url.searchParams.get('directory') ?? url.searchParams.get('location[directory]') ?? (decodeURIComponent(request.headers.get('x-opencode-directory') ?? '') || (known[0] ?? '/p/project'));
    const location = where(directory);
    const wrapped = (data: Reply) => answer(200, { location, data });
    if (path === '/api/info' || path === '/api/health') return answer(200, { healthy: true, version: '2.7.0', pid: 1 });
    if (path === '/api/location') return answer(200, location);
    if (path === '/api/experimental/job') {
      const of = url.searchParams.get('sessionID');
      const state = url.searchParams.get('status');
      const under = (id: string): boolean => {
        if (id === of) return true;
        const parent = chats.get(id)?.parentID;
        if (!parent) return false;
        return typeof parent === 'string' && under(parent);
      };
      return wrapped(jobs.filter((job) => (!of || (typeof job.sessionID === 'string' && under(job.sessionID))) && (!state || job.status === state)));
    }
    if (method === 'GET' && path.startsWith('/api/shell/')) {
      const job = jobs.find((item) => item.kind === 'shell' && item.id === decodeURIComponent(path.slice(11)));
      return job ? wrapped({ id: job.id, status: job.status, file: `/p/tmp/${job.id}.out`, command: job.command }) : answer(404, { _tag: 'ShellNotFoundError', message: 'Shell not found' });
    }
    if (path === '/api/session/active') return answer(200, { data: Object.fromEntries([...active.keys()].map((id) => [id, { type: 'running' }])) });
    if (path === '/api/session') {
      if (method === 'POST') { const chat = make(body); created(chat); return answer(200, { data: chat }); }
      const parent = url.searchParams.get('parentID');
      const only = url.searchParams.get('directory');
      const search = url.searchParams.get('search')?.toLowerCase();
      const list = [...chats.values()].filter((chat) => (!parent || (parent === 'null' ? !chat.parentID : chat.parentID === parent)) && (!only || chat.location.directory === only) && (!search || chat.title.toLowerCase().includes(search)))
        .sort((x, y) => (y.time.updated ?? 0) - (x.time.updated ?? 0) || (x.id < y.id ? 1 : -1));
      return answer(200, page(url.searchParams.get('order') === 'asc' ? list.toReversed() : list, url));
    }
    if (path.startsWith('/api/session/')) return session(method, url, path.slice('/api/session/'.length).split('/').map(decodeURIComponent), body);
    const entry = /^\/api\/experimental\/session\/([^/]+)\/instructions\/entries(?:\/(.+))?$/.exec(path);
    if (entry) {
      const heldID = entry[1] ?? '';
      const held = entries.get(heldID) ?? new Map<string, Json>();
      entries.set(heldID, held);
      if (method === 'GET') return answer(200, { data: [...held].map(([key, value]) => ({ key, value })) });
      const key = decodeURIComponent(entry[2] ?? '');
      if (method === 'PUT') held.set(key, body.value ?? null); else held.delete(key);
      return answer(204);
    }
    if (path.startsWith('/api/experimental/automation')) {
      const id = path.slice('/api/experimental/automation/'.length);
      if (!id) {
        if (method !== 'POST') return answer(200, { data: [...automations.values()] });
        const made: Doc & { id: string } = { ...body, id: next('aut'), status: 'active', state: null, time: { created: now() } };
        automations.set(made.id, made);
        return answer(200, { data: made });
      }
      if (!automations.has(id)) return answer(404, { _tag: 'AutomationNotFoundError', message: `Automation not found: ${id}` });
      if (method === 'DELETE') { automations.delete(id); return answer(204); }
      return answer(200, { data: automations.get(id) });
    }
    if (method !== 'GET') return answer(204);
    if (path === '/api/debug/location' && method === 'GET') return answer(200, []);
    if (path === '/api/debug/location' && method === 'DELETE') return answer(204);
    if (path.startsWith('/api/agent/')) { const agent = agents.find((item) => item.id === decodeURIComponent(path.slice(11))); return agent ? wrapped(agent) : answer(404, { _tag: 'AgentNotFoundError', message: 'Agent not found' }); }
    switch (path) {
      case '/api/config': return answer(200, [{ type: 'directory', path: '/p/project' }, { type: 'document', path: '/p/project/opencode.json', info: { model: 'stub/alpha', default_agent: 'build' } }]);
      case '/api/model': return wrapped([model('alpha', 'Alpha'), model('beta', 'Beta'), model('small', 'Small', { variants: [] })]);
      case '/api/model/default': return wrapped(model('alpha', 'Alpha'));
      case '/api/provider': return wrapped([{ id: 'stub', name: 'Stub', integrationID: 'stub', activation: 'manual', package: '@ai-sdk/openai-compatible', settings: {} }]);
      case '/api/agent': return wrapped(agents);
      case '/api/command': return wrapped([{ name: 'init', description: 'Write AGENTS.md', template: 'init' }, { name: 'Deploy', description: 'Deploy', template: 'deploy' }]);
      case '/api/skill': return wrapped([{ id: 'notes', name: 'notes', description: 'Notes', content: '# Notes', location: '/p/home/.agents/skills/notes/SKILL.md' }]);
      case '/api/plugin': return wrapped([{ id: 'openchamber' }]);
      case '/api/project': return answer(200, { data: known.map((place) => where(place).project) });
      default: return wrapped([]);
    }
  };
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0, idleTimeout: 0,
    error: () => answer(500, { _tag: 'UnknownError', message: 'The stand-in could not read the request' }),
    async fetch(request) {
      const url = new URL(request.url);
      const raw = request.method === 'GET' ? '' : await request.text();
      const body = readBody(raw);
      const shown = url.pathname + url.search;
      log.push({ method: request.method, path: shown, body });
      const rule = rules.find((item) => item.left > 0 && new RegExp(item.match).test(`${request.method} ${shown}`));
      if (rule) {
        rule.left -= 1;
        if (rule.hang) await Bun.sleep(600_000);
        if (rule.delay) await Bun.sleep(rule.delay);
        if (!rule.delay || rule.status) return answer(rule.status ?? 500, rule.body ?? { _tag: 'UnknownError', message: 'The stand-in was told to fail' });
      }
      const fields = fieldsOf(body) ?? {};
      return handle(request.method, url, fields, request);
    },
  });
  const control = (asked: Control) => {
    const act = 'id' in asked ? { ...asked, id: known_as(asked.id) } : asked;
    switch (act.do) {
      case 'chat': { const chat = make(act.chat); if (act.messages) messages.set(chat.id, messagesOf(act.messages)); return; }
      case 'start': begin(act.id); return;
      case 'end': if (act.text !== undefined) reply(act.id, act.text, act.input); end(act.id, act.outcome ?? 'succeeded', act.reason); return;
      case 'compact': {
        emit('session.compaction.started', { sessionID: act.id, reason: 'manual' }, directoryOf(act.id));
        const outcome = act.outcome ?? 'succeeded';
        if (outcome === 'succeeded') listOf(act.id).push({ id: next('msg'), type: 'compaction', status: 'completed', reason: 'manual', summary: 'Summary', time: { created: clock() } });
        emit(outcome === 'succeeded' ? 'session.compaction.ended' : 'session.compaction.failed', { sessionID: act.id, reason: 'manual', text: 'Summary' }, directoryOf(act.id));
        end(act.id, outcome);
        return;
      }
      case 'emit': emit(act.type, act.data, act.directory, act.created); return;
      case 'answer': rules.push({ ...act, left: act.times ?? 1 }); return;
      case 'automation': {
        if (act.change === null) automations.delete(act.id);
        else {
          const previous = automations.get(act.id);
          const changed = { ...fieldsOf(act.change), id: act.id };
          automations.set(act.id, { ...(previous ?? {}), ...changed });
        }
        return;
      }
      case 'set': fixed.set(act.path, act.body); return;
      case 'entry': entries.set(act.id, (entries.get(act.id) ?? new Map<string, Json>()).set(act.key, act.value)); return;
      case 'jobs': jobs = act.jobs.map((job) => ({ status: 'running', time: { started: clock() }, ...job })); emit('experimental.job.updated', {}); return;
      case 'stream': streaming = act.open; if (!act.open) for (const reader of readers) { readers.delete(reader); try { reader.close(); } catch { continue; } } return;
    }
  };
  return { port: server.port ?? 0, log, control, chats, given: named, posted: given, messages, connected: () => readers.size > 0, ahead: (ms: number) => { ahead = ms; }, stop: () => server.stop(true) };
}
