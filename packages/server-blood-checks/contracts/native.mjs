import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

function listening(child) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Native server startup timed out')), 10000);
    let tail = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => {
      tail = (tail + chunk).slice(-4096);
      const url = tail.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (url) {
        clearTimeout(timer);
        resolve(url[1]);
      }
    });
    child.once('close', () => {
      clearTimeout(timer);
      const reason = tail.match(/OpenCode (?:launch failed|readiness failed|project trust required)|Invalid managed OpenCode configuration/);
      reject(new Error(reason?.[0] ?? 'Native server stopped before listening'));
    });
  });
}

export async function addPlugin(root) {
  await fs.writeFile(path.join(root, 'opencode.json'), JSON.stringify({ plugins: ['./untrusted-plugin'] }), { flag: 'wx' });
}

export async function temporaryProfile() {
  const parent = path.join(os.tmpdir(), 'opencode');
  await fs.mkdir(parent, { recursive: true, mode: 0o700 });
  return fs.mkdtemp(path.join(parent, 'oc-profile-'));
}

export async function withNative({ binary, root, profile, target, inspect }, run) {
  const token = randomBytes(32).toString('hex');
  const auth = `Basic ${randomBytes(32).toString('base64')}`;
  let badAuth = false;
  let leaked = false;
  inspect(req => {
    if (req.headers.authorization !== auth) badAuth = true;
    if (JSON.stringify([req.rawHeaders, req.originalUrl, req.body]).includes(token)) leaked = true;
  });
  const home = await fs.mkdtemp(path.join(root, 'native-home-'));
  const child = spawn(binary, ['--port', '0'], {
    cwd: root, stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      HOME: home, XDG_CONFIG_HOME: home, XDG_DATA_HOME: home, TMPDIR: root, GIT_CONFIG_NOSYSTEM: '1',
      OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_DIRECTORY: root,
      OPENCHAMBER_LOCAL_TOKEN: token,
      OPENCHAMBER_LOCAL_OPENCODE_HOME: home, OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
      OPENCHAMBER_LOCAL_OPENCODE_PORT: new URL(target).port,
      OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
    },
  });
  const closed = new Promise(resolve => child.once('close', resolve));
  try {
    await once(child, 'spawn');
    const base = await listening(child);
    const check = () => {
      if (leaked || badAuth) throw new Error('Native credential boundary failed; output withheld');
      if (child.exitCode !== null || child.signalCode !== null) throw new Error('Native process stopped during a probe');
    };
    const request = async ({ method, route, body, headers }) => {
      const response = await fetch(base + route, {
        method, redirect: 'manual', signal: AbortSignal.timeout(5000),
        headers: { authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }), ...headers },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      const output = JSON.stringify([...response.headers]) + text;
      if (output.includes(token) || output.includes(auth.slice(6))) leaked = true;
      check();
      return { response, text };
    };
    const socket = route => new WebSocket(base.replace('http:', 'ws:') + route, {
      headers: { authorization: `Bearer ${token}`, origin: base },
    });
    await run({ base, request, socket });
    check();
  } finally {
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 3500);
    try { await closed; } finally { clearTimeout(timer); }
  }
}
