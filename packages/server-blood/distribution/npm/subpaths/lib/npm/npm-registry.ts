import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { binding } from '../../native.js';
import { findWebCheckoutRoot } from '../web-package-paths.js';
import { resolveNpmRegistryRequest } from './npm-registry-config.js';
import { isPlainObject, isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/npm/npm-registry.js';
export type { NpmPackagePayload, NpmLookupError, NpmLookupResult, NpmInfoOptions } from '../../../contracts/lib/npm/npm-registry.js';

type Result = API.NpmLookupResult;
const cache = new Map<string, { at: number; value: Result }>();
const active = new Map<string, Promise<Result>>();
const parse = binding<(doc: unknown) => API.NpmPackagePayload>('registry.payload');
const reuse = binding<(saved: typeof cache, running: typeof active, name: string, force?: boolean) =>
  Result | Promise<Result> | undefined>('registry.reuse');
let agent: string | undefined;
function version() {
  try {
    const root = findWebCheckoutRoot();
    if (!root) return 'dev';
    const doc: unknown = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    if (doc === null) return 'dev';
    return isPlainObject(doc) && isString(doc.version) ? doc.version : '0.0.0';
  } catch { return 'dev'; }
}
export const lookupNpmPackage: typeof API.lookupNpmPackage = async name => {
  try {
    const { url, headers } = resolveNpmRegistryRequest(name);
    agent ??= `openchamber-server/${version()}`;
    const response = await fetch(url, {
      headers: { 'User-Agent': agent, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(5000),
    });
    if (response.ok) return parse(await response.json());
    const { status } = response;
    return { ok: false, status, error: status === 404 ? 'Package not found' : `Registry returned ${status}` };
  } catch (error) {
    const message = error !== null && (typeof error === 'object' || typeof error === 'function') && 'message' in error
      ? error.message : undefined;
    return { ok: false, status: 'network', error: String(message ?? error) };
  }
};
export const getNpmInfo: typeof API.getNpmInfo = async (name, { forceRefresh } = {}) => {
  const found = reuse(cache, active, name, forceRefresh);
  if (found) return found;
  const request = lookupNpmPackage(name).then(value => {
    if (value.ok || value.status === 404) cache.set(name, { at: Date.now(), value });
    return value;
  });
  active.set(name, request);
  try { return await request; } finally {
    if (active.get(name) === request) active.delete(name);
  }
};
export function clearCache() {
  cache.clear();
  active.clear();
}
