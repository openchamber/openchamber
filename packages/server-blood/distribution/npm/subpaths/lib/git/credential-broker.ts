import { randomBytes } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { binding } from '../../native.js';
import { helperShellCommand } from './helper-launch.js';
import { isGitString } from './input-guards.js';
import { normalizeGitCredentialEndpoint } from './credential-resolver.js';

type Broker = ReturnType<typeof import('../../../contracts/lib/git/credential-broker.js').createGitCredentialBroker>;
type Issue = Parameters<Broker['issue']>[0];
type Endpoint = ReturnType<typeof normalizeGitCredentialEndpoint>;
type Snapshot = { operationId: string; username: string; password: string };
type Lease = Snapshot & { endpoints: Endpoint[]; expiresAt: number };
const validate = binding<(operation: string, credential: Issue['credential'], aliases: readonly Endpoint[],
  string: typeof isGitString) => Snapshot>('git.leaseValidate');
const matches = binding<(endpoints: Endpoint[], query: Endpoint) => boolean>('git.leaseMatch');
const drop = binding<(leases: Map<string, Lease>, owners: Map<string, string>, nonce: string) => boolean>('git.leaseRemove');
const parse = binding<(text: string) => Record<string, string>>('git.parseQuery');
export const parseGitCredentialQuery = (text: string) => parse(String(text));
export const GIT_CREDENTIAL_NONCE_ENV = 'OPENCHAMBER_GIT_CREDENTIAL_NONCE';
const helper = fileURLToPath(new URL('./credential-helper.js', import.meta.url));

export function createGitCredentialBroker({ capacity = 64, ttlMs = 120000, now = Date.now, createServer = createHttpServer } = {}): Broker {
  if (![capacity, ttlMs].every(value => Number.isInteger(value) && value >= 1)) {
    throw new Error('Invalid Git credential broker limits');
  }
  const leases = new Map<string, Lease>();
  const owners = new Map<string, string>();
  let server: Server | undefined;
  let url: string | undefined;
  const remove = (nonce: string) => drop(leases, owners, nonce);
  const cleanup = () => {
    const time = now();
    for (const [nonce, lease] of leases) if (lease.expiresAt <= time) remove(nonce);
  };
  function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('content-security-policy', "default-src 'none'");
    if (req.method !== 'POST' || req.url !== '/credential') return res.writeHead(404).end();
    cleanup();
    const nonce = req.headers['x-openchamber-git-nonce'];
    const deny = () => res.writeHead(403).end();
    if (!isGitString(nonce) || req.headers['x-openchamber-git-operation'] !== 'get') return deny();
    const lease = leases.get(nonce);
    if (!lease) return deny();
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 65536) req.destroy();
      else chunks.push(chunk);
    });
    req.on('end', () => {
      if (leases.get(nonce) !== lease || lease.expiresAt <= now()) {
        remove(nonce);
        return deny();
      }
      try {
        const { protocol, host, path } = parse(Buffer.concat(chunks).toString('utf8'));
        if (!matches(lease.endpoints, normalizeGitCredentialEndpoint({ protocol, host, path }))) return deny();
      } catch {
        return deny();
      }
      remove(nonce);
      const body = `username=${lease.username}\npassword=${lease.password}\n\n`;
      res.writeHead(200, { 'content-type': 'application/x-git-credential', 'content-length': Buffer.byteLength(body) });
      res.end(body);
    });
  }
  return Object.freeze({
    async start() {
      if (server) return;
      const listener = createServer(handle);
      try {
        await new Promise<void>((ready, reject) => {
          listener.once('error', reject);
          listener.listen(0, '127.0.0.1', ready);
        });
        const address = listener.address();
        if (!address || typeof address === 'string') throw new TypeError('Git credential broker address is missing');
        listener.removeAllListeners('error');
        listener.on('error', () => {});
        listener.unref();
        url = `http://127.0.0.1:${address.port}/credential`;
        server = listener;
      } catch (error) {
        listener.close();
        throw error;
      }
    },
    issue({ operationId, credential, endpointAliases = [] }: Issue) {
      if (!server || !url) throw new Error('Git credential broker is not started');
      const snapshot = validate(operationId, credential, endpointAliases, isGitString);
      cleanup();
      if (owners.has(operationId)) throw new Error('Git operation already owns a credential');
      if (leases.size >= capacity) throw new Error('Git credential broker capacity exceeded');
      const nonce = randomBytes(32).toString('base64url');
      if (!nonce || leases.has(nonce)) throw new Error('Failed to allocate Git credential');
      const expiresAt = now() + ttlMs;
      const endpoints = [credential.allowedEndpoint, ...endpointAliases].map(normalizeGitCredentialEndpoint);
      leases.set(nonce, { ...snapshot, endpoints, expiresAt });
      owners.set(operationId, nonce);
      const command = `!${helperShellCommand(helper, [url])}`;
      return Object.freeze({
        env: Object.freeze({ [GIT_CREDENTIAL_NONCE_ENV]: nonce }),
        gitConfigArgs: Object.freeze(['-c', 'credential.helper=', '-c', 'credential.useHttpPath=true',
          '-c', `credential.helper=${command}`]),
        expiresAt, redactionSecrets: Object.freeze([nonce, url, command]), revoke: () => remove(nonce),
      });
    },
    revoke(operationId: string) {
      const nonce = owners.get(operationId);
      return nonce ? remove(nonce) : false;
    },
    cleanup,
    snapshot() {
      cleanup();
      return Object.freeze({ activeOperations: leases.size, capacity, ttlMs, listening: Boolean(server) });
    },
    async close() {
      leases.clear();
      owners.clear();
      const active = server;
      server = undefined;
      url = undefined;
      if (active) await new Promise<void>((done, reject) => active.close(error => error ? reject(error) : done()));
    },
  });
}
