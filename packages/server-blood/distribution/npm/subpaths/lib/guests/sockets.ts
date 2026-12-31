import { access as canAccess } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import type { PublicSocketBinding } from '@openchamber/sdk';
import type * as API from '../../../contracts/lib/guests/sockets.js';
import { isString } from './input-guards.js';

type Socket = Parameters<typeof API.resolveSocketBinding>[0];
type Options = NonNullable<Parameters<typeof API.resolveSocketBinding>[1]>;
export const expandHomePath = (value: string, home = process.env.HOME || os.homedir()) => {
  if (value === '~') return home;
  return /^~[/\\]/.test(value) ? join(home, value.slice(2)) : value;
};
function candidates(socket: Socket, { platform = process.platform, home }: Options) {
  if (platform !== 'linux' && platform !== 'darwin' && platform !== 'win32') return [];
  return (socket.candidatesByPlatform?.[platform] ?? []).map(path => expandHomePath(path, home));
}
function overrideOf({ override, home }: Options) {
  return isString(override) && override.trim() ? expandHomePath(override.trim(), home) : null;
}
export async function resolveSocketBinding(socket: Socket, options: Options = {}): Promise<string | null> {
  const override = overrideOf(options);
  if (override) return override;
  const access = options.access ?? canAccess;
  for (const path of candidates(socket, options)) {
    try { await access(path); return path; } catch { continue; }
  }
  return null;
}
export const buildPublicSocketBindings: typeof API.buildPublicSocketBindings = async (bindings, overrides = {}, {
  platform = process.platform, access, home = process.env.HOME || os.homedir(),
} = {}) => {
  const publicBindings: PublicSocketBinding[] = [];
  for (const socket of bindings) {
    const options = { platform, home, access, override: overrides[socket.id] };
    const override = overrideOf(options);
    const paths = candidates(socket, options);
    const resolved = await resolveSocketBinding(socket, options);
    publicBindings.push({ id: socket.id, candidates: paths, resolved, override });
  }
  return publicBindings;
};
export const resolveServiceSocketEnv: typeof API.resolveServiceSocketEnv = async (bindings, overrides = {}, options = {}) => {
  const result: Awaited<ReturnType<typeof API.resolveServiceSocketEnv>> = {};
  for (const { id, resolved } of await buildPublicSocketBindings(bindings, overrides, options)) {
    if (resolved) result[id] = resolved;
  }
  return result;
};
