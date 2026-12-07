import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { type JsonObject } from '@openchamber/account-core';
import { z } from 'zod';

const args = process.argv.slice(2);
const API = process.env.OPENCHAMBER_ACCOUNT_API_URL?.trim().replace(/\/+$/, '');
const RELAY = process.env.OPENCHAMBER_ACCOUNT_RELAY_URL?.trim().replace(/\/+$/, '');
const SITE = process.env.OPENCHAMBER_ACCOUNT_SITE_URL?.trim().replace(/\/+$/, '');
const COOKIE = '__Host-oc_session_stg';
const backendOption = args.indexOf('--backend');
const backendDir = backendOption < 0 ? undefined : args[backendOption + 1];
if (!API || !RELAY || !SITE || !backendDir || backendDir.startsWith('--')) {
  console.error('Usage: OPENCHAMBER_ACCOUNT_API_URL=<api> OPENCHAMBER_ACCOUNT_RELAY_URL=<relay> OPENCHAMBER_ACCOUNT_SITE_URL=<site> bun live-pages.ts --backend <apps/api>');
  process.exit(1);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(here, '../../../..');
const serverEntry = path.join(webDir, 'server/index.js');
const bundledOpenCode = path.resolve(webDir, '../electron/resources/opencode-server');

const started = Date.now();
const log = (...parts: unknown[]) => console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s]`, ...parts);
const check = (condition: boolean, message: string) => {
  if (!condition) throw new Error(`FAILED: ${message}`);
  log(`ok - ${message}`);
};
const settle = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const eventually = async <T>(probe: () => Promise<T | null | undefined | false>, message: string, timeoutMs = 60_000): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  let last: Error | null = null;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) {
        log(`ok - ${message}`);
        return value;
      }
    } catch (error) {
      last = error instanceof Error ? error : new Error(String(error));
    }
    await settle(1000);
  }
  throw new Error(`TIMED OUT: ${message}${last ? ` (${last.message})` : ''}`);
};

const hex = (text: string) => createHash('sha256').update(text).digest('hex');
const randomHex = (bytes: number) => randomBytes(bytes).toString('hex');
const d1 = (sql: string) => execFileSync('bunx', ['wrangler', 'd1', 'execute', 'openchamber-account-staging', '--remote', '--env', 'staging', '--json', '--command', sql], {
  cwd: backendDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
});

type Json = ReturnType<typeof JSON.parse>;
const parse = (text: string): Json => {
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 300) };
  }
};

const t = Math.floor(Date.now() / 1000);
const FIRST = { a: 'Alice', b: 'Bee' } as const;
type Name = keyof typeof FIRST;
const newAccount = (name: Name) => ({
  name,
  accountId: `acc_pglv${randomHex(11)}`,
  email: `pages-live-${name}-${randomHex(4)}@example.invalid`,
  session: randomHex(32),
  deviceId: `dev_pglv${randomHex(11)}`,
  token: `oc_app_${randomHex(32)}`,
});
const accounts = { a: newAccount('a'), b: newAccount('b') };
type Account = (typeof accounts)[Name];

const siteCall = (account: Account, method: string, route: string, body?: JsonObject) => {
  const headers = new Headers({ cookie: `${COOKIE}=${account.session}`, origin: SITE });
  if (body) headers.set('content-type', 'application/json');
  return fetch(`${API}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
};
const signal = (pid: number, name: NodeJS.Signals) => {
  try {
    process.kill(pid, name);
    return true;
  } catch {
    return false;
  }
};
const relayCall = async (token: string, route: string) => {
  const response = await fetch(`${RELAY}${route}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, redirect: 'error' });
  return { status: response.status, json: parse(await response.text()) };
};

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-pages-live-')));
const freePort = () => new Promise<number>((resolve, reject) => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1', () => {
    const address = z.object({ port: z.number() }).safeParse(probe.address());
    probe.close(() => resolve(address.success ? address.data.port : 0));
  });
  probe.on('error', reject);
});
const OFF_KINDS = ['profile', 'themes', 'magic-prompts', 'snippets', 'agents', 'commands', 'skills', 'plugins', 'skill-catalogs', 'opencode-config', 'mcp', 'memory', 'notes', 'todos', 'plans', 'secrets', 'ssh-keys'];
const running = new Set<ChildProcess>();

const descendants = (pid: number) => {
  const table = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number));
  const found: number[] = [];
  const queue = [pid];
  while (queue.length > 0) {
    const parent = queue.shift();
    for (const [child, ppid] of table) {
      if (ppid === parent && child !== undefined) {
        found.push(child);
        queue.push(child);
      }
    }
  }
  return found;
};

const makeServer = async (account: Account) => {
  const base = path.join(root, account.name);
  const dataDir = path.join(base, 'openchamber');
  const home = path.join(base, 'home');
  const project = path.join(base, 'project');
  const xdgConfig = path.join(base, 'xdg-config');
  await Promise.all([dataDir, home, project, path.join(xdgConfig, 'opencode'), path.join(dataDir, 'account-sync')].map((dir) => fs.mkdir(dir, { recursive: true })));
  await fs.writeFile(path.join(xdgConfig, 'opencode', 'opencode.json'), JSON.stringify({
    $schema: 'https://opencode.ai/config.json', model: 'opencode-go/deepseek-v4.1-flash', enabled_providers: ['opencode-go'],
  }));
  const profile = { id: account.accountId, email: account.email, emailVerified: true, pendingEmail: null, firstName: FIRST[account.name], lastName: null, avatarUrl: null, managed: null, createdAt: t };
  await fs.writeFile(path.join(dataDir, 'openchamber-account.json'), JSON.stringify({
    version: 1,
    accounts: [{ apiUrl: API, accountId: account.accountId, deviceId: account.deviceId, siteUrl: SITE, token: account.token, profile, avatar: null, installId: null, signedInAt: Date.now(), checkedAt: Date.now() }],
    pendingRevocations: [],
  }), { mode: 0o600 });
  await fs.writeFile(path.join(dataDir, 'account-sync', 'kinds.json'), JSON.stringify(Object.fromEntries(OFF_KINDS.map((kind) => [kind, false]))));
  await fs.writeFile(path.join(dataDir, 'settings.json'), JSON.stringify({
    privateRelay: { enabled: false, relayUrl: `${RELAY.replace('https:', 'wss:')}/ws` },
  }));
  let child: ChildProcess | null = null;
  let output = '';
  let port = 0;
  let toolToken: string | null = null;
  const server = {
    account, dataDir, project,
    async start(env: Record<string, string> = {}) {
      port = await freePort();
      output = '';
      toolToken = null;
      const current = spawn(process.execPath, [serverEntry, '--port', String(port)], {
        cwd: project,
        env: {
          PATH: `${path.join(os.homedir(), '.opencode/bin')}:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
          HOME: home, XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: path.join(base, 'xdg-data'),
          XDG_CACHE_HOME: path.join(base, 'xdg-cache'), XDG_STATE_HOME: path.join(base, 'xdg-state'), TMPDIR: os.tmpdir(),
          OPENCHAMBER_DATA_DIR: dataDir, OPENCHAMBER_RELAY_HOST: 'off', OPENCHAMBER_ACCOUNT_API_URL: API,
          OPENCHAMBER_ACCOUNT_RELAY_URL: RELAY,
          OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR: bundledOpenCode, ...env,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
      child = current;
      running.add(current);
      current.on('exit', () => running.delete(current));
      current.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
      current.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
      for (let attempt = 0; attempt < 480; attempt++) {
        const ready = await fetch(`http://127.0.0.1:${port}/api/session?directory=${encodeURIComponent(project)}`).then((response) => response.ok).catch(() => false);
        if (ready) return;
        if (current.exitCode !== null) break;
        await settle(250);
      }
      throw new Error(`Server ${account.name} did not start:\n${output.slice(-3000)}`);
    },
    async stop() {
      const current = child;
      if (!current?.pid || current.exitCode !== null) return;
      const children = descendants(current.pid);
      process.kill(-current.pid, 'SIGTERM');
      await new Promise<void>((resolve) => { if (current.exitCode !== null) resolve(); else current.once('exit', () => resolve()); });
      await settle(500);
      for (const pid of children) signal(pid, 'SIGTERM');
    },
    pids: () => (child?.pid ? [child.pid, ...descendants(child.pid)] : []),
    async api(method: string, route: string, body?: JsonObject) {
      const response = await fetch(`http://127.0.0.1:${port}${route}`, {
        method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, json: parse(await response.text()) };
    },
    async agentTool(sessionID: string, callID: string, input: JsonObject) {
      if (!toolToken && child?.pid) {
        for (const pid of descendants(child.pid)) {
          const env = (() => {
            try {
              const listening = /\n?n[^\n]*:(\d+)/.exec(execFileSync('lsof', ['-a', '-p', String(pid), '-iTCP', '-sTCP:LISTEN', '-Fn'], { encoding: 'utf8' }))?.[1];
              if (!listening) return '';
              return execFileSync(path.join(bundledOpenCode, 'opencode-process-probe'), ['worker', String(pid), listening], { encoding: 'buffer' }).toString('utf8').split('\0').join('\n');
            } catch {
              return '';
            }
          })();
          const match = /^OPENCHAMBER_AGENT_TOOL_TOKEN=(\S+)$/m.exec(env);
          if (match?.[1]) {
            toolToken = match[1];
            break;
          }
        }
      }
      if (!toolToken) throw new Error(`No agent tool token found under server ${account.name}`);
      const response = await fetch(`http://127.0.0.1:${port}/api/openchamber/agent-tool`, {
        method: 'POST',
        headers: { authorization: `Bearer ${toolToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ input, sessionID, callID, tool: 'openchamber_render' }),
      });
      return parse((await response.text()).trim());
    },
    output: () => output,
  };
  return server;
};
type Server = Awaited<ReturnType<typeof makeServer>>;

const keysOf = async (server: Server) => {
  const list = (await server.api('GET', '/api/openchamber-account/keys')).json;
  return (list.accounts ?? []).find((entry: Json) => entry.accountId === server.account.accountId) ?? null;
};
const keysRoute = (server: Server, suffix: string) => `/api/openchamber-account/accounts/${server.account.accountId}/keys${suffix}`;
const setUpStorage = async (server: Server) => {
  await eventually(async () => (await keysOf(server))?.keys === 'needs-setup', `${server.account.name.toUpperCase()} sees an account without encryption`);
  const kit = String((await server.api('POST', keysRoute(server, '/setup'))).json.kit);
  const confirmed = await server.api('POST', keysRoute(server, '/draft/confirm'), { check: kit.replace(/-/g, '').slice(-4) });
  check(confirmed.status === 200, `${server.account.name.toUpperCase()} publishes its storage setup`);
  return eventually(async () => {
    const keys = await keysOf(server);
    return keys?.keys === 'ready' && keys.safetyCode ? keys : null;
  }, `${server.account.name.toUpperCase()} is ready with a safety code`);
};

const groupRoute = (sessionId: string, callId: string, suffix = '') => `/api/openchamber/sessions/${sessionId}/share-pages/${callId}${suffix}`;
const newCallId = () => `call_live_${randomHex(8)}`;

const textsOf = (value: Json, found: string[] = []): string[] => {
  if (Array.isArray(value)) for (const entry of value) textsOf(entry, found);
  else {
    const fields = z.record(z.string(), z.unknown()).safeParse(value);
    for (const [key, entry] of Object.entries(fields.success ? fields.data : {})) {
      const text = z.string().safeParse(entry);
      if (key === 'text' && text.success) found.push(text.data);
      else textsOf(entry, found);
    }
  }
  return found;
};

const all = { a: await makeServer(accounts.a), b: await makeServer(accounts.b) };
const { a, b } = all;
let provisioned = false;

try {
  d1(Object.values(accounts).flatMap((account) => [
    `INSERT INTO accounts (id, workos_user_id, email, email_verified, first_name, created_at, updated_at) VALUES ('${account.accountId}', 'user_pglv_${randomHex(8)}', '${account.email}', 1, '${FIRST[account.name]}', ${t}, ${t})`,
    `INSERT INTO account_sessions (token_hash, account_id, created_at, authenticated_at, expires_at, last_seen_at) VALUES ('${hex(account.session)}', '${account.accountId}', ${t}, ${t}, ${t + 4 * 3600}, ${t})`,
    `INSERT INTO devices (id, owner_account_id, enrolled_by_account_id, name, kind, created_at) VALUES ('${account.deviceId}', '${account.accountId}', '${account.accountId}', 'Live ${account.name.toUpperCase()}', 'desktop', ${t})`,
    `INSERT INTO device_tokens (token_hash, device_id, created_at) VALUES ('${hex(account.token)}', '${account.deviceId}', ${t})`,
  ]).join('; '));
  provisioned = true;
  log('provisioned', Object.values(accounts).map((account) => `${account.name}=${account.accountId}`).join(' '));

  await Promise.all([a.start(), b.start()]);
  await Promise.all([setUpStorage(a), setUpStorage(b)]);

  const sessionRes = await a.api('POST', `/api/session?directory=${encodeURIComponent(a.project)}`, {});
  const sessionId = String(sessionRes.json.data?.id ?? sessionRes.json.id ?? '');
  check(sessionRes.status === 200 && sessionId.startsWith('ses'), `A has an OpenCode session (${sessionRes.status} ${JSON.stringify(sessionRes.json).slice(0, 300)})`);
  const sessionTexts = async () => textsOf((await a.api('GET', `/api/session/${sessionId}/message?directory=${encodeURIComponent(a.project)}`)).json);
  const answerArrives = (needles: string[], message: string) => eventually(async () => (
    (await sessionTexts()).find((text) => text.includes('<openchamber-share-answer') && needles.every((needle) => text.includes(needle))) ?? null
  ), message, 180_000);

  const bee = `Bee <${accounts.b.email}>`;
  const render = (callId: string, input: JsonObject) => a.agentTool(sessionId, callId, { action: 'render.page', ...input });
  const postDocument = (callId: string, html: string, title: string) => a.api('POST', groupRoute(sessionId, callId, '/document'), { html, title, source: { format: 'html', text: html, summary: null } });
  const title = 'Pick a colour';
  const html = '<p>Blue or green?</p>';
  const refusedCall = newCallId();
  const refused = await render(refusedCall, { title, html, share: { recipients: [bee] } });
  check(refused.ok === false && String(refused.error?.message).includes('link with a PIN'), 'a throwaway account cannot send to another account');
  check((await a.api('GET', groupRoute(sessionId, refusedCall))).status === 404, 'no card exists for the refused share');
  const accountInbox = await relayCall(accounts.b.token, '/a/inbox');
  check((accountInbox.status === 200 && accountInbox.json.shares?.length === 0) || accountInbox.status === 403, 'nothing reached the account inbox');

  const linkCall = newCallId();
  const linkShare = { recipients: ['Bee'], summary: title };
  check((await render(linkCall, { title, html, share: linkShare })).ok === true, 'the agent can share by PIN link');
  const posted = await postDocument(linkCall, html, title);
  const { link, pin, status } = posted.json.recipients?.[0] ?? {};
  check(posted.status === 200 && status === 'open' && Boolean(link && pin), 'the card has a link and PIN');
  const registered = await b.api('POST', '/api/openchamber/received-pages', { url: link });
  check(registered.status === 200 && registered.json.opened === false, 'the recipient registers the link without opening it');
  const received = `/api/openchamber/received-pages/${registered.json.receivedId}`;
  const opened = await b.api('POST', `${received}/open`, { pin });
  check(opened.status === 200 && opened.json.opened === true, 'the PIN opens the page');
  check((await b.api('GET', `${received}/document`)).json.html === html, 'the recipient decrypts the document');
  const answered = await b.api('POST', `${received}/answer`, { summary: 'Blue', data: { colour: 'blue-7731' } });
  check(answered.status === 200 && answered.json.status === 'answered', 'the recipient answers');
  await answerArrives(['verified="false"', 'blue-7731'], 'the answer reaches the original session');

  await a.stop();
  await a.start({ OPENCHAMBER_ENTERPRISE_MODE: '1' });
  const waiting = await a.api('GET', '/api/openchamber/share-pages/waiting');
  check(waiting.status === 403 && waiting.json.code === 'enterprise_mode', 'enterprise mode without a pinned relay refuses sharing');
  log('ALL CHECKS PASSED');
} catch (error) {
  for (const server of Object.values(all)) {
    const tail = server.output().split('\n').filter((line) => /share|page|account|keys|error/i.test(line)).slice(-25).join('\n');
    if (tail) console.error(`--- ${server.account.name} log ---\n${tail}`);
  }
  throw error;
} finally {
  for (const server of Object.values(all)) await server.stop().catch(() => undefined);
  for (const child of running) {
    if (child.pid && child.exitCode === null) {
      signal(-child.pid, 'SIGKILL');
    }
  }
  if (provisioned) {
    for (const account of Object.values(accounts)) {
      try {
        d1(`UPDATE account_sessions SET authenticated_at = ${Math.floor(Date.now() / 1000)} WHERE token_hash = '${hex(account.session)}'`);
        const deleted = await siteCall(account, 'DELETE', '/v1/account', { confirmEmail: account.email });
        log(`account ${account.name} deleted:`, deleted.status);
      } catch (error) {
        console.error(`could not delete account ${account.name} (${account.accountId}):`, error instanceof Error ? error.message : error);
      }
    }
  }
  await fs.rm(root, { recursive: true, force: true });
  log(`done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}
