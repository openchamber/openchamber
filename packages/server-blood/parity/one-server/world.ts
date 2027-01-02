// What one server needs around it for a whole working day: a model that does what a prompt says, a relay,
// a door to the second computer, a speech server, an npm registry. Lives through every restart of the servers.
//   bun world.ts <folder>      writes <folder>/world.json
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { startDoor, startRelay } from '../machines/world.ts';

const root = path.resolve(process.argv[2] ?? '.');
const log = (file: string, row: object) => appendFileSync(path.join(root, file), `${JSON.stringify({ at: Date.now(), ...row })}\n`);

// --- the model -------------------------------------------------------------------------------------------
// A prompt carries a program, @@base64url({id, steps})@@. A step is a tool call or text said in timed pieces.
type Step = { tool?: string; args?: object; code?: string; sh?: string; say?: string; parts?: number; ms?: number; hold?: string };
type Program = { id: string; steps: Step[] };
type Message = { role: string; content: unknown; tool_calls?: unknown[] };
const textOf = (content: unknown): string => typeof content === 'string' ? content : JSON.stringify(content ?? '');
const programIn = (text: string): Program | null => {
  const found = /@@([A-Za-z0-9_-]+)@@/.exec(text);
  try { return found ? JSON.parse(Buffer.from(found[1] ?? '', 'base64url').toString('utf8')) : null; } catch { return null; }
};
const held = new Map<string, () => void>();
let toolsSeen = '';
const model = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, async fetch(request) {
  const url = new URL(request.url);
  if (url.pathname.endsWith('/audio/speech')) { await request.text(); log('speech.jsonl', {}); return new Response(new Uint8Array(24_000).fill(7), { headers: { 'content-type': 'audio/mpeg' } }); }
  if (!url.pathname.endsWith('/chat/completions')) return Response.json({ object: 'list', data: [{ id: 'local', object: 'model' }] });
  const body = await request.json() as { messages: Message[]; tools?: { function: { name: string } }[] };
  const names = (body.tools ?? []).map((one) => one.function.name);
  if (names.length && names.join() !== toolsSeen) { toolsSeen = names.join(); writeFileSync(path.join(root, 'tools.json'), JSON.stringify(body.tools, null, 1)); writeFileSync(path.join(root, 'last-messages.json'), JSON.stringify(body.messages, null, 1)); }
  let program: Program | null = null, from = -1;
  for (let i = body.messages.length - 1; i >= 0 && !program; i -= 1) if (body.messages[i]?.role === 'user') { program = programIn(textOf(body.messages[i]?.content)); from = i; }
  const after = program ? body.messages.slice(from + 1) : [];
  const calls = after.filter((one) => one.role === 'assistant' && one.tool_calls?.length).length;
  const said = program !== null && after.some((one) => one.role === 'assistant' && textOf(one.content).includes(`${program?.id}.end`));
  const step: Step = !names.length ? { say: 'Lab' } : !program || said || calls >= program.steps.length ? { say: 'Noted.' } : program.steps[calls] ?? { say: 'Noted.' };
  const id = names.length ? program?.id ?? 'none' : 'title';
  log('model.jsonl', { id, step: said || (program && calls >= program.steps.length) ? 'after' : calls, tools: names.length, last: body.messages.at(-1)?.role, size: body.messages.length });
  let gone = false;
  const pieces = new TextEncoder();
  return new Response(new ReadableStream({
    cancel() { gone = true; },
    async start(out) {
      const send = (delta: object, finish: string | null = null, usage?: object) => { if (!gone) try { out.enqueue(pieces.encode(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'local', choices: [{ index: 0, delta, finish_reason: finish }], usage })}\n\n`)); } catch { gone = true; } };
      const own = program && !said && names.length && calls < program.steps.length;
      if (step.say === undefined) {
        const [name, args] = step.sh !== undefined ? [names.find((one) => one === 'shell' || one === 'bash') ?? 'shell', { command: step.sh, description: 'Lab command' }]
          : step.code !== undefined ? ['execute', { code: step.code }]
            // A tool the server offers straight or through scripts, as it chooses.
            : names.includes(step.tool ?? '') ? [step.tool, step.args ?? {}] : ['execute', { code: `return await tools.${step.tool}(${JSON.stringify(step.args ?? {})})` }];
        send({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${crypto.randomUUID().slice(0, 12)}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
        send({}, 'tool_calls', { prompt_tokens: 900, completion_tokens: 40, total_tokens: 940 });
      } else {
        send({ role: 'assistant', content: `${step.say} ` });
        if (own) for (let k = 0; k < (step.parts ?? 4) && !gone; k += 1) { await Bun.sleep(step.ms ?? 120); send({ content: `<${id}.${k}.${Date.now()}> ` }); }
        if (own && step.hold) await new Promise<void>((done) => held.set(step.hold ?? '', done));
        if (own) send({ content: `${id}.end` });
        send({}, 'stop', { prompt_tokens: 1000, completion_tokens: 60, total_tokens: 1060 });
      }
      if (!gone) { out.enqueue(pieces.encode('data: [DONE]\n\n')); out.close(); }
    },
  }), { headers: { 'content-type': 'text/event-stream' } });
} });

// --- the registry ----------------------------------------------------------------------------------------
// registry/<name>.json are the real packuments, registry/files the archives. offer.json names the newest version.
const registry = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(request) {
  const at = decodeURIComponent(new URL(request.url).pathname).slice(1);
  log('registry.jsonl', { method: request.method, path: at });
  if (at.startsWith('files/')) { const file = Bun.file(path.join(root, 'registry', at)); return new Response(file); }
  const name = at.replace(/\/latest$/, '');
  const file = path.join(root, 'registry', `${name.replace('/', '__')}.json`);
  if (at.startsWith('v1') || !existsSync(file)) return Response.json({ error: 'Not found' }, { status: 404 });
  const pack = JSON.parse(readFileSync(file, 'utf8')) as { versions: Record<string, { dist: { tarball: string; integrity?: string; shasum?: string } }>; 'dist-tags': Record<string, string> };
  for (const one of Object.values(pack.versions)) one.dist.tarball = `http://127.0.0.1:${registry.port}/files/${one.dist.tarball.split('/').at(-1)}`;
  return Response.json(at.endsWith('/latest') ? pack.versions[pack['dist-tags'].latest ?? ''] : pack);
} });

// --- a Git server with LFS ----------------------------------------------------------------------------------
const gitServer = Bun.serve({ hostname: '127.0.0.1', port: 0, maxRequestBodySize: 1 << 30, async fetch(request) {
  const url = new URL(request.url), lfs = url.pathname.indexOf('/info/lfs/');
  if (lfs >= 0) {
    const store = path.join(root, 'lfs'), rest = url.pathname.slice(lfs + 10), base = `http://127.0.0.1:${gitServer.port}${url.pathname.slice(0, lfs)}/info/lfs/`;
    if (rest === 'objects/batch') {
      const ask = await request.json() as { operation: string; objects: { oid: string; size: number }[] };
      log('lfs.jsonl', { operation: ask.operation, objects: ask.objects.length });
      return Response.json({ transfer: 'basic', objects: ask.objects.map((one) => { const have = existsSync(path.join(store, one.oid)); return ask.operation === 'upload' ? have ? one : { ...one, actions: { upload: { href: `${base}object/${one.oid}` } } } : have ? { ...one, actions: { download: { href: `${base}object/${one.oid}` } } } : { ...one, error: { code: 404, message: 'Not found' } }; }) }, { headers: { 'content-type': 'application/vnd.git-lfs+json' } });
    }
    const oid = /^object\/([0-9a-f]{64})$/.exec(rest)?.[1];
    if (!oid) return Response.json({ message: 'Not found' }, { status: 404 });
    if (request.method === 'PUT') { await Bun.write(path.join(store, oid), await request.arrayBuffer()); log('lfs.jsonl', { stored: oid.slice(0, 12) }); return new Response(null); }
    return new Response(Bun.file(path.join(store, oid)));
  }
  const body = request.method === 'POST' ? request.headers.get('content-encoding') === 'gzip' ? Bun.gunzipSync(new Uint8Array(await request.arrayBuffer())) : new Uint8Array(await request.arrayBuffer()) : new Uint8Array();
  const child = Bun.spawn(['git', 'http-backend'], { stdin: body, stdout: 'pipe', stderr: 'ignore', env: { PATH: '/usr/bin:/bin', HOME: root, GIT_PROJECT_ROOT: path.join(root, 'work'), GIT_HTTP_EXPORT_ALL: '1', REMOTE_USER: 'lab', PATH_INFO: url.pathname, QUERY_STRING: url.search.slice(1), REQUEST_METHOD: request.method, CONTENT_TYPE: request.headers.get('content-type') ?? '', CONTENT_LENGTH: String(body.length), GIT_PROTOCOL: request.headers.get('git-protocol') ?? '' } });
  const out = Buffer.from(await new Response(child.stdout).arrayBuffer()), cut = out.indexOf('\r\n\r\n'), headers = new Headers();
  let status = 200;
  for (const row of out.subarray(0, cut).toString().split('\r\n')) { const [name = '', value = ''] = row.split(/: (.*)/s); if (name === 'Status') status = Number(value.slice(0, 3)); else if (name) headers.set(name, value); }
  return new Response(out.subarray(cut + 4), { status, headers });
} });

// --- a site on the second computer ------------------------------------------------------------------------
const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(request, server) {
  if (server.upgrade(request)) return undefined;
  return new Response(`site ${new URL(request.url).pathname}`, { headers: { 'x-site': 'lab' } });
}, websocket: { message(socket, text) { socket.send(`echo ${text}`); } } });

const relay = await startRelay();
let far = 1;
const door = await startDoor(() => far);

// --- control ---------------------------------------------------------------------------------------------
const control = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, async fetch(request) {
  const url = new URL(request.url);
  const input = request.method === 'POST' ? await request.json() as Record<string, unknown> : {};
  log('control.jsonl', { path: url.pathname, input });
  if (url.pathname === '/exec') {
    // Servers that a command leaves running belong to this process, not to the script that asked.
    const child = Bun.spawn(input.args as string[], { cwd: input.cwd as string, env: input.env as Record<string, string>, stdin: 'ignore', stdout: Bun.file(path.join(root, 'exec.out')), stderr: Bun.file(path.join(root, 'exec.err')) });
    const code = await Promise.race([child.exited, Bun.sleep(Number(input.wait ?? 180_000)).then(() => -1)]);
    return Response.json({ code, out: readFileSync(path.join(root, 'exec.out'), 'utf8'), err: readFileSync(path.join(root, 'exec.err'), 'utf8') });
  }
  if (url.pathname === '/relay') { if (input.up) relay.up(); else relay.down(); return Response.json({ ok: true }); }
  if (url.pathname === '/door') { if (input.port) far = Number(input.port); if (input.mode) door.set(input.mode as 'open' | 'closed' | 'silent'); return Response.json({ ok: true }); }
  if (url.pathname === '/release') { const name = String(input.hold); held.get(name)?.(); return Response.json({ held: held.delete(name) }); }
  if (url.pathname === '/held') return Response.json([...held.keys()]);
  if (url.pathname === '/relay-state') return Response.json({ hosts: relay.hosts(), clients: relay.clients() });
  return Response.json({ error: 'unknown' }, { status: 404 });
} });
setInterval(() => { door.log.length = 0; relay.log.length = 0; }, 60_000);
writeFileSync(path.join(root, 'world.json'), JSON.stringify({ model: model.port, registry: registry.port, relay: relay.url, door: door.port, site: site.port, git: gitServer.port, control: control.port, pid: process.pid, key: createHash('sha256').update(root).digest('hex').slice(0, 8) }));
console.log('ready');
