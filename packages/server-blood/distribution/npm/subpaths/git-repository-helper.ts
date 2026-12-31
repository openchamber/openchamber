import { spawn } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { request } from 'node:http';
import os from 'node:os';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { binding } from './native.js';

const endpoint = z.object({ version: z.literal(1), url: z.url({ protocol: /^http$/ }), secret: z.string().min(1) });
const answer = z.object({ mode: z.string().optional(), username: z.string().optional(), password: z.string().optional() });
const environment = binding<(env: NodeJS.ProcessEnv) => NodeJS.ProcessEnv>('git.repositoryEnvironment');
async function read(stream: Readable) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > 65536) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
export async function runRepositoryHelper(entry: string) {
  const [, script, file, action] = process.argv;
  if (!script || !file || action !== 'get') return;
  try { if (realpathSync(script) !== fileURLToPath(entry)) return; }
  catch { return; }
  const query = await read(process.stdin);
  if (query === null) return;
  let delegated = false;
  function delegate() {
    if (delegated) return;
    delegated = true;
    const child = spawn('git', ['credential', 'fill'], {
      cwd: os.tmpdir(), env: environment(process.env), windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore'],
    });
    child.once('error', () => process.exit(0));
    child.stdin.on('error', () => undefined);
    child.stdout.pipe(process.stdout);
    child.stdin.end(query);
  }
  try {
    const { url, secret } = endpoint.parse(JSON.parse(readFileSync(file, 'utf8')));
    const req = request(url, {
      method: 'POST', timeout: 10000, headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
    }, async response => {
      if (response.statusCode !== 200 || response.headers.location) { response.resume(); delegate(); return; }
      try {
        const data = await read(response);
        if (data === null) return;
        const parsed = answer.safeParse(JSON.parse(data));
        if (!parsed.success) return;
        const { mode, username, password } = parsed.data;
        if (mode === 'system') delegate();
        else if (mode === 'managed' && username && password) process.stdout.write(`username=${username}\npassword=${password}\n\n`);
      } catch { delegate(); }
    });
    req.once('error', delegate);
    req.once('timeout', () => req.destroy(new Error('timeout')));
    req.end(JSON.stringify({ query, cwd: process.cwd() }));
  } catch { delegate(); }
}
