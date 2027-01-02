// Starts, breaks and restarts the OpenCode program under both servers and compares what each of them did.
//   bun opencode/life.ts <old checkout> <server binary> <out.json> [--only <regexp>] [--record <cases.json>] [--replay <cases.json>]
// `--record` keeps what the old server did, `--replay` plays only the new one against that.
import { clockEnv, clockMount } from '../clock.ts';
import { spawn } from 'bun';
import { Database } from 'bun:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { ordinaryFolders, PASSWORD, seedFiles } from '../fixtures.ts';
import { pluginKeyFile, seedFiles as extensionFiles, withFiles } from '../extensions/fixtures.ts';

const [checkout = '', binary = '', out = '', ...rest] = process.argv.slice(2);
if (!out) throw new Error('Usage: life.ts <old checkout> <server binary> <out.json> [--only <regexp>]');
process.umask(0o077);
// The two servers keep the same guides and plugins under different folders.
const placed = (text: string) => text.replaceAll(/\/p\/data\/[^"'\s]*?(openchamber-(extensions|themes))\//g, '<guides>/$1/');
// Blood gives an OpenCode of the user one plugin with the tools, the titles and the shell descriptions.
const NAMED: Record<string, string[]> = { 'openchamber-tools': ['openchamber-agent-tool', 'openchamber-permission-hook', 'openchamber-session-title', 'openchamber-shell-description'] };
const configOf = (dir: string, row: Row | undefined) => {
  const docs = [row?.env.OPENCODE_CONFIG ? readFileSync(path.join(dir, row.env.OPENCODE_CONFIG.slice(3)), 'utf8') : '{}', row?.content ?? '{}'].map((text) => Bun.JSONC.parse(text) as Record<string, unknown>);
  const all = (key: string) => docs.flatMap((doc) => (Array.isArray(doc[key]) ? doc[key] as unknown[] : []));
  const guides = all('skills').flatMap((folder) => readdirSync(path.join(dir, String(folder).slice(3)), { recursive: true }).map(String).filter((name) => name.endsWith('SKILL.md')).sort()
    .map((name) => [name, createHash('sha256').update(readFileSync(path.join(dir, String(folder).slice(3), name), 'utf8').replaceAll('/p/data/', '')).digest('hex').slice(0, 12)]));
  return { plugins: all('plugins').flatMap((entry) => { const name = typeof entry === 'string' ? path.basename(entry) : JSON.stringify(entry); return NAMED[name] ?? [name]; }).sort(), guides, commands: JSON.parse(placed(JSON.stringify(docs.map((doc) => doc.commands).find(Boolean) ?? null))) as unknown,
    agents: docs.map((doc) => doc.agents).find(Boolean) ?? null, permissions: all('permissions'), policies: all('policies').filter((rule) => !JSON.stringify(rule).includes('speech-models')) };
};
const option = (name: string) => { const at = rest.indexOf(name); return at < 0 ? undefined : rest[at + 1]; };
const only = new RegExp(option('--only') ?? '.');
const [record, replay] = [option('--record'), option('--replay')];
const saved = (replay ? JSON.parse(readFileSync(replay, 'utf8')) : {}) as Record<string, Record<string, unknown>>;
const old = realpathSync(checkout);
const root = mkdtempSync(path.join(existsSync('/dev/shm') ? '/dev/shm' : homedir(), 'parity-life-'));
// A stopped check leaves no server and no folder behind.
const running = new Set<{ kill(signal: 'SIGKILL'): void }>();
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) process.on(signal, () => {
  for (const child of running) child.kill('SIGKILL');
  try { rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); } finally { process.exit(code); }
});
const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v4/sysroot/usr/lib/x86_64-linux-gnu');
for (const [name, text] of Object.entries({ 'resolv.conf': '', 'nsswitch.conf': 'passwd: files\ngroup: files\nhosts: files\n' })) writeFileSync(path.join(root, name), text, { mode: 0o644 });
// A machine without network: its name server is known and does not answer. Nobody listens at this address,
// while the DNS trap of netns.sh at 127.53.0.1 does answer, that there is no such name.
for (const [name, text] of Object.entries({ 'lost-resolv.conf': 'nameserver 127.53.0.9\noptions timeout:1 attempts:1\n', 'lost-nsswitch.conf': 'passwd: files\ngroup: files\nhosts: files dns\n' })) writeFileSync(path.join(root, name), text, { mode: 0o644 });
const version = process.env.PARITY_VERSION ?? (JSON.parse(readFileSync(path.join(old, 'package.json'), 'utf8')) as { version: string }).version;
const freePort = () => new Promise<number>((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => { const at = probe.address(); probe.close(() => done(typeof at === 'object' && at ? at.port : 0)); });
});
type Plan = { version?: string; exit?: number; upgrade?: number; silent?: boolean; load?: boolean; synthetic?: number[]; chatty?: boolean; hush?: boolean; helper?: boolean; deaf?: boolean; sick?: boolean; mute?: boolean; stop?: string; ahead?: boolean; answers?: Record<string, unknown> };
type Life = { name: string; files?: Record<string, string | { text: string; mode?: number }>; plan?: Plan; chats?: string; settings?: Record<string, unknown>; env?: Record<string, string>; project?: Record<string, string>; shell?: string; variables?: Record<string, string>; keeper?: boolean; absent?: boolean; service?: string; fixed?: string; lost?: boolean; steps: (run: Run) => Promise<void> };
type Row = { secrets?: unknown; name: string; pid: number; args: string[]; env: Record<string, string | null>; secret: boolean; passwords?: (string | null)[]; path: string; content?: string; asked?: boolean; cwd?: string; all?: Record<string, string> };
type Run = {
  chats: () => unknown; leftovers: () => string[];  note: (label: string, value: unknown) => void; get: (at: string) => Promise<[number, unknown]>; post: (at: string, body?: unknown) => Promise<[number, unknown]>;
  put: (at: string, body: unknown) => Promise<[number, unknown]>; plan: (plan: Plan) => void; started: () => Row[]; until: (done: () => Promise<boolean> | boolean, seconds?: number) => Promise<boolean>;
  file: (name: string, text: string, mode?: number) => void; kill: () => void; listen: () => Promise<Record<string, unknown>[]>; health: () => Promise<unknown>; seen: (name: string) => string; managed: () => unknown; bridge: () => unknown; remove: (at: string) => Promise<[number, unknown]>; up: () => Promise<boolean>; alive: () => unknown; signal: (name: 'TERM' | 'KILL' | 'INT') => Promise<void>; again: () => Promise<void>;
};
const brief = (rows: Row[]) => rows.map(({ name, args, env, secret, path: search }) => ({ name, args, env, secret: secret && args[0] !== 'upgrade', tools: search.split(':').filter((at) => at.startsWith('/p/')) }));
const resolution = async (run: Run) => { const [status, body] = await run.get('/api/config/opencode-resolution'); return [status, body]; };
const first = async (run: Run) => {
  run.note('running', await run.until(run.up));
  run.note('health', await run.health());
  run.note('started', brief(run.started()));
  run.note('resolution', await resolution(run));
  run.note('version', await run.get('/api/opencode/version'));
};
// What an agent of this OpenCode gets: the tools with their words, the hooks, and the answer of each tool.
const CALLS: [string, unknown][] = [
  ['openchamber', { action: 'projects.list', parameters: {} }], ['openchamber', { action: 'no.such' }], ['openchamber', { action: 'projects.list', parameters: { nope: 1 } }], ['openchamber', { action: 'projects.list', parameters: 'text' }],
  ['openchamber', { action: 'models.list', parameters: {} }], ['openchamber', { action: 'machines.list' }], ['openchamber', { action: 'session.list', parameters: {} }], ['openchamber', { action: 'session.status', parameters: { sessionId: 'ses_one' } }], ['openchamber', { action: 'folder.list' }],
  ['openchamber', { action: 'watch.list' }], ['openchamber', { action: 'squad.list' }], ['openchamber_report', { state: 'done', summary: 'Text' }], ['openchamber_secret', { action: 'secret.list' }], ['openchamber_workflow', { action: 'workflow.list' }], ['openchamber_render', { action: 'render.page', parameters: {} }], ['openchamber_render', { html: '<p>Lab</p>', title: 'Lab' }], ['openchamber_render', { ui: 'root = Stack([a])\na = Text("Lab")' }], ['openchamber_render', { html: '<p>Both</p>', answerLater: true, awaitAnswer: true }], ['openchamber_render', { html: '<p>Later</p>', answerLater: true }], ['openchamber_secret', { action: 'secret.request', parameters: {} }],
  ['openchamber_web', { action: 'web.list', parameters: {} }], ['openchamber_web', { action: 'web.snapshot', parameters: {} }],
  ['openchamber_memory', { action: 'memory.list', parameters: {} }], ['openchamber_memory', { action: 'memory.save', parameters: { text: 'Lab fact', scope: 'global' } }], ['openchamber_memory', { action: 'memory.list' }],
  ['openchamber_knowledge', { action: 'knowledge.list', parameters: {} }], ['openchamber_knowledge', { action: 'knowledge.save', parameters: { kind: 'note', title: 'Lab', content: 'Text' } }], ['openchamber_knowledge', { action: 'todo.list' }],
  ['openchamber_notify', { action: 'notify.send', parameters: { title: 'Lab', message: 'Text' } }], ['openchamber_notify', { title: 'Lab' }],
  ['openchamber_image', { action: 'image.generate', parameters: {} }], ['openchamber_image', { action: 'image.models' }],
  ['openchamber_actions', { action: 'actions.list', parameters: {} }], ['openchamber_actions', { action: 'actions.status', parameters: { actionId: 'none' } }],
  ['openchamber_schedule', { action: 'schedule.list', parameters: {} }], ['openchamber_usage', { action: 'usage.read', parameters: {} }], ['openchamber_terminal', { action: 'terminal.list', parameters: {} }],
];
// Calls that wait for the user, with what the chat or the user sends meanwhile.
const page = (body: Record<string, unknown>) => ['/api/openchamber/render/answer', body] as const;
const card = (body: Record<string, unknown>) => ['/api/openchamber/secret/answer', body] as const;
const ASKED: [string, unknown, (readonly [string, Record<string, unknown>])[]][] = [
  ['openchamber_render', { ui: 'root = Stack([a])\na = Text("Lab")' }, [page({ drawn: true }), page({ drawn: true })]],
  ['openchamber_render', { ui: 'root = Oops' }, [page({ answered: false, reason: 'ui-not-drawn', errors: ['Oops is unknown'] })]],
  ['openchamber_render', { html: '<p>Lab</p>', title: 'Ask', awaitAnswer: true }, [page({ summary: '' }), page({ summary: 'Blue', data: { color: 'blue' } }), page({ summary: 'Blue' })]],
  ['openchamber_render', { html: '<p>Lab</p>', title: 'Ask', awaitAnswer: true }, [page({ declined: true })]],
  ['openchamber_secret', { action: 'secret.request', parameters: { label: 'Key', reason: 'To test' } }, [card({ declined: true })]],
  ['openchamber_secret', { action: 'secret.request', parameters: { label: 'Key', reason: 'To test' } }, [card({ value: '' }), card({ value: 'lab-value' }), card({ value: 'lab-value' })]],
  ['openchamber_secret', { action: 'secret.run', parameters: { program: 'sh', args: ['-c', 'echo "got $LAB_KEY"; exit 3'], reason: 'To test', inputs: [{ env: 'LAB_KEY', label: 'Key' }] } }, [card({ values: { LAB_KEY: 'lab-value' }, remember: ['LAB_KEY'] })]],
  ['openchamber_secret', { action: 'secret.run', parameters: { program: 'sh', args: ['-c', 'echo "again $LAB_KEY" >&2'], reason: 'To test', inputs: [{ env: 'LAB_KEY', label: 'Key' }] } }, []],
  ['openchamber_secret', { action: 'secret.forget', parameters: {} }, []],
];
// An approved extension with a plugin and skills. Only the program we ship may read secrets of the plugin.
const giving = { env: { OPENCHAMBER_PLUGIN_KEY_FILE: '/p/home/plugin-key' }, files: withFiles(pluginKeyFile(),
  extensionFiles('giver', { name: 'Giver', opencodePlugin: true, skills: 'skills' }, { 'ext/giver/skills/draw/SKILL.md': '---\nname: draw\ndescription: Draws\n---\nDraw it.\n' }, { grants: ['opencodePlugin', 'skills'], storageId: '44444444-4444-4444-8444-444444444444' })) };
const given = async (run: Run) => {
  const look = (label: string) => {
    const told = run.managed() as { plugins: string[]; guides: [string, string][] };
    // The plugins of OpenChamber itself have scenes of their own.
    run.note(`${label} given`, { plugins: told.plugins.filter((name) => !/^-?(openchamber|opencode)[-.]/.test(name)), guides: told.guides.filter(([name]) => !name.startsWith('openchamber-')) });
    run.note(`${label} bindings`, run.seen('data/guest-plugin-secret-bindings.json').replaceAll(/_[\da-f]{8}-[\da-f-]{27}/g, '_<id>'));
    run.note(`${label} secrets`, run.started().at(-1)?.secrets);
  };
  run.note('running', await run.until(run.up));
  look('first');
  const at = '/api/guests/giver/opencode-plugin/options';
  run.note('installed', await run.get('/api/guests'));
  run.note('options', await run.get(at));
  run.note('save', await run.put(at, { options: { apiKey: 'sk-secret', maxRetries: 4 } }));
  run.note('kept', (/sk-secret/.test(run.seen('data/guest-plugin-options.json'))));
  await Bun.sleep(1000);
  look('saved');
  run.note('pause', (await run.put('/api/guests/giver/enabled', { enabled: false }))[0]);
  await Bun.sleep(1500);
  look('paused');
  run.note('resume', (await run.put('/api/guests/giver/enabled', { enabled: true }))[0]);
  await Bun.sleep(1500);
  look('resumed');
  run.note('remove', await run.remove('/api/guests/giver'));
  await Bun.sleep(1500);
  look('removed');
};
// A plugin of the person beside ours. It loads code of its own and a package, and takes no tool away from agents.
const mine = { env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ plugins: ['/p/home/mine'] }) }, files: {
  'home/mine/index.js': "import { word } from './word.js'\nimport pack from 'pack'\nexport default { id: word + pack, async setup() {} }\n", 'home/mine/word.js': "export const word = 'mine'\n", 'home/mine/package.json': '{"type":"module"}',
  'home/mine/node_modules/pack/package.json': '{"name":"pack","type":"module","main":"main.js"}', 'home/mine/node_modules/pack/main.js': "export default '-packed'\n" } };
const loaded = async (run: Run) => {
  await run.until(run.up);
  await run.until(() => run.seen('loaded.json') !== '');
  const tools = async (label: string) => { await Bun.sleep(1500); const { tools: list, ...others } = JSON.parse(run.seen('loaded.json')) as { tools: Record<string, unknown> }; const { hooks, broken } = others as { hooks: string[]; broken: string[] };
    // Blood keeps one plugin, whose lists of guides stay empty here, and registers the limit hook before it is asked for.
    run.note(`${label} others`, { broken, hooks: hooks.filter((hook) => !['command.transform', 'skill.transform', 'session.retry'].includes(hook)) }); run.note(`${label} tools`, list); };
  await tools('first');
  const flags = ['Control', 'Schedule', 'Web', 'Memory', 'Knowledge', 'Notify', 'Render', 'Image', 'Secret', 'Usage', 'Terminal', 'Actions', 'Workflow'];
  run.note('all on', (await run.put('/api/config/settings', Object.fromEntries(flags.map((flag) => [`agent${flag}ToolEnabled`, true]))))[0]);
  const begun = run.started().length;
  run.note('reload', await run.post('/api/config/reload'));
  await run.until(() => run.started().length > begun);
  await run.until(run.up);
  await tools('all on');
  for (const [at, [tool, input, sent = []]] of [...CALLS, ...ASKED].entries()) {
    run.file('call.json', JSON.stringify({ id: at, tool, input }));
    for (const [address, body] of sent) { await Bun.sleep(1500); run.note(`${at} ${address} ${JSON.stringify(body)}`, await run.post(address, { sessionId: 'ses_one', callId: `call_${at}`, ...body })); }
    await run.until(() => run.seen('answer.json').startsWith(`{"id":${at},`), 20);
    const { answer } = JSON.parse(run.seen('answer.json') || '{}') as { answer?: { content?: string } };
    // The order of the fields in the text is the one thing not compared.
    const told = JSON.stringify({ ...answer, ...(typeof answer?.content === 'string' ? { content: JSON.parse(answer.content) as unknown } : {}) }).replace(/secrets\/[0-9a-f]{32}/g, 'secrets/one');
    run.note(`${at} ${tool} ${JSON.stringify(input)}`, JSON.parse(told));
  }
};
const WORK = "export const meta = { name: 'lab', description: 'One sentence', phases: ['Work'] }\nreturn step('add', () => 1 + 1)";
// What an agent starts through the tools, and what the person sees of it then. The ids in the answers are new each time.
const STARTS: [string, Record<string, unknown>][] = [
  ['openchamber_workflow', { action: 'workflow.check', parameters: { script: 'broken' } }], ['openchamber_workflow', { action: 'workflow.run', parameters: { script: WORK } }],
  ['openchamber_workflow', { action: 'workflow.status', parameters: { runId: '<run>' } }], ['openchamber_workflow', { action: 'workflow.result', parameters: { runId: '<run>' } }], ['openchamber_workflow', { action: 'workflow.list' }],
  ['openchamber_workflow', { action: 'workflow.save', parameters: { script: WORK } }], ['openchamber_workflow', { action: 'workflow.advance', parameters: { runId: '<run>', args: {} } }], ['openchamber_workflow', { action: 'workflow.stop', parameters: { runId: '<run>' } }],
  ['openchamber_workflow', { action: 'workflow.resume', parameters: { runId: '<run>' } }],
  ['openchamber_schedule', { action: 'create', parameters: { name: 'Lab task', prompt: 'Look', daily: '18:00', timezone: 'UTC', model: 'stub/alpha' } }], ['openchamber_schedule', { action: 'schedule.list' }],
  ['openchamber', { action: 'squad.create', parameters: { squad: { goal: 'x' } } }], ['openchamber', { action: 'squad.list' }],
  ['openchamber_render', { html: '<p>Later</p>', title: 'Later', answerLater: true }],
];
const starting = async (run: Run) => {
  await run.until(run.up);
  await run.until(() => run.seen('loaded.json') !== '');
  let id = '';
  const same = (value: unknown) => JSON.parse(JSON.stringify(value ?? null).replaceAll(/wf_[\w-]{16}/g, '<run>').replaceAll(/[\da-f]{8}-[\da-f-]{27}/g, '<id>').replaceAll(/"(\w*At|at|now)":\d{13}/g, '"$1":"<when>"')) as unknown;
  for (const [at, [tool, input]] of STARTS.entries()) {
    run.file('call.json', JSON.stringify({ id: at, tool, input }).replaceAll('<run>', id));
    await run.until(() => run.seen('answer.json').startsWith(`{"id":${at},`), 20);
    const { answer } = JSON.parse(run.seen('answer.json') || '{}') as { answer?: { content?: string } };
    id ||= /wf_[\w-]{16}/.exec(answer?.content ?? '')?.[0] ?? '';
    run.note(`${at} ${tool} ${JSON.stringify(input)}`, same({ ...answer, ...(typeof answer?.content === 'string' ? { content: JSON.parse(answer.content) as unknown } : {}) }));
    if (input.action === 'workflow.run') for (const from of ['?sessionId=ses_one', '?directory=/p/project', `/${id}`]) run.note(`${at} the person asks ${from.replace(id, '<run>')}`, same(await run.get(`/api/openchamber/workflows${from}`)));
  }
};
// Calls that last for minutes, with the client the plugin uses: it gives up after five minutes without an answer.
const patient = async (run: Run) => {
  await run.until(run.up);
  await run.until(() => run.seen('loaded.json') !== '');
  run.note('settings', (await run.put('/api/config/settings', { agentRenderToolEnabled: true, agentSecretToolEnabled: true, agentImageToolEnabled: true, agentImageModel: 'stub/picture' }))[0]);
  const begun = run.started().length;
  run.note('reload', (await run.post('/api/config/reload'))[0]);
  await run.until(() => run.started().length > begun);
  await run.until(run.up);
  await Bun.sleep(2000);
  const calls: [string, unknown][] = [
    ['openchamber_render', { html: '<p>Lab</p>', title: 'Ask', awaitAnswer: true }],
    ['openchamber_secret', { action: 'secret.request', parameters: { label: 'Key', reason: 'To test' } }],
    ['openchamber_secret', { action: 'secret.run', parameters: { program: 'sh', args: ['-c', 'sleep 320; echo done'], reason: 'To test', timeoutMs: 600000, inputs: [{ env: 'LAB_KEY', label: 'Key' }] } }],
    ['openchamber_image', { action: 'image.generate', parameters: { prompt: 'A lab' } }],
  ];
  for (const [id, [tool, input]] of calls.entries()) { run.file('call.json', JSON.stringify({ id, tool, input, wait: 900000 })); await run.until(() => run.seen('call.json') === '', 5); }
  await Bun.sleep(2000);
  run.note('value', await run.post('/api/openchamber/secret/answer', { sessionId: 'ses_one', callId: 'call_2', values: { LAB_KEY: 'lab-value' } }));
  await Bun.sleep(330000);
  run.note('page', await run.post('/api/openchamber/render/answer', { sessionId: 'ses_one', callId: 'call_0', summary: 'Blue', data: null }));
  run.note('card', await run.post('/api/openchamber/secret/answer', { sessionId: 'ses_one', callId: 'call_1', declined: true }));
  for (const [id, [tool]] of calls.entries()) {
    await run.until(() => run.seen(`answer-${id}.json`) !== '', 30);
    const { answer } = JSON.parse(run.seen(`answer-${id}.json`) || '{}') as { answer?: { content?: string } };
    run.note(`${id} ${tool}`, { ...answer, ...(typeof answer?.content === 'string' ? { content: JSON.parse(answer.content) as unknown } : {}) });
  }
};
// Chats that were answering while OpenCode was restarted.
const cut = async (run: Run) => {
  await run.until(run.up);
  const heard = await run.listen();
  const wanted = ['openchamber:session-status', 'openchamber:session-activity', 'session.error', 'openchamber:notification'];
  const told = () => heard.splice(0).filter((event) => wanted.includes(String(event.type))).map((event) => {
    const { timestamp, turnStartedAt, ...rest } = event.properties as Record<string, unknown>;
    return { type: event.type, ...rest, ...(timestamp === undefined ? {} : { timed: typeof timestamp }), ...(turnStartedAt === undefined ? {} : { started: typeof turnStartedAt }) };
  }).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  const say = async (...list: [string, Record<string, unknown>][]) => { run.file('say.json', JSON.stringify(list)); await run.until(() => run.seen('say.json') === '', 10); await Bun.sleep(1500); };
  const work = (...ids: string[]) => say(...ids.map((sessionID): [string, Record<string, unknown>] => ['session.execution.started', { sessionID }]));
  const restart = async (label: string) => {
    told();
    const begun = run.started().length;
    run.note(`${label} reload`, (await run.post('/api/config/reload'))[0]);
    await run.until(() => run.started().length > begun);
    await run.until(run.up);
    await Bun.sleep(3000);
    run.note(`${label} told`, told());
  };
  let ids: string[] = [];
  const asked = () => { const rows = run.seen('asked.log').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { at: number; path: string; body: { id: string } }); run.file('asked.log', '');
    ids = [...new Set([...ids, ...rows.map((row) => row.body.id)])];
    return rows.map((row, at) => ({ path: row.path, after: at === 0 ? 0 : Math.round((row.at - (rows[at - 1]?.at ?? 0)) / 5000) * 5, body: { ...row.body, id: /^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/.test(row.body.id) ? `id ${ids.indexOf(row.body.id)}` : row.body.id } })); };
  await Bun.sleep(2000);
  await work('ses_one', 'ses_two', 'ses_three');
  await say(['session.execution.succeeded', { sessionID: 'ses_three' }]);
  run.plan({ chatty: true, synthetic: [409, 409, 200] });
  await restart('first');
  await work('ses_two');
  await Bun.sleep(62000);
  run.note('asked', asked());
  await say(['session.execution.succeeded', { sessionID: 'ses_two' }]);
  await work('ses_one');
  run.plan({ chatty: true, synthetic: [500, 500, 500, 500] });
  await restart('again');
  await Bun.sleep(62000);
  run.note('not asked twice', asked());
  await say(['session.inbox.enqueued', { sessionID: 'ses_one', inboxID: 'msg_user', item: { type: 'user', payload: { text: 'Go on' } } }]);
  await work('ses_one');
  await restart('after a message');
  await Bun.sleep(110000);
  run.note('tried', asked());
};
// OpenCode keeps the event stream open and says nothing on it.
const silent = async (run: Run) => {
  await run.until(run.up);
  await run.until(() => run.seen('streams.log') !== '');
  const streams = () => run.seen('streams.log').split('\n').filter(Boolean).map(Number);
  const next = async (from: number) => { const had = streams().length; await run.until(() => streams().length > had, 80); return streams().length > had ? Math.round(((streams()[had] ?? 0) - from) / 5000) * 5 : 'never'; };
  await next(0);
  run.note('asked again after', await next(streams().at(-1) ?? 0));
  // A look at all chats right after a connect may end them once. Then they work when something arrives, which gives the stream longer.
  for (const _ of [1, 2, 3]) {
    run.file('say.json', JSON.stringify(['ses_one', 'ses_two'].map((sessionID) => ['session.execution.started', { sessionID }])));
    await run.until(() => run.seen('say.json') === '', 10);
    await Bun.sleep(2000);
  }
  run.note('with two working chats', await next(Date.now()));
};
// What of OpenCode still runs once the server itself stopped, died or restarted it, and what the next server does with it.
const ends = (name: 'TERM' | 'KILL' | 'INT') => async (run: Run) => {
  run.note('running', await run.until(run.up));
  run.note('runs', run.alive());
  run.note('reload', (await run.post('/api/config/reload'))[0]);
  await run.until(run.up);
  await Bun.sleep(6000);
  run.note('runs after a restart', run.alive());
  await run.signal(name);
  await Bun.sleep(6000);
  run.note('runs after the server', run.alive());
  await run.again();
  run.note('running again', await run.until(run.up));
  await Bun.sleep(6000);
  run.note('runs under the next server', run.alive());
  await run.signal('TERM');
  await Bun.sleep(6000);
  run.note('runs at the end', run.alive());
};
// The password the person chose, in the first OpenCode, after a restart and under the next server.
const chosen = async (run: Run) => {
  const look = async (label: string) => { run.note(label, [await run.until(run.up), await run.health(), run.started().at(-1)?.passwords, run.alive()]); };
  await look('password');
  run.note('reload', (await run.post('/api/config/reload'))[0]);
  await look('password after a restart');
  await run.signal('KILL');
  await Bun.sleep(6000);
  await run.again();
  await look('password under the next server');
};
const failed = async (run: Run) => {
  await run.until(async () => Boolean((await run.health() as Record<string, unknown>).lastOpenCodeError));
  run.note('health', await run.health());
  run.note('answer', await run.get('/api/opencode/health'));
  run.note('version', await run.get('/api/opencode/version'));
  run.note('compatibility', await run.get('/api/opencode/compatibility'));
  run.note('resolution', await resolution(run));
};
const EXTERNAL = '/api/config/external-opencode-plugin';
const plugin = async (run: Run) => {
  run.note('plugin', [await run.get(EXTERNAL), await run.get(`${EXTERNAL}?directory=/p/project`)]);
  run.note('plugin add', await run.post(`${EXTERNAL}/global-config`));
  run.note('plugin add again', await run.post(`${EXTERNAL}/global-config`));
  run.note('plugin listed', [run.seen('home/.config/opencode/opencode.json'), run.seen('home/.config/opencode/opencode.jsonc'), await run.get(EXTERNAL)]);
  run.note('plugin remove', await run.remove(`${EXTERNAL}/global-config`));
  run.note('plugin remove again', await run.remove(`${EXTERNAL}/global-config`));
  run.note('plugin gone', [run.seen('home/.config/opencode/opencode.json'), run.seen('home/.config/opencode/opencode.jsonc')]);
  run.file('home/.config/opencode/opencode.json', '{ broken');
  run.note('plugin broken', [await run.get(EXTERNAL), await run.post(`${EXTERNAL}/global-config`), await run.remove(`${EXTERNAL}/global-config`)]);
  run.file('home/.config/opencode/opencode.json', '{}');
  run.note('bridge', run.bridge());
};
const outside = async (run: Run) => {
  run.note('running', await run.until(run.up));
  // The old server says it runs before it found the other one.
  await run.until(async () => (await run.get('/api/opencode/version'))[0] === 200);
  run.note('health', await run.health());
  run.note('resolution', await resolution(run));
  run.note('version', await run.get('/api/opencode/version'));
  run.note('compatibility', await run.get('/api/opencode/compatibility'));
  run.note('reload', await run.post('/api/config/reload'));
  run.note('install', await run.post('/api/opencode/install-v2'));
  run.note('started', run.started().length);
};
const own = async (run: Run) => {
  await first(run);
  const row = run.started().at(-1);
  run.note('environment', { all: row?.all, cwd: row?.cwd, config: row?.env.OPENCODE_CONFIG?.replace(/run\/instances\/[^/]+\//, '') });
  run.note('managed config', run.managed());
  run.note('content', { ...Bun.JSONC.parse(row?.content ?? '{}') as Record<string, unknown>, plugins: 'seen above', skills: 'seen above', commands: 'seen above', policies: 'seen above' });
};
const care = async (run: Run) => {
  run.note('compatibility', await run.get('/api/opencode/compatibility'));
  run.note('upgrade status', await run.get('/api/opencode/upgrade-status'));
  run.note('install', await run.post('/api/opencode/install-v2'));
  run.note('upgrade', await run.post('/api/opencode/upgrade'));
  run.note('programs run', brief(run.started()));
};
// A database where OpenCode 2 already moved its chats, and OpenCode 1 wrote two more.
const CHATS = `CREATE TABLE migration (id TEXT PRIMARY KEY); CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT); CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT, time_created INTEGER, time_updated INTEGER);
CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, time_updated INTEGER); CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, data TEXT); CREATE TABLE part (id TEXT PRIMARY KEY, session_id TEXT, data BLOB); CREATE INDEX by_session ON message (session_id);
CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, time_updated INTEGER); CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, data TEXT); CREATE TABLE event_sequence (aggregate_id TEXT PRIMARY KEY, seq INTEGER);
INSERT INTO migration VALUES ('first'); INSERT INTO project VALUES ('p1', 'One'); INSERT INTO kv VALUES ('migration.v1-v2', '{"phase":"completed"}', 1, 100);
INSERT INTO session VALUES ('ses_a', 'Moved', 50), ('ses_b', 'Later', 150), ('ses_c', 'Last', 160), ('ses_d', 'Left out on purpose', 90); INSERT INTO message VALUES ('m1', 'ses_b', 'hello'), ('m2', 'ses_c', 'there'); INSERT INTO part VALUES ('x1', 'ses_b', x'00ff'); INSERT INTO session_v2 VALUES ('ses_a', 'Moved', 50);`;
const moved = async (run: Run) => {
  run.note('running', await run.until(run.up));
  run.note('runs', run.started().filter((row) => row.args[0] !== '--version').map(({ args, secret }) => ({ args, secret })));
  run.note('chats', run.chats());
  run.note('left behind', run.leftovers());
};
// A sign-in that is over and cannot be renewed is answered without asking anybody, so it names its source here.
const ended = JSON.stringify({ claudeAiOauth: { accessToken: 'invented', refreshToken: '', expiresAt: 1700000000000, subscriptionType: 'max' } });
const link = (id: string, ...names: string[]) => ({ id, name: id, connections: names.map((name) => ({ type: 'env', name })) });
const KEYS = { '/api/credential': { data: [{ id: 'cred_1', integrationID: 'deepseek', label: 'Work', active: true, value: { type: 'key', key: 'stored' } }] },
  '/api/integration': { data: [link('openrouter', 'OPENROUTER_API_KEY'), link('deepseek', 'DEEPSEEK_API_KEY'), link('zai-coding-plan', 'NONE', 'ZAI_KEY'), link('mistral', 'BLANK_KEY'), link('nano-gpt', 'NO_SUCH_KEY'), { id: 'kilo', name: 'kilo', connections: [{ type: 'credential', id: 'x' }] }] } };
// The time of the reading is the server's own clock.
const usage = async (run: Run, id: string) => JSON.parse(JSON.stringify(await run.get(`/api/quota/${id}`)).replaceAll(/"fetchedAt":\d+/g, '"fetchedAt":0')) as unknown;
const TODAY = new Date().toISOString().slice(0, 10);
const counted = { input: 10, output: 20, reasoning: 5, cache: { read: 30, write: 1 } };
const SPENT = {
  '/api/project': [{ id: 'project', canonical: '/p/project', name: 'Lab', time: { created: 1, updated: 2, active: 3 }, sandboxes: [] }],
  '/api/session': { data: [], cursor: {} },
  '/api/experimental/session/stats': { data: { sessions: 1, subagents: 0, prompts: 3, steps: 4, tokens: counted, cost: 0.5, tools: [], activity: [{ date: TODAY, prompts: 3, steps: 4, tokens: 65, cost: 0.5 }],
    models: [{ model: { providerID: 'stub', id: 'alpha' }, steps: 4, tokens: counted, cost: 0.5 }] } },
};
const shown = (answer: unknown) => JSON.parse(JSON.stringify(answer).replaceAll(TODAY, '<today>').replace(/"syncedAt":\d+/, '"syncedAt":"<now>"')) as unknown;
const lives: Life[] = [
  { name: 'logins of the environment', env: { OPENROUTER_API_KEY: ' one ', DEEPSEEK_API_KEY: 'two', ZAI_KEY: 'three', BLANK_KEY: ' ' }, plan: { answers: KEYS }, steps: async (run) => {
    run.note('running', await run.until(run.up));
    run.note('providers', await run.get('/api/quota/providers'));
    for (const id of ['openrouter', 'deepseek', 'zai-coding-plan', 'mistral', 'nano-gpt', 'kilo']) run.note(id, await usage(run, id));
  } },
  // Saving the variable belongs to the routes of the environment page, so here it is saved before the start.
  ...[undefined, '/p/home/settings', '/p/home/nowhere', ''].map((value): Life => ({ name: `folder of Claude, ${value ?? 'not'} saved`, env: { CLAUDE_CONFIG_DIR: '/p/home/launch' }, ...(value === undefined ? {} : { variables: { CLAUDE_CONFIG_DIR: value } }), steps: async (run) => {
    run.note('running', await run.until(run.up));
    const look = async (label: string) => { run.note(label, [await usage(run, 'claude'), await run.get('/api/quota/providers')]); };
    await look('nobody signed in');
    for (const name of ['launch', 'settings', 'service', '.claude']) run.file(`home/${name}/.credentials.json`, name === 'settings' ? ended.replace('max', 'pro') : name === 'service' ? ended.replace('invented', 'other') : ended);
    await look('signed in everywhere');
    run.file('home/.config/opencode/service.json', JSON.stringify({ env: { CLAUDE_CONFIG_DIR: '/p/home/service' } }));
    await look('a folder of the service');
  } })),
  { name: 'chats of OpenCode 1', chats: CHATS, steps: moved },
  { name: 'chats of OpenCode 1 stop halfway', chats: CHATS, plan: { stop: 'ses_c' }, steps: moved },
  { name: 'chats of OpenCode 1 and a newer program', chats: CHATS, plan: { ahead: true }, steps: moved },
  { name: 'chats still being moved', chats: CHATS.replace('"completed"', '"sessions"'), steps: moved },
  { name: 'chats all moved', chats: CHATS.replace("', 1, 100)", "', 1, 200)"), steps: moved },
  { name: 'chats in a database of another name', chats: CHATS, env: { OPENCODE_DB: 'named.db' }, steps: moved },
  { name: 'chats in a broken database', chats: '', steps: moved },
  { name: 'found on the PATH', steps: async (run) => {
    await first(run);
    run.note('reload', await run.post('/api/config/reload'));
    run.note('after', [run.started().length, await run.health()]);
    const before = run.started().length;
    run.kill();
    run.note('killed', await run.until(async () => run.started().length > before && await run.up(), 30));
    run.note('last', await run.health());
    run.note('managed config', run.managed());
    await plugin(run);
    run.note('settings', (await run.put('/api/config/settings', { agentWebToolEnabled: false, agentImageToolEnabled: true, agentScheduleToolEnabled: false, agentControlToolEnabled: false, agentWorkflowToolEnabled: true, titleModelOverride: 'one/two', titleModelVariant: 'high' }))[0]);
    await Bun.sleep(1000);
    run.note('managed config after', run.managed());
    await care(run);
    run.plan({ upgrade: 3 });
    run.note('upgrade fails', await run.post('/api/opencode/upgrade'));
  } },
  { name: 'hangs', env: { OPENCHAMBER_OPENCODE_HEALTH_INTERVAL_MS: '400', OPENCHAMBER_OPENCODE_HEALTH_CONSECUTIVE_FAILURES: '3', OPENCHAMBER_OPENCODE_HEALTH_TIMEOUT_MS: '300' }, steps: async (run) => {
    run.note('running', await run.until(run.up));
    await Bun.sleep(1500);
    const before = run.started().length;
    run.plan({ sick: true });
    run.note('waits', before);
    await run.until(() => run.started().length > before, 20);
    run.plan({});
    run.note('replaced', await run.until(async () => run.started().length > before && await run.up(), 40));
  } },
  { name: 'shared service starts', settings: { useGlobalOpenCodeService: true }, steps: async (run) => {
    await first(run);
    await care(run);
    run.note('reload', await run.post('/api/config/reload'));
    run.note('off', (await run.put('/api/config/settings', { useGlobalOpenCodeService: false }))[0]);
    run.note('reload off', await run.post('/api/config/reload'));
    run.note('health off', await run.health());
    run.note('started off', brief(run.started()));
    run.note('on', (await run.put('/api/config/settings', { useGlobalOpenCodeService: true }))[0]);
    run.note('reload on', await run.post('/api/config/reload'));
    run.note('health on', await run.health());
    run.note('started on', run.started().length);
  } },
  { name: 'shared service is older', service: '2.5.0', settings: { useGlobalOpenCodeService: true }, steps: async (run) => { await first(run); run.note('handoff', run.seen('handoff.log')); } },
  { name: 'shared service is newer', service: '2.9.0', settings: { useGlobalOpenCodeService: true }, steps: async (run) => {
    await first(run);
    await plugin(run);
    run.note('settings', (await run.put('/api/config/settings', { agentWebToolEnabled: false, agentMemoryToolEnabled: true, agentRenderToolEnabled: false }))[0]);
    await Bun.sleep(1000);
    run.note('bridge after', run.bridge());
  } },
  { name: 'shared service is unsupported', service: '2.1.0', plan: { version: '2.1.0' }, settings: { useGlobalOpenCodeService: true }, steps: failed },
  { name: 'shared service is kept apart', service: '2.9.0', steps: first },
  { name: 'shared service breaks', plan: { exit: 4 }, settings: { useGlobalOpenCodeService: true }, steps: failed },
  { name: 'shared service without a program', absent: true, settings: { useGlobalOpenCodeService: true }, steps: failed },
  { name: 'own settings files', env: { OPENCODE_CONFIG: '/p/home/mine.jsonc', OPENCODE_CONFIG_DIR: '/p/home/cfg', OPENCODE_DB: '/p/home/x.db', OPENCODE_EXPERIMENTAL: '1', FOO_KEY: 'kept', OPENCODE_CONFIG_CONTENT: JSON.stringify({ plugin: ['theirs'], plugins: [['tuple', { a: 1 }]], model: 'a/b', skills: ['/p/folder'], commands: { 'new-theme': { description: 'mine', template: 'x' } }, permissions: [{ action: 'bash', resource: '*', effect: 'ask' }] }) },
    steps: async (run) => { await own(run); run.note('agents', await run.get('/api/config/agents/disabled')); run.note('mcp', await run.get('/api/config/mcp')); run.note('plugins', await run.get('/api/config/plugins')); await plugin(run); } },
  { name: 'own settings in the environment', env: { OPENCODE_CONFIG_CONTENT: '{ "plugins": ["theirs"], "model": "a/b", }' }, steps: async (run) => { await own(run); } },
  { name: 'own settings broken', env: { OPENCODE_CONFIG: '/p/home/mine.jsonc', OPENCODE_CONFIG_CONTENT: '{ broken' }, steps: failed },
  { name: 'own settings of a wrong kind', env: { OPENCODE_CONFIG: '/p/home/mine.jsonc', OPENCODE_CONFIG_CONTENT: '{"plugins":{}}' }, steps: failed },
  { name: 'login shell', env: { SHELL: '/bin/bash', BOTH: 'server' }, shell: 'export FROM_SHELL=one BOTH=shell HTTPS_PROXY=http://127.0.0.1:9 PATH=/p/other:$PATH\n', steps: own },
  { name: 'no network for a list of models', lost: true, steps: async (run) => {
    await run.until(run.up);
    run.note('models', await run.post('/api/provider/discover-models', { providerID: 'lab', baseURL: 'http://lab.example/v1' }));
  } },
  { name: 'unknown name for a list of models', steps: async (run) => {
    await run.until(run.up);
    run.note('models', await run.post('/api/provider/discover-models', { providerID: 'lab', baseURL: 'http://lab.example/v1' }));
  } },
  { name: 'saved variables', env: { BOTH: 'server' }, variables: { SAVED: 'two', BOTH: 'saved', PATH: '/p/own/bin' }, steps: own },
  { name: 'port is set', env: { OPENCODE_PORT: '45631', ASKED_PORT: '45631' }, steps: async (run) => { await own(run); run.note('port asked', run.started().at(-1)?.asked); } },
  { name: 'external by host', service: '2.9.0', fixed: '45633', env: { OPENCODE_HOST: 'http://127.0.0.1:45633', OPENCODE_SERVER_PASSWORD: 'outside' }, steps: async (run) => { await outside(run); await plugin(run); } },
  { name: 'external by port', service: '2.9.0', fixed: '45634', env: { OPENCODE_PORT: '45634', OPENCODE_SERVER_PASSWORD: 'outside' }, steps: outside },
  { name: 'external without starting', service: '2.9.0', fixed: '45635', env: { OPENCODE_SKIP_START: 'true', OPENCODE_HOST: 'http://127.0.0.1:45635', OPENCODE_SERVER_PASSWORD: 'outside' }, steps: outside },
  { name: 'external is unsupported', service: '2.1.0', fixed: '45636', env: { OPENCODE_HOST: 'http://127.0.0.1:45636', OPENCODE_SERVER_PASSWORD: 'outside' }, steps: failed },
  { name: 'external is absent', env: { OPENCODE_HOST: 'http://127.0.0.1:45637' }, steps: first },
  { name: 'spending of its own OpenCode', plan: { answers: SPENT }, steps: async (run) => {
    run.note('running', await run.until(run.up));
    await run.until(async () => (await run.get('/api/opencode/version'))[0] === 200);
    run.note('sync', shown(await run.post('/api/usage-history/sync')));
    run.note('history', shown(await run.get('/api/usage-history')));
    await Bun.sleep(4000);
    run.note('log', `${run.seen('log.txt')}\n${run.seen('err.txt')}`.split('\n').filter((line) => line.includes('usage-history')));
  } },
  { name: 'works elsewhere', env: { OPENCHAMBER_OPENCODE_CWD: '/p/folder' }, steps: own },
  { name: 'host is not a URL', env: { OPENCODE_HOST: 'nonsense' }, steps: first },
  { name: 'host without a port', env: { OPENCODE_HOST: 'http://127.0.0.1' }, steps: first },
  { name: 'host with a path', env: { OPENCODE_HOST: 'http://127.0.0.1:4096/x' }, steps: first },
  { name: 'start is skipped', env: { OPENCODE_SKIP_START: 'true' }, steps: failed },
  { name: 'start is skipped with a port', env: { OPENCODE_SKIP_START: 'true', OPENCODE_PORT: '45632' }, steps: failed },
  { name: 'environment names it', env: { OPENCODE_PATH: '"/p/other/mine"' }, steps: first },
  { name: 'environment names a missing one', env: { OPENCODE_BINARY: '/p/none' }, steps: first },
  { name: 'setting names a file', settings: { opencodeBinary: '/p/other/mine' }, steps: first },
  { name: 'setting names a folder in quotes', settings: { opencodeBinary: '"/p/folder"' }, steps: first },
  { name: 'setting names the home', settings: { opencodeBinary: '~/own/opencode' }, steps: first },
  { name: 'server stops', keeper: true, steps: ends('TERM') },
  { name: 'server is interrupted', keeper: true, plan: { helper: true }, steps: ends('INT') },
  { name: 'server stops with a helper', keeper: true, plan: { helper: true }, steps: ends('TERM') },
  { name: 'server stops with a deaf program', keeper: true, plan: { helper: true, deaf: true }, steps: ends('TERM') },
  { name: 'server dies', keeper: true, plan: { helper: true }, steps: ends('KILL') },
  { name: 'server dies with a deaf program', keeper: true, plan: { helper: true, deaf: true }, steps: ends('KILL') },
  { name: 'password is set', keeper: true, env: { OPENCODE_SERVER_PASSWORD: ' chosen word ' }, steps: chosen },
  { name: 'both passwords are set', keeper: true, env: { OPENCODE_PASSWORD: 'first', OPENCODE_SERVER_PASSWORD: 'second', OPENCODE_PORT: '45638' }, steps: chosen },
  { name: 'password is set and a host is named', keeper: true, env: { OPENCODE_SERVER_PASSWORD: 'word', OPENCODE_HOST: 'http://127.0.0.1:45639' }, steps: chosen },
  { name: 'plugins of a chosen program', ...mine, plan: { load: true }, steps: loaded },
  { name: 'plugins of the bundled program', ...mine, plan: { load: true }, settings: { opencodeBinary: '/p/opencode-server/serve.mjs' }, steps: loaded },
  { name: 'agent of a chosen program starts work', ...mine, plan: { load: true }, settings: { agentWorkflowToolEnabled: true }, steps: starting },
  { name: 'agent of the bundled program starts work', ...mine, plan: { load: true }, settings: { agentWorkflowToolEnabled: true, opencodeBinary: '/p/opencode-server/serve.mjs' }, steps: starting },
  { name: 'plugins wait for minutes', ...mine, plan: { load: true }, settings: { opencodeBinary: '/p/opencode-server/serve.mjs' }, steps: patient },
  { name: 'events fall silent', plan: { chatty: true, hush: true }, steps: silent },
  { name: 'restart cuts chats short', plan: { chatty: true }, steps: cut },
  { name: 'extension gives a plugin to the bundled program', ...giving, env: { ...giving.env, OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR: '/p/opencode-server' }, steps: given },
  { name: 'extension gives a plugin to a chosen program', ...giving, settings: { opencodeBinary: '/p/other/mine' }, steps: given },
  { name: 'setting names nothing', settings: { opencodeBinary: '/p/none' }, steps: async (run) => {
    await failed(run);
    run.note('reload', await run.post('/api/config/reload'));
    await Bun.sleep(7000);
    run.note('no retry', run.started().length);
    run.note('saved', (await run.put('/api/config/settings', { opencodeBinary: '/p/other/mine' }))[0]);
    run.note('reload good', await run.post('/api/config/reload'));
    run.note('started', brief(run.started()));
    run.note('health', await run.health());
    run.note('resolution', await resolution(run));
    run.note('saved empty', (await run.put('/api/config/settings', { opencodeBinary: '' }))[0]);
    run.note('reload empty', await run.post('/api/config/reload'));
    run.note('started empty', brief(run.started()));
    run.note('resolution empty', await resolution(run));
    run.note('saved bad', (await run.put('/api/config/settings', { opencodeBinary: '/p/plain' }))[0]);
    run.note('reload bad', await run.post('/api/config/reload'));
    run.note('health bad', await run.health());
  } },
  { name: 'setting names an empty folder', settings: { opencodeBinary: '/p/data' }, steps: failed },
  { name: 'setting names a plain file', settings: { opencodeBinary: '/p/plain' }, steps: failed },
  { name: 'too old', plan: { version: '1.4.0' }, steps: async (run) => { await failed(run); await Bun.sleep(7000); run.note('tries', run.started().length); } },
  { name: 'older than the minimum', plan: { version: '2.2.3' }, steps: failed },
  { name: 'exits at once and recovers', plan: { exit: 4 }, steps: async (run) => {
    await failed(run);
    run.plan({});
    // The first pause is 5 seconds, the next 15.
    run.note('recovered soon', await run.until(run.up, 12));
    run.note('last', await run.health());
  } },
  { name: 'no program', absent: true, steps: async (run) => {
    await failed(run);
    run.note('reload', await run.post('/api/config/reload'));
    run.file('home/.opencode/bin/opencode', readFileSync(path.join(import.meta.dir, 'program.mjs'), 'utf8'), 0o755);
    run.note('found later', await run.until(run.up, 60));
    run.note('resolution later', await resolution(run));
  } },
  { name: 'bun program', env: { OPENCODE_BINARY: '/p/other/bunny' }, steps: async (run) => { run.note('resolution', await resolution(run)); } },
  { name: 'plugin appears in an open folder', plan: { chatty: true }, steps: async (run) => {
    await run.until(run.up);
    await run.until(() => run.seen('streams.log') !== '');
    await Bun.sleep(1500);
    const ask = async (label: string) => { run.note(label, (await run.get('/api/reference?directory=/p/project'))[0]); };
    const say = async () => { run.file('say.json', JSON.stringify([['location.shutdown', {}]])); await run.until(() => run.seen('say.json') === '', 10); await Bun.sleep(1000); };
    const mcp = (name: string) => run.file('project/opencode.json', JSON.stringify({ mcp: { servers: { [name]: { type: 'local', command: ['true'] } } } }));
    await ask('opens');
    mcp('one');
    await Bun.sleep(3000);
    await ask('goes on with a new server');
    await ask('and again');
    await say();
    await ask('asks after the folder closed');
    run.file('project/opencode.json', '{}');
    await Bun.sleep(3000);
    await ask('opens without it');
    mcp('two');
    await Bun.sleep(3000);
    await ask('goes on again');
    run.note('looked at', (await run.get('/api/opencode/trust?directory=/p/project'))[1]);
    await ask('asks after a look');
  } },
  { name: 'untrusted project', project: { 'opencode.json': JSON.stringify({ mcp: { servers: { one: { type: 'local', command: ['true'] } } } }) }, steps: first },
];

async function play(kind: 'old' | 'blood', life: Life): Promise<Record<string, unknown>> {
  const dir = path.join(root, `${kind}-${life.name.replaceAll(' ', '-')}`);
  // A scene played again starts without the files of the first time.
  rmSync(dir, { recursive: true, force: true });
  for (const part of ['home/own', 'data', 'project', 'tmp', 'tools', 'other', 'folder', 'opencode-server']) mkdirSync(path.join(dir, part), { recursive: true });
  const program = readFileSync(path.join(import.meta.dir, 'program.mjs'), 'utf8');
  const file = (name: string, text: string, mode = 0o600) => { mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); writeFileSync(path.join(dir, name), text); chmodSync(path.join(dir, name), mode); };
  if (!life.absent) file('tools/opencode', program, 0o755);
  for (const name of ['other/mine', 'folder/opencode', 'home/own/opencode', 'opencode-server/serve.mjs']) file(name, program, 0o755);
  file('other/bunny', program.replace('env node', 'env bun'), 0o755);
  file('plain', 'plain');
  file('home/mine.jsonc', '{ "plugins": ["in-the-file"], "mcp": { "servers": { "one": { "type": "local", "command": ["true"] } } } }');
  if (life.shell) for (const name of ['home/.profile', 'home/.bash_profile', 'home/.bashrc']) file(name, life.shell);
  if (life.variables) file('data/environment.json', JSON.stringify({ version: 1, user: { variables: life.variables }, projects: {} }));
  file('program.json', JSON.stringify(life.plan ?? {}));
  for (const [name, text] of Object.entries({ 'opencode.json': '{}', ...life.project })) file(`project/${name}`, text);
  const id = `path_${Buffer.from('/p/project').toString('base64url')}`;
  file('data/settings.json', JSON.stringify({ projects: [{ id, path: '/p/project', label: 'Lab', addedAt: 1700000000000 }], activeProjectId: id, lastDirectory: '/p/project', ...life.settings }));
  for (const [name, text] of Object.entries(seedFiles(PASSWORD))) file(`data/${name}`, text);
  for (const [name, text] of Object.entries(life.files ?? {})) file(name.replace(/^\/?p\//, ''), typeof text === 'string' ? text : text.text, typeof text === 'string' ? undefined : text.mode);
  const book = path.join(dir, 'home/.local/share/opencode', life.env?.OPENCODE_DB ?? 'opencode.db');
  if (life.chats) { mkdirSync(path.dirname(book), { recursive: true }); const db = new Database(book, { create: true }); db.exec(life.chats); db.close(); }
  else if (life.chats === '') file('home/.local/share/opencode/opencode.db', 'not a database');
  const port = await freePort();
  const env: Record<string, string> = {
    ...clockEnv(),
    PATH: '/p/tools:/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp', SHELL: '/bin/sh',
    XDG_CONFIG_HOME: '/p/home/.config', XDG_DATA_HOME: '/p/home/.local/share', XDG_CACHE_HOME: '/p/home/.cache', XDG_STATE_HOME: '/p/home/.local/state',
    OPENCHAMBER_DATA_DIR: '/p/data', OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_DISABLE_MODELS_FETCH: '1', ...life.env,
  };
  // The two servers run at the same time, so each has its own fixed port.
  const own = (text: string) => (kind === 'old' ? text : text.replace(/\b456(\d\d)\b/, '457$1'));
  for (const [key, value] of Object.entries(env)) env[key] = own(value);
  let command: string[];
  if (kind === 'blood') {
    const place = path.join(root, 'package');
    if (!existsSync(place)) {
      cpSync(path.dirname(realpathSync(binary)), path.join(place, 'libexec'), { recursive: true });
      cpSync(realpathSync(binary), path.join(place, 'libexec/server'));
      mkdirSync(path.join(place, 'dist'));
      writeFileSync(path.join(place, 'dist/index.html'), '<!doctype html><title>parity</title>');
    }
    command = [path.join(place, 'libexec/server'), '--port', String(port)];
    Object.assign(env, { OPENCHAMBER_VERSION: version, LD_LIBRARY_PATH: `${place}/libexec/lib:${kit}`, OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1', OPENCHAMBER_LOCAL_OPENCODE_DISCOVER: '1',
      OPENCHAMBER_LOCAL_DIRECTORY: '/p/project', OPENCHAMBER_LOCAL_UI_PASSWORD: PASSWORD, OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'), OPENCHAMBER_LOCAL_DIST: `${place}/dist` });
  } else {
    // The command line refuses to start without a program, the server itself does not.
    command = ['/usr/bin/node', ...(life.absent ? [path.join(old, 'packages/web/build/server/index.js')] : [path.join(old, 'packages/web/build/bin/cli.js'), 'serve', '--foreground']), '--host', '127.0.0.1', '--port', String(port)];
    env.OPENCHAMBER_UI_PASSWORD = PASSWORD;
  }
  // A service that runs before the server comes.
  if (life.service) command = ['/bin/sh', '-c', `STUB_VERSION=$1 STUB_PORT=${own(life.fixed ?? '')} /p/other/mine serve --service </dev/null >/dev/null 2>&1 & shift; for i in $(seq 150); do [ -s /p/home/.local/state/opencode/service.json ] && break; sleep 0.1; done; exec "$@"`, 'sh', life.service, ...command];
  // Runs the server again and again inside one space of processes, so that what it left can be seen.
  if (life.keeper) command = ['/bin/sh', '-c', 'while :; do "$@" & s=$!; until [ -s /p/signal ]; do sleep 0.1; done; kill -$(cat /p/signal) $s; wait $s; rm /p/signal; until [ -e /p/again ]; do sleep 0.1; done; rm /p/again; done', 'sh', ...command];
  // The space of processes ends with the scene, also when somebody kills the scene halfway.
  ordinaryFolders(dir);
  const child = spawn(['bwrap', '--die-with-parent', '--unshare-pid', '--tmpfs', '/', '--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc',
    ...['resolv.conf', 'nsswitch.conf'].flatMap((name) => ['--ro-bind', path.join(root, life.lost ? `lost-${name}` : name), `/etc/${name}`]),
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]), '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp', ...clockMount(), '--ro-bind', old, old,
    // The machine may have an OpenCode of its own there.
    '--tmpfs', '/usr/local/bin', '--ro-bind', realpathSync('/usr/bin/node'), '/usr/local/bin/node',
    // Neither server has a bundled OpenCode here, so both search for the program.
    ...(existsSync(path.join(old, 'packages/web/build/opencode-server')) ? ['--tmpfs', path.join(old, 'packages/web/build/opencode-server')] : []), ...(existsSync(kit) ? ['--ro-bind', kit, kit] : []),
    '--ro-bind', path.join(root, 'package'), path.join(root, 'package'), '--bind', dir, '/p', '--chdir', '/p/project', '--clearenv',
    ...Object.entries(env).flatMap(([key, value]) => ['--setenv', key, value]), ...command],
  { env: { PATH: process.env.PATH ?? '' }, stdout: Bun.file(path.join(dir, 'log.txt')), stderr: Bun.file(path.join(dir, 'err.txt')) });
  running.add(child);
  const url = `http://127.0.0.1:${port}`;
  const inside = () => readdirSync('/proc').filter((pid) => /^\d+$/.test(pid)).flatMap((pid) => { try {
    const line = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
    if (!/\/p\/helper|\/opencode(\/serve\.mjs)? serve/.test(line) || !readFileSync(`/proc/${pid}/mountinfo`, 'utf8').includes(`/${path.basename(dir)} `)) return [];
    return [{ helper: line.includes('/p/helper'), pid: Number(/NSpid:.*\t(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1]) }];
  } catch { return []; } });
  const notes: Record<string, unknown> = {};
  try {
    let cookie = '';
    let refused = '';
    for (let i = 0; i < 600 && !cookie && child.exitCode === null; i += 1) {
      const login = await fetch(`${url}/auth/session`, { method: 'POST', body: JSON.stringify({ password: PASSWORD }), headers: { origin: url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } }).catch(() => null);
      if (login?.ok) cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; '); else { refused = login ? `${login.status} ${await login.text()}` : ''; await Bun.sleep(100); }
    }
    if (!cookie) return { server: `did not start: ${refused} ${readFileSync(path.join(dir, 'err.txt'), 'utf8').slice(-400)}` };
    const ask = async (method: string, at: string, body?: unknown): Promise<[number, unknown]> => {
      const reply = await fetch(url + at, { method, headers: { cookie, origin: url, 'sec-fetch-site': 'same-origin', ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const text = await reply.text();
      try { return [reply.status, JSON.parse(text)]; } catch { return [reply.status, text]; }
    };
    const started = (): Row[] => existsSync(path.join(dir, 'program.log')) ? readFileSync(path.join(dir, 'program.log'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Row) : [];
    const health = async () => {
      const [, body] = await ask('GET', '/health') as [number, Record<string, unknown>];
      return Object.fromEntries(['openCodeRunning', 'isOpenCodeReady', 'lastOpenCodeError', 'openCodeAuthSource', 'openCodeSecureConnection', 'openCodeWatchShortage'].map((key) => [key, body[key] ?? null]));
    };
    const until: Run['until'] = async (done, seconds = 40) => { const end = Date.now() + seconds * 1000; while (Date.now() < end) { if (await done()) return true; await Bun.sleep(150); } return false; };
    const chats = () => { try { const db = new Database(book, { readonly: true }); try { return Object.fromEntries(['session', 'session_v2', 'session_message', 'event_sequence', 'kv', 'project', 'migration'].map((name) => [name, db.query(`SELECT * FROM ${name} ORDER BY 1`).all()])); } finally { db.close(); } } catch { return 'unreadable'; } };
    const leftovers = () => ['tmp', 'data'].flatMap((name) => readdirSync(path.join(dir, name)).filter((entry) => entry.includes('v1-import')));
    const signIn = async () => { for (let i = 0; i < 600; i += 1) { const login = await fetch(`${url}/auth/session`, { method: 'POST', body: JSON.stringify({ password: PASSWORD }), headers: { origin: url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } }).catch(() => null); if (login?.ok) { cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; '); return; } await Bun.sleep(100); } };
    await life.steps({ alive: () => { const now = inside(); const rows = started(); return { programs: now.filter((item) => !item.helper).map((item) => rows.findIndex((row) => row.pid === item.pid)).sort(), helpers: now.filter((item) => item.helper).length, started: rows.length }; },
      signal: async (name) => { file('signal', name); await until(() => !existsSync(path.join(dir, 'signal')), 30); }, again: async () => { file('again', ''); await signIn(); },
      listen: async () => {
        const heard: Record<string, unknown>[] = [];
        const stream = await fetch(`${url}/api/notifications/stream`, { headers: { cookie, origin: url, 'sec-fetch-site': 'same-origin', accept: 'text/event-stream' } });
        void (async () => { let rest = ''; const text = new TextDecoder();
          for await (const part of stream.body ?? []) { rest += text.decode(part, { stream: true }); const frames = rest.split('\n\n'); rest = frames.pop() ?? '';
            for (const frame of frames) { const data = frame.split('\n').find((line) => line.startsWith('data:')); if (data) try { heard.push(JSON.parse(data.slice(5)) as Record<string, unknown>); } catch { /* a note */ } } } })().catch(() => undefined);
        return heard;
      },
      chats, leftovers, note: (label, value) => { notes[label] = value; }, get: (at) => ask('GET', at), post: (at, body) => ask('POST', at, body), put: (at, body) => ask('PUT', at, body),
      plan: (plan) => file('program.json', JSON.stringify(plan)), started, until, file, health, managed: () => configOf(dir, started().at(-1)), remove: (at) => ask('DELETE', at),
      bridge: () => { const at = path.join(dir, 'data/runtime-bridge.json'); if (!existsSync(at)) return null; const text = readFileSync(at, 'utf8'); const doc = JSON.parse(placed(text)) as Record<string, unknown>;
        const plugin = path.join(dir, 'data/plugins/openchamber');
        // The functions after the cut are the same source, minified by the build of the old server.
        return { ...doc, mode: statSync(at).mode & 0o777, pid: typeof doc.pid, instance: String(doc.instance).replace(/[\da-f-]{36}:\d+/, '<run>'), token: /^[\w-]{43,64}$/.test(String(doc.token)), url: String(doc.url).replace(String(port), '<port>'),
          keys: Object.keys(doc), files: readdirSync(plugin).sort().map((name) => [name, createHash('sha256').update(readFileSync(path.join(plugin, name), 'utf8').split('const withSquadNames')[0]!).digest('hex').slice(0, 12)]) }; }, seen: (name) => existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), 'utf8') : '',
      up: async () => (await health()).openCodeRunning === true,
      kill: () => { Bun.spawnSync(['pkill', '-9', '-P', String(child.pid), '-f', 'x^']); const inside = Bun.spawnSync(['pgrep', '-f', 'tools/opencode serve']).stdout.toString().trim().split('\n').filter((pid) => { try { return realpathSync(`/proc/${pid}/root/p`) !== '' && readFileSync(`/proc/${pid}/mountinfo`, 'utf8').includes(path.basename(dir)); } catch { return false; } }); for (const pid of inside) process.kill(Number(pid), 'SIGKILL'); } });
  } catch (error) { notes.broke = String(error); }
  finally { child.kill('SIGTERM'); await Promise.race([child.exited, Bun.sleep(8000)]); child.kill('SIGKILL'); await child.exited; running.delete(child); }
  return notes;
}
mkdirSync(path.join(root, 'package'), { recursive: true });
rmSync(path.join(root, 'package'), { recursive: true });
cpSync(path.dirname(realpathSync(binary)), path.join(root, 'package/libexec'), { recursive: true });
cpSync(realpathSync(binary), path.join(root, 'package/libexec/server'));
mkdirSync(path.join(root, 'package/dist'));
writeFileSync(path.join(root, 'package/dist/index.html'), '<!doctype html><title>parity</title>');
const words = (text: string) => text.replaceAll(/\b1\d{12}\b/g, '<now>').replaceAll(/\b45[67]\d\d\b/g, '<fixed>').replaceAll(/("expiresAt\\?":)\d+/g, '$1<time>').replaceAll(/\/p\/data\/(run\/instances\/[^/"]+\/)?opencode\.managed\.json/g, '<managed config>');
const sorted = (value: unknown, of = ''): unknown => {
  if (Array.isArray(value)) return value.map((item) => sorted(item));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [words(key), sorted(item, key)]));
  if (typeof value === 'number') return of === 'expiresAt' ? '<time>' : /^<.*>$/.test(words(String(value))) ? words(String(value)) : value;
  return typeof value === 'string' ? words(value) : value;
};
const calm = (value: unknown) => JSON.stringify(sorted(value));
const found: { life: string; note: string; old: unknown; now: unknown }[] = [];
let notes = 0;
try {
  const waiting = lives.filter((life) => only.test(life.name));
  const compare = async (life: Life) => {
    const [before, now] = await Promise.all([replay ? saved[life.name] ?? {} : play('old', life), play('blood', life)]);
    if (record) saved[life.name] = Object.fromEntries(Object.entries(before).filter(([, note]) => note !== undefined).map(([name, note]) => [name, JSON.parse(calm(note) ?? 'null') as unknown]));
    if (process.env.LIFE_SHOW) console.log(JSON.stringify(before, null, 1));
    const names = [...new Set([...Object.keys(before), ...Object.keys(now)])];
    return { count: names.length, rows: names.filter((note) => calm(before[note]) !== calm(now[note])).map((note) => ({ life: life.name, note, old: before[note] ?? null, now: now[note] ?? null })) };
  };
  const again: Life[] = [];
  const work = async () => { for (let life = waiting.shift(); life; life = waiting.shift()) {
    const { count, rows } = await compare(life);
    notes += count;
    if (rows.length) again.push(life);
  } };
  await Promise.all([work(), work(), work(), work()]);
  // These scenes count starts within seconds, which a busy computer shifts. What differs is played once more, alone.
  for (const life of again) {
    const { rows } = await compare(life);
    if (!rows.length) console.log(`${life.name}: differed once, the same when played alone`);
    found.push(...rows);
  }
} finally { rmSync(root, { recursive: true, force: true }); }
writeFileSync(out, JSON.stringify(found, null, 1));
if (record) writeFileSync(record, `{\n${lives.filter((life) => saved[life.name]).map((life) => `${JSON.stringify(life.name)}: ${JSON.stringify(saved[life.name])}`).join(',\n')}\n}\n`);
console.log(`${notes} observations, ${found.length} differ, ${Math.round(performance.now())} ms`);
const leaves = (value: unknown, at = ''): [string, string][] => (value && typeof value === 'object' ? Object.entries(value).flatMap(([key, item]) => leaves(item, `${at}.${key}`)) : [[at, calm(value) ?? '']]);
for (const row of found) {
  const [before, now] = [new Map(leaves(row.old)), new Map(leaves(row.now))];
  console.log(`\n${row.life} | ${row.note}`);
  for (const at of new Set([...before.keys(), ...now.keys()])) if (before.get(at) !== now.get(at)) console.log(`  ${at}\n    OLD ${before.get(at)?.slice(0, 500)}\n    NEW ${now.get(at)?.slice(0, 500)}`);
}
process.exitCode = found.length ? 1 : 0;
