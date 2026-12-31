import { realpathSync } from 'node:fs';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { Readable } from 'node:stream';

async function read(stream: Readable) {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > 65536) process.exit(1);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function runGitHelper(entry: string) {
  if (!process.argv[1]) return;
  try {
    if (realpathSync(process.argv[1]) !== fileURLToPath(entry)) return;
  } catch {
    return;
  }
  const [, , url, operation] = process.argv;
  const nonce = process.env.OPENCHAMBER_GIT_CREDENTIAL_NONCE;
  if (!url || !nonce || operation !== 'get') return;
  const target = URL.parse(url);
  if (!target || target.protocol !== 'http:' || target.hostname !== '127.0.0.1') process.exit(1);
  const body = await read(process.stdin);
  const req = request(target, { method: 'POST', headers: {
    'content-type': 'application/x-git-credential', 'content-length': body.length,
    'x-openchamber-git-nonce': nonce, 'x-openchamber-git-operation': operation,
  } }, async response => {
    if (response.statusCode !== 200 || response.headers.location) process.exit(1);
    process.stdout.write(await read(response));
  });
  req.once('error', () => process.exit(1));
  req.end(body);
}
