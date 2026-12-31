import fs from 'node:fs/promises';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import { writeFileAtomic } from './lib/opencode/atomic-write.js';
import { isRecord } from './lib/shared/guards.js';
import type { JsonObject } from './lib/shared/json-values.js';
import type * as API from '../contracts/lib/opencode/mcp-oauth.js';

export type Assignments = JsonObject;
export type Port = number | undefined;
export const loopback = (name: string | null) => name === 'localhost' || name === '::1' || name === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(String(name));
export function hostOf(url: string) {
  try { return new URL(url).hostname; } catch { return null; }
}
const addresses = () => Object.values(os.networkInterfaces()).flatMap(list => list ?? []).map(({ address }) => address.toLowerCase());
export const isSameMachineUrl: typeof API.isSameMachineUrl = (url, local = addresses()) => {
  const host = hostOf(url);
  return Boolean(host) && (loopback(host) || local.includes(String(host).replace(/^\[|\]$/g, '').toLowerCase()));
};

const listen = (port: Port) => new Promise<number>((resolve, reject) => {
  const server = net.createServer();
  const bound = (address: string | AddressInfo | null) => address instanceof Object ? address.port : 0;
  server.unref();
  server.once('error', reject);
  server.listen(port, '127.0.0.1', () => {
    const chosen = bound(server.address());
    server.close(() => resolve(chosen));
  });
});
export const isPortFree = (port: Port) => listen(port).then(() => true, () => false);
export async function allocatePort(taken: Set<Port>) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const port = await listen(0);
    if (port && !taken.has(port)) return port;
  }
  throw new Error('Could not allocate an MCP callback port');
}

const missing = <E>(error: E) => error instanceof Object && 'code' in error && error.code === 'ENOENT';
export const assignmentFile = (path: string) => ({
  async read(): Promise<Assignments> {
    let text;
    try { text = await fs.readFile(path, 'utf8'); } catch (error) {
      if (missing(error)) return {};
      throw error;
    }
    const parsed: { assignments?: Assignments } | null = JSON.parse(text);
    const assignments = parsed?.assignments;
    if (!isRecord(assignments)) throw new Error(`${path} has no assignments`);
    return assignments;
  },
  write(assignments: Assignments) { writeFileAtomic(path, `${JSON.stringify({ assignments }, null, 2)}\n`); },
});
