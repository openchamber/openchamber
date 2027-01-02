// Two servers at once on one profile, as the open app and `openchamber serve` beside it: plays scenes on the old
// server and on a Blood build with the real OpenCode and compares what people would notice.
//   bun twins.ts <old checkout|-> <package with bin/openchamber | server binary | -> <out.json> [--only <regexp>] [--log]
// `-` leaves a side out. Each scene gets a fresh home that is removed afterwards. Run it under `unshare -rn`, see README.
import { spawn, type Subprocess } from 'bun';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { scenes as base } from './twins-scenes.ts';
import { stores } from './twins-stores.ts';
import { workflows } from './twins-workflows.ts';
import { left } from './twins-left.ts';
import { heirs } from './twins-heirs.ts';
const scenes = [...base, ...stores, ...workflows, ...left, ...heirs];

process.umask(0o077);
const [checkout = '', blood = '', out = '', ...rest] = process.argv.slice(2);
if (!out) throw new Error('Usage: twins.ts <old checkout|-> <blood package or binary|-> <out.json> [--only <regexp>] [--log]');
const only = new RegExp(rest.includes('--only') ? rest[rest.indexOf('--only') + 1]! : '.');
const loud = rest.includes('--log');
const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v4/sysroot/usr/lib/x86_64-linux-gnu');
const parent = path.join(homedir(), '.cache/openchamber-twins');
mkdirSync(parent, { recursive: true });
export const PASSWORD = 'invented-password-for-two-servers';

const freePort = () => new Promise<number>((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => { const at = probe.address(); probe.close(() => done(typeof at === 'object' && at ? at.port : 0)); });
});
export type Answer = { status: number; body: any };
export type Twin = {
  url: string; port: number; pid: number; child: Subprocess; cookie: string; log: () => string; exit: () => number | null;
  ask: (method: string, at: string, body?: unknown) => Promise<Answer>;
  ready: (seconds?: number) => Promise<boolean>;
  events: () => Promise<{ seen: any[]; close: () => void }>;
};
export type Scene = { name: string; seed?: (place: Place) => void; play: (place: Place, note: (label: string, value: unknown) => void) => Promise<void> };
export class Place {
  root = mkdtempSync(path.join(parent, 'twins-'));
  home = path.join(this.root, 'home');
  data = path.join(this.home, '.config/openchamber');
  project = path.join(this.root, 'project');
  projectId = `path_${Buffer.from(this.project).toString('base64url')}`;
  twins: Twin[] = [];
  model = { asked: [] as any[], hold: 0, server: null as ReturnType<typeof Bun.serve> | null };
  constructor(readonly kind: 'old' | 'blood') {
    for (const dir of [this.data, this.project]) mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(this.project, 'a.txt'), 'one\n');
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=lab', '-c', 'user.email=lab@example.invalid', ...args], { cwd: this.project, env: { PATH: '/usr/bin:/bin', HOME: this.home, GIT_CONFIG_NOSYSTEM: '1' } });
    git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'first');
    // Both servers run the same bundled OpenCode 2.7.0 (node serve.mjs), which renames its process.
    writeFileSync(path.join(this.data, 'settings.json'), JSON.stringify({ projects: [{ id: this.projectId, path: this.project, label: 'Lab', addedAt: 1700000000000 }], activeProjectId: this.projectId, lastDirectory: this.project }));
    this.openModel();
  }
  // A model provider on this machine, so a turn really runs and can be held open.
  openModel() {
    const model = this.model;
    model.server = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 255, async fetch(request) {
      const body = await request.json().catch(() => ({})) as any;
      model.asked.push(body);
      const wait = model.hold;
      const text = 'Lab answer';
      const chunk = (delta: unknown, finish: string | null = null) => `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'lab', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      const enc = new TextEncoder();
      return new Response(new ReadableStream({ async start(out) {
        out.enqueue(enc.encode(chunk({ role: 'assistant', content: text })));
        await Bun.sleep(wait);
        try {
          out.enqueue(enc.encode(chunk({}, 'stop')));
          out.enqueue(enc.encode(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'lab', choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\ndata: [DONE]\n\n`));
          out.close();
        } catch { /* the reader left */ }
      } }), { headers: { 'content-type': 'text/event-stream' } });
    } });
    const config = path.join(this.home, '.config/opencode');
    mkdirSync(config, { recursive: true });
    writeFileSync(path.join(config, 'opencode.json'), JSON.stringify({ model: 'lab/lab', provider: { lab: { npm: '@ai-sdk/openai-compatible', name: 'Lab', options: { baseURL: `http://127.0.0.1:${model.server.port}/v1`, apiKey: 'lab' }, models: { lab: { name: 'Lab' } } } } }));
  }
  env(): Record<string, string> {
    const opencodeBin = path.join(homedir(), '.opencode/bin');
    return { PATH: `${opencodeBin}:/usr/local/bin:/usr/bin:/bin`, HOME: this.home, LANG: 'C.UTF-8', SHELL: '/bin/sh', OPENCHAMBER_SKIP_ONBOARDING: '1',
      OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1' };
  }
  async start(options: { port?: number; env?: Record<string, string>; patience?: number } = {}): Promise<Twin> {
    const port = options.port ?? await freePort();
    const env = { ...this.env(), ...options.env };
    if (this.kind === 'blood' && checkout !== '-') env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR = path.join(realpathSync(checkout), 'packages/web/build/opencode-server');
    let command: string[];
    const packaged = this.kind === 'blood' && statSync(blood).isDirectory();
    if (this.kind === 'old') {
      const web = path.join(realpathSync(checkout), 'packages/web');
      command = ['/usr/bin/node', [path.join(web, 'build/bin/cli.js'), path.join(web, 'bin/cli.js')].find(existsSync)!, 'serve', '--foreground', '--host', '127.0.0.1', '--port', String(port)];
      env.OPENCHAMBER_UI_PASSWORD = PASSWORD;
    } else if (packaged) {
      command = [path.join(realpathSync(blood), 'bin/openchamber'), 'serve', '--foreground', '--host', '127.0.0.1', '--port', String(port)];
      env.OPENCHAMBER_UI_PASSWORD = PASSWORD;
    } else {
      const libexec = path.dirname(realpathSync(blood));
      const place = path.join(this.root, 'package');
      if (!existsSync(place)) {
        cpSync(libexec, path.join(place, 'libexec'), { recursive: true });
        mkdirSync(path.join(place, 'dist'));
        writeFileSync(path.join(place, 'dist/index.html'), '<!doctype html><title>twins</title>');
      }
      command = [path.join(place, 'libexec', path.basename(blood)), '--port', String(port)];
      Object.assign(env, { LD_LIBRARY_PATH: `${place}/libexec/lib:${kit}`, OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1', OPENCHAMBER_LOCAL_DICTATION: 'native',
        OPENCHAMBER_LOCAL_DIRECTORY: this.project, OPENCHAMBER_LOCAL_TOKEN: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),
        OPENCHAMBER_LOCAL_DIST: `${place}/dist`, OPENCHAMBER_LOCAL_OPENCODE_DISCOVER: '1', OPENCHAMBER_LOCAL_UI_PASSWORD: PASSWORD });
    }
    const file = path.join(this.root, `server-${this.twins.length}.log`);
    writeFileSync(file, '');
    const child = spawn(command, { cwd: this.project, env, stdout: Bun.file(file), stderr: Bun.file(`${file}.err`), stdin: 'ignore' });
    const url = `http://127.0.0.1:${port}`;
    const headers = { origin: url, 'sec-fetch-site': 'same-origin' };
    const log = () => readFileSync(file, 'utf8') + (existsSync(`${file}.err`) ? readFileSync(`${file}.err`, 'utf8') : '');
    const twin: Twin = {
      url, port, pid: child.pid, child, cookie: '', log, exit: () => child.exitCode,
      ask: async (method, at, body) => {
        try {
          const answer = await fetch(url + at, { method, headers: { ...headers, cookie: twin.cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
          const text = await answer.text();
          let value: unknown = text;
          try { value = JSON.parse(text); } catch { /* not JSON */ }
          return { status: answer.status, body: value };
        } catch (error) { return { status: 0, body: String(error) }; }
      },
      ready: async (seconds = 40) => {
        for (let i = 0; i < seconds * 5; i += 1) {
          const { body } = await twin.ask('GET', '/health');
          if (body?.isOpenCodeReady === true || body?.openCodeRunning === true && body?.isOpenCodeReady !== false) return true;
          if (child.exitCode !== null) return false;
          await Bun.sleep(200);
        }
        return false;
      },
      events: async () => {
        const stop = new AbortController();
        const seen: any[] = [];
        const stream = await fetch(`${url}/api/global/event`, { headers: { ...headers, cookie: twin.cookie, accept: 'text/event-stream' }, signal: stop.signal });
        void (async () => {
          let rest = '';
          const decoder = new TextDecoder();
          try {
            for await (const part of stream.body as unknown as AsyncIterable<Uint8Array>) {
              rest += decoder.decode(part, { stream: true });
              const blocks = rest.split('\n\n');
              rest = blocks.pop() ?? '';
              for (const block of blocks) {
                const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('');
                try { const event = JSON.parse(data); seen.push(event.payload ?? event); } catch { /* a comment */ }
              }
            }
          } catch { /* closed */ }
        })();
        return { seen, close: () => stop.abort() };
      },
    };
    this.twins.push(twin);
    for (let i = 0; i < (options.patience ?? 300); i += 1) {
      if (child.exitCode !== null) return twin;
      const login = await fetch(`${url}/auth/session`, { method: 'POST', body: JSON.stringify({ password: PASSWORD }), headers: { ...headers, 'content-type': 'application/json' } }).catch(() => null);
      if (login?.ok) { twin.cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; '); return twin; }
      await Bun.sleep(100);
    }
    return twin;
  }
  async stop(twin: Twin, signal: 'SIGTERM' | 'SIGKILL' | 'SIGINT' = 'SIGTERM') {
    if (twin.child.exitCode === null) twin.child.kill(signal);
    const late = setTimeout(() => twin.child.kill('SIGKILL'), 20_000);
    await twin.child.exited;
    clearTimeout(late);
    return twin.child.exitCode;
  }
  json(name: string): any { try { return JSON.parse(readFileSync(path.join(this.data, name), 'utf8')); } catch { return null; } }
  file(name: string, value: unknown) { mkdirSync(path.dirname(path.join(this.data, name)), { recursive: true }); writeFileSync(path.join(this.data, name), typeof value === 'string' ? value : JSON.stringify(value), { mode: 0o600 }); }
  // Programs of this place that still run: every one of them has the home of the scene in its environment.
  programs() {
    return readdirSync('/proc').filter((name) => /^\d+$/.test(name)).filter((pid) => {
      try { return readFileSync(`/proc/${pid}/environ`, 'utf8').includes(this.root); } catch { return false; }
    }).map(Number);
  }
  // OpenCode 2.7.0 renames itself to OpenCode, so its command line is a single word. Count both names.
  opencodes() {
    return readdirSync('/proc').filter((name) => /^\d+$/.test(name)).filter((pid) => {
      try {
        if (!readFileSync(`/proc/${pid}/environ`, 'utf8').includes(this.root)) return false;
        const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ').trim();
        if (/^\/usr\/bin\/node .*cli\.js/.test(cmd) || /\/libexec\/server( |$)/.test(cmd)) return false;
        return /^OpenCode( |$)/.test(cmd) || /(^|\/)opencode( |$)/i.test(cmd);
      } catch { return false; }
    }).length;
  }
  async clean() {
    for (const twin of this.twins) if (twin.child.exitCode === null) await this.stop(twin);
    await Bun.sleep(300);
    const left = this.programs().map((pid) => { try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').slice(0, 3).join(' '); } catch { return ''; } }).filter(Boolean);
    for (const pid of this.programs()) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
    void this.model.server?.stop(true);
    if (!process.env.TWINS_KEEP) rmSync(this.root, { recursive: true, force: true });
    return left.length;
  }
}
export const until = async (done: () => Promise<unknown> | unknown, seconds = 20) => {
  for (let i = 0; i < seconds * 5; i += 1) { if (await done()) return true; await Bun.sleep(200); }
  return false;
};

if (import.meta.main) {
  const found: Record<string, Record<string, unknown>> = {};
  let different = 0;
  for (const scene of scenes.filter((one) => only.test(one.name))) {
    const sides: Record<string, unknown> = {};
    for (const kind of ['old', 'blood'] as const) {
      if ((kind === 'old' ? checkout : blood) === '-') continue;
      const place = new Place(kind);
      const notes: [string, unknown][] = [];
      const began = Date.now();
      try {
        scene.seed?.(place);
        await scene.play(place, (label, value) => { notes.push([label, value]); if (loud) console.log(`${kind} ${scene.name}: ${label} ${JSON.stringify(value)}`); });
      } catch (error) { notes.push(['broke', String(error)]); }
      if (loud) for (const [at, twin] of place.twins.entries()) console.log(`--- ${kind} server ${at}\n${twin.log().slice(-3000)}`);
      notes.push(['programs left', await place.clean()]);
      sides[kind] = Object.fromEntries(notes);
      console.error(`${kind} ${scene.name} ${((Date.now() - began) / 1000).toFixed(1)} s`);
    }
    found[scene.name] = sides;
    if (sides.old && sides.blood) {
      const [a, b] = [sides.old as Record<string, unknown>, sides.blood as Record<string, unknown>];
      for (const label of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (JSON.stringify(a[label]) === JSON.stringify(b[label])) continue;
        different += 1;
        console.log(`${scene.name}: ${label}\n  old   ${JSON.stringify(a[label])}\n  blood ${JSON.stringify(b[label])}`);
      }
    }
  }
  writeFileSync(out, JSON.stringify(found, null, 1));
  console.log(`${Object.keys(found).length} scenes, ${different} differences`);
  process.exit(different ? 1 : 0);
}
