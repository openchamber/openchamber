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
const FIRST = { a: 'Alice', b: 'Bee', c: 'Carl' } as const;
type Name = keyof typeof FIRST;
const newAccount = (name: Name) => ({
  name,
  accountId: `acc_pglv${randomHex(11)}`,
  email: `pages-live-${name}-${randomHex(4)}@example.invalid`,
  session: randomHex(32),
  deviceId: `dev_pglv${randomHex(11)}`,
  token: `oc_app_${randomHex(32)}`,
});
const accounts = { a: newAccount('a'), b: newAccount('b'), c: newAccount('c') };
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

const all = { a: await makeServer(accounts.a), b: await makeServer(accounts.b), c: await makeServer(accounts.c) };
const { a, b, c } = all;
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

  log('== three servers, each with its own storage');
  await Promise.all([a.start(), b.start(), c.start()]);
  log('servers up');
  const [, bKeys] = await Promise.all([setUpStorage(a), setUpStorage(b), setUpStorage(c)]);
  const aKeys = await keysOf(a);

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
  const receivedOnB = async (title: string) => ((await b.api('GET', '/api/openchamber/received-pages')).json.pages ?? []).find((page: Json) => page.title === title) ?? null;
  const groupFile = async (callId: string) => {
    for (const file of await fs.readdir(path.join(a.dataDir, 'share-pages'))) {
      if (!/^sp_.*\.json$/.test(file)) continue;
      const group = JSON.parse(await fs.readFile(path.join(a.dataDir, 'share-pages', file), 'utf8'));
      if (group.callId === callId) return group;
    }
    return null;
  };

  log('== flow 1: a questionnaire to a first contact');
  const call1 = newCallId();
  const html1 = '<!doctype html><html><head><title>Pick a colour</title></head><body><h1>Pick a colour</h1><p>Blue or green?</p></body></html>';
  const rendered1 = await render(call1, { title: 'Pick a colour', html: html1, share: { recipients: [bee], summary: 'Pick a colour' } });
  check(rendered1.ok === true && JSON.stringify(rendered1.data?.shared?.recipients) === JSON.stringify([{ label: 'Bee', status: 'preparing' }]), `the render call starts preparing a share for Bee (${JSON.stringify(rendered1).slice(0, 300)})`);
  const posted1 = await postDocument(call1, html1, 'Pick a colour');
  check(posted1.status === 200, `A posts the document (${posted1.status} ${JSON.stringify(posted1.json).slice(0, 200)})`);
  const held = await eventually(async () => {
    const recipient = (await a.api('GET', groupRoute(sessionId, call1))).json.recipients?.[0];
    return recipient?.status === 'confirm' ? recipient : null;
  }, 'the first contact holds in confirm');
  check(held.delivery === 'account' && held.confirm?.reason === 'first-contact', 'the hold is a first contact on account delivery');
  check(held.confirm.safetyCode === bKeys.safetyCode && held.confirm.root === bKeys.safetyRoot, `the shown safety code is B's own (${held.confirm.safetyCode})`);
  check(held.confirm.accountId === accounts.b.accountId, 'the hold names B\'s account');
  check((await groupFile(call1))?.recipients[0].account.shareId === null, 'nothing was sealed before the choice');
  const chosen = await a.api('POST', groupRoute(sessionId, call1, '/recipients/r1/contact'), { action: 'send-anyway', accountId: held.confirm.accountId, root: held.confirm.root });
  check(chosen.status === 200 && chosen.json.recipients?.[0]?.status === 'open', `send-anyway uploads at once (${chosen.status} ${chosen.json.recipients?.[0]?.status} ${chosen.json.recipients?.[0]?.error ?? chosen.json.error ?? ''})`);
  check(chosen.json.recipients[0].contact === 'unconfirmed' && chosen.json.recipients[0].link === null && chosen.json.recipients[0].pin === null, 'the recipient is unconfirmed, with no link or PIN');
  const page1 = await eventually(() => receivedOnB('Pick a colour'), 'B receives the page in its account', 120_000);
  check(page1.via === 'account' && page1.status === 'open', 'B\'s page came through the account and is open');
  check(page1.sender?.label === 'Alice' && page1.sender.contact === 'unconfirmed', `the sender shows as Alice, unconfirmed (${JSON.stringify(page1.sender)})`);
  check(page1.sender.safetyCode === aKeys.safetyCode && page1.sender.root === aKeys.safetyRoot && page1.sender.accountId === accounts.a.accountId, 'B shows A\'s own safety code');
  const doc1 = await b.api('GET', `/api/openchamber/received-pages/${page1.receivedId}/document`);
  check(doc1.status === 200 && String(doc1.json.html).includes('Blue or green?'), 'B decrypts the document');
  const shareId1 = String((await groupFile(call1))?.recipients[0].account.shareId);
  await c.api('POST', '/api/openchamber-account/keys/refresh');
  await settle(3000);
  check(((await c.api('GET', '/api/openchamber/received-pages')).json.pages ?? []).length === 0, 'C\'s server lists no page');
  const outsider = await relayCall(accounts.c.token, `/a/${encodeURIComponent(shareId1)}`);
  check(outsider.status === 404, `C's device token gets 404 for the share on the relay (${outsider.status})`);
  const cInbox = await relayCall(accounts.c.token, '/a/inbox');
  check(cInbox.status === 200 && (cInbox.json.shares ?? []).length === 0, 'C\'s relay inbox is empty');
  const answered1 = await b.api('POST', `/api/openchamber/received-pages/${page1.receivedId}/answer`, { summary: 'Blue', data: { colour: 'blue-7731' } });
  check(answered1.status === 200 && answered1.json.status === 'answered', `B answers (${answered1.status} ${JSON.stringify(answered1.json).slice(0, 200)})`);
  const message1 = await answerArrives(['verified="true"', 'contact="unconfirmed"', 'delivery="account"', 'blue-7731'], 'A\'s session gets the answer, verified, unconfirmed, by account');
  check(message1.includes('from="Bee"'), 'the answer is under the label the user gave');
  await eventually(async () => (await a.api('GET', groupRoute(sessionId, call1))).json.recipients?.[0]?.status === 'answered', 'A\'s card says answered');

  log('== flow 2: a message draft, edited, then sent');
  const call2 = newCallId();
  const bInboxBefore = (await relayCall(accounts.b.token, '/a/inbox')).json.shares?.length ?? -1;
  const rendered2 = await render(call2, { title: 'A quick question', share: { recipients: [bee], message: 'Original draft text' } });
  check(rendered2.ok === true, `the message call is accepted (${JSON.stringify(rendered2).slice(0, 200)})`);
  const draft = (await a.api('GET', groupRoute(sessionId, call2))).json;
  check(draft.kind === 'message' && draft.recipients?.[0]?.status === 'draft', 'the recipient waits as a draft');
  check((await groupFile(call2))?.recipients[0].account.shareId === null, 'the draft is not sealed');
  await settle(2000);
  check(((await relayCall(accounts.b.token, '/a/inbox')).json.shares?.length ?? -1) === bInboxBefore, 'nothing reached B\'s relay inbox');
  const early = await postDocument(call2, '<p>Original draft text</p>', 'A quick question');
  check(early.status === 409, 'a document for a draft is refused');
  const edited = 'Edited text 5520: can you review the API change?';
  const sent2 = await a.api('POST', groupRoute(sessionId, call2, '/send'), { message: edited });
  check(sent2.status === 200 && sent2.json.recipients?.[0]?.status === 'preparing' && sent2.json.message === edited, 'Send with edited text moves to preparing');
  const posted2 = await postDocument(call2, `<p>${edited}</p>`, 'A quick question');
  check(posted2.status === 200 && posted2.json.recipients?.[0]?.status === 'open', `the known contact gets it with no hold (${posted2.json.recipients?.[0]?.status} ${posted2.json.recipients?.[0]?.error ?? posted2.json.error ?? ''})`);
  const page2 = await eventually(() => receivedOnB('A quick question'), 'B receives the message', 120_000);
  const detail2 = (await b.api('GET', `/api/openchamber/received-pages/${page2.receivedId}`)).json;
  check(detail2.kind === 'message' && detail2.source?.format === 'message' && detail2.source.text === edited, `B gets the edited text (${JSON.stringify(detail2.source).slice(0, 200)})`);
  const answered2 = await b.api('POST', `/api/openchamber/received-pages/${page2.receivedId}/answer`, { summary: 'Reply', data: { reply: 'Looks good 9184' } });
  check(answered2.status === 200, `B replies (${answered2.status})`);
  await answerArrives(['verified="true"', 'delivery="account"', 'Reply: "Looks good 9184"'], 'A\'s session gets the reply, verified');

  log('== flow 3: a plan to comment on');
  const call3 = newCallId();
  const steps = [{ title: 'Add the table' }, { title: 'Backfill rows' }, { title: 'Drop the old column' }];
  const rendered3 = await render(call3, { title: 'Migration plan', share: { recipients: [bee], plan: { steps } } });
  check(rendered3.ok === true, 'the plan call is accepted');
  const group3 = (await a.api('GET', groupRoute(sessionId, call3))).json;
  check(group3.kind === 'plan' && group3.plan?.map((step: Json) => step.id).join(',') === 's1,s2,s3', 'the plan has steps s1, s2, s3');
  const posted3 = await postDocument(call3, '<ol><li>Add the table</li><li>Backfill rows</li><li>Drop the old column</li></ol>', 'Migration plan');
  check(posted3.status === 200 && posted3.json.recipients?.[0]?.status === 'open', 'the plan goes out');
  const page3 = await eventually(() => receivedOnB('Migration plan'), 'B receives the plan', 120_000);
  const detail3 = (await b.api('GET', `/api/openchamber/received-pages/${page3.receivedId}`)).json;
  check(detail3.kind === 'plan' && detail3.source?.format === 'plan' && (detail3.source.steps ?? []).length === 3, 'B gets the plan with its three steps');
  const answered3 = await b.api('POST', `/api/openchamber/received-pages/${page3.receivedId}/answer`, {
    summary: 'Two comments', data: { comments: [{ stepId: 's1', text: 'Index it 4410' }, { stepId: 's3', text: 'Wait a release 4411' }] },
  });
  check(answered3.status === 200, 'B comments on two steps');
  const message3 = await answerArrives(['verified="true"', 'Comments by step:', 'Index it 4410'], 'A\'s session gets the comments, verified');
  check(message3.includes('- "s1" "Add the table": "Index it 4410"') && message3.includes('- "s3" "Drop the old column": "Wait a release 4411"') && !message3.includes('"s2"'), 'the comments come by step id and title');

  log('== flow 4: comparing safety codes');
  const compared = await b.api('POST', `/api/openchamber/received-pages/${page3.receivedId}/contact`, { root: page3.sender.root });
  check(compared.status === 200 && compared.json.sender?.contact === 'confirmed', `B marks A's codes as matching (${compared.status} ${JSON.stringify(compared.json.sender ?? compared.json).slice(0, 200)})`);
  const wrongRoot = await b.api('POST', `/api/openchamber/received-pages/${page3.receivedId}/contact`, { root: 'AAAA' });
  check(wrongRoot.status === 409, 'another root is refused');
  const call4 = newCallId();
  const html4 = '<!doctype html><html><head><title>Ship it?</title></head><body><h1>Ship it?</h1></body></html>';
  check((await render(call4, { title: 'Ship it?', html: html4, share: { recipients: [bee] } })).ok === true, 'A shares a fourth page');
  const posted4 = await postDocument(call4, html4, 'Ship it?');
  check(posted4.status === 200 && posted4.json.recipients?.[0]?.status === 'open' && posted4.json.recipients[0].contact === 'unconfirmed', 'it goes out, still unconfirmed on A\'s side');
  const page4 = await eventually(() => receivedOnB('Ship it?'), 'B receives the fourth page', 120_000);
  check(page4.sender?.contact === 'confirmed', 'B shows the sender confirmed on the next page');
  const aCompared = await a.api('POST', groupRoute(sessionId, call4, '/recipients/r1/contact'), { action: 'compared', accountId: accounts.b.accountId, root: bKeys.safetyRoot });
  check(aCompared.status === 200 && aCompared.json.recipients?.[0]?.contact === 'confirmed', `A marks B's codes as compared after the send (${aCompared.status} ${JSON.stringify(aCompared.json).slice(0, 200)})`);
  const answered4 = await b.api('POST', `/api/openchamber/received-pages/${page4.receivedId}/answer`, { summary: 'Ship', data: { ship: 'yes-6620' } });
  check(answered4.status === 200, 'B answers the fourth page');
  await answerArrives(['verified="true"', 'contact="confirmed"', 'yes-6620'], 'A\'s session gets it as a confirmed contact');

  log('== flow 5: enterprise mode on A');
  await a.stop();
  await a.start({ OPENCHAMBER_ENTERPRISE_MODE: '1' });
  const enterpriseInboxBefore = JSON.stringify(((await relayCall(accounts.b.token, '/a/inbox')).json.shares ?? []).map((share: Json) => share.shareId).sort());
  const bPagesBefore = ((await b.api('GET', '/api/openchamber/received-pages')).json.pages ?? []).length;
  const call5 = newCallId();
  const refused = await render(call5, { title: 'Blocked', html: '<p>Blocked</p>', share: { recipients: [bee] } });
  check(refused.ok === false && /enterprise mode/.test(String(refused.error?.message)), `the render call with an email recipient is refused (${refused.error?.message})`);
  const waiting = await a.api('GET', '/api/openchamber/share-pages/waiting');
  check(waiting.status === 403 && waiting.json.code === 'enterprise_mode', 'the share routes answer enterprise_mode');
  const oldCard = await a.api('GET', groupRoute(sessionId, call4));
  check(oldCard.status === 403 && oldCard.json.code === 'enterprise_mode', 'an earlier card answers enterprise_mode');
  check((await a.api('POST', groupRoute(sessionId, call5, '/document'), { html: '<p>x</p>' })).status === 403, 'no document can be posted');
  check(await groupFile(call5) === null, 'no group was made');
  await settle(5000);
  check(JSON.stringify(((await relayCall(accounts.b.token, '/a/inbox')).json.shares ?? []).map((share: Json) => share.shareId).sort()) === enterpriseInboxBefore, 'B\'s relay inbox is unchanged');
  check(((await b.api('GET', '/api/openchamber/received-pages')).json.pages ?? []).length === bPagesBefore, 'B\'s received list is unchanged');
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
