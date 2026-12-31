import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import { basename, join } from 'node:path';
import { requestedGuestCapabilities } from '@openchamber/sdk';
import { parseManifestJson } from '@openchamber/sdk/schemas';
import type * as API from '../../../contracts/lib/guests/updates.js';
import { binding } from '../../native.js';
import { inspectGuestPackage, invalidateGuestCatalog, listInstalledGuests } from './catalog.js';
import { detachedCheckouts, discardDetached, repairPendingGuestPins, swapGuestCheckout } from './checkout-swap.js';
import { cloneGitRepository, prepareGuestGitNetwork, runGit, runGitNetwork } from './clone.js';
import { enterpriseBlockedCapabilities } from './enterprise.js';
import { unwrapGuestRoot } from './extract-zip.js';
import { guestCopiesDir, isCopiedGuestRoot, readExtensionStore, updateExtensionStore, withGuestCheckoutLock, withPinnedGuestSource } from './persist.js';
import { stopGuestService } from './service.js';
import { gitExtensionSource } from './sync-source.js';

type Check = Parameters<typeof API.checkGuestUpdate>[0];
type Result = Awaited<ReturnType<typeof API.checkGuestUpdate>>;
type Update = Awaited<ReturnType<typeof API.updateGuest>>;
type Guest = Parameters<typeof API.updateGuest>[0]['guest'];
export const UPDATE_CHECK_TTL_MS = 3600000;
const pending = new Map<string, Promise<Result>>();
const cache = new Map<string, Map<string, { at: number; installed: string | undefined; result: Result }>>();
const abandoned = new Set<string>();
const version = /^(\d+)\.(\d+)\.(\d+)(?:-([a-z0-9.-]+))?(?:\+[a-z0-9.-]+)?$/i;
function parts(input: string) {
  const match = version.exec(input.trim());
  if (!match) return null;
  const suffix = match[4]?.split('.').map(value => /^\d+$/.test(value) ? Number(value) : value) ?? [];
  return [Number(match[1]), Number(match[2]), Number(match[3]), ...suffix];
}
type Parts = ReturnType<typeof parts>;
const compare = binding<(left: Parts, right: Parts) => number | null>('spaces.guestVersion');
export const compareSemver: typeof API.compareSemver = (left, right) => compare(parts(left), parts(right));

async function clearInterrupted({ guest, gitBinary, persistPath }: Check) {
  const git = join(guest.packageRoot, '.git');
  const pack = join(git, 'objects', 'pack');
  const files = (await fs.readdir(pack).catch(() => [])).filter(name => /^tmp_|^pack-.*\.keep$/.test(name));
  if (!files.length) return;
  async function collect() {
    if (persistPath && !isCopiedGuestRoot(guest.packageRoot, persistPath)) return;
    const released: { file: string; text: string; mtime: Date }[] = [];
    for (const name of files) {
      const file = join(pack, name);
      try {
        const info = await fs.stat(file);
        if (Date.now() - info.mtimeMs < UPDATE_CHECK_TTL_MS) continue;
        if (name.startsWith('tmp_')) {
          await fs.rm(file, { force: true });
          continue;
        }
        const text = await fs.readFile(file, 'utf8');
        if (!text.startsWith('fetch-pack ')) continue;
        await fs.rm(file, { force: true });
        released.push({ file, text, mtime: info.mtime });
      } catch { continue; }
    }
    if (!released.length) return;
    const gc = await runGit(['--git-dir', git, 'gc', '--quiet', '--prune=1.hour.ago'], { timeoutMs: 3000, gitBinary });
    if (!gc.ok) await Promise.allSettled(released.map(async ({ file, text, mtime }) => {
      await fs.writeFile(file, text);
      await fs.utimes(file, mtime, mtime);
    }));
  }
  if (!persistPath) return collect();
  if (isCopiedGuestRoot(guest.packageRoot, persistPath)) {
    await withGuestCheckoutLock(persistPath, collect, { waitMs: 0 }).catch(() => undefined);
  }
}
async function discard(path: string) {
  try {
    await fs.rm(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    abandoned.delete(path);
  } catch {
    if (!abandoned.has(path)) console.warn(`[guests] Could not remove ${basename(path)}`);
    abandoned.add(path);
  }
}
async function cleanup() {
  await Promise.all([...abandoned].map(discard));
  const parent = os.tmpdir();
  const uid = process.getuid?.();
  for (const name of await fs.readdir(parent).catch(() => [])) {
    const pid = /^openchamber-update-check-([1-9]\d*)-[A-Za-z0-9]{6}$/.exec(name)?.[1];
    if (!pid) continue;
    try { process.kill(Number(pid), 0); continue; }
    catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) continue; }
    const path = join(parent, name);
    const info = await fs.lstat(path).catch(() => null);
    if (info?.isDirectory() && (uid === undefined || uid === info.uid) && Date.now() - info.mtimeMs >= UPDATE_CHECK_TTL_MS) {
      await fs.rm(path, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
async function inspect(input: Check): Promise<Result> {
  const { guest, origin, gitBinary, gitAccounts, timeoutMs = 20000 } = input;
  const invalid = { available: false, error: 'invalid-manifest' } as const;
  const failed = { available: false, error: 'fetch-failed' } as const;
  if (!origin?.url) return { available: false, error: 'not-git' };
  if (!guest.version) return invalid;
  await clearInterrupted(input);
  await cleanup();
  const cwd = await fs.mkdtemp(join(os.tmpdir(), `openchamber-update-check-${process.pid}-`)).catch(() => null);
  if (!cwd) return failed;
  const settings = { cwd, gitBinary, timeoutMs };
  const repo = ['--git-dir', cwd];
  const name = `update-${randomUUID()}`;
  const remote = async (args: string[], capture = false) => {
    const lease = await prepareGuestGitNetwork(origin.url, { gitIdentityId: origin.gitIdentityId, gitAccounts, timeoutMs }).catch(() => null);
    if (!lease) return null;
    try {
      return await runGitNetwork([...lease.args, '-c', 'protocol.version=2', ...repo, ...args],
        { ...settings, capture, env: lease.env, baseEnv: lease.baseEnv });
    } finally { await lease.release?.(); }
  };
  try {
    if (!(await runGit([...repo, 'init', '--quiet', '--bare', '--template='], settings)).ok) return failed;
    if (!(await runGit([...repo, 'remote', 'add', '--', name, origin.url], settings)).ok) return failed;
    const fetch = await remote(['fetch', '--quiet', '--no-tags', '--depth', '1', '--filter=blob:none', '--', name, origin.ref ?? 'HEAD']);
    if (!fetch?.ok) return failed;
    const tree = await runGit([...repo, 'ls-tree', 'FETCH_HEAD', '--', 'package.json'], { ...settings, capture: true });
    const hash = tree.ok && /^\d+ blob ([0-9a-f]+)\tpackage\.json$/.exec(tree.stdout.trim())?.[1];
    if (!hash) return invalid;
    const file = await remote(['cat-file', 'blob', hash], true);
    if (!file?.ok) return failed;
    const manifest = parseManifestJson(file.stdout);
    if (!manifest.ok || !manifest.version) return invalid;
    const order = compareSemver(guest.version, manifest.version);
    if (order === null) return invalid;
    if (order >= 0) return { available: false, version: manifest.version };
    return { available: true, version: manifest.version, requested: requestedGuestCapabilities(manifest.manifest.contributes) };
  } finally { await discard(cwd); }
}
export const checkGuestUpdate: typeof API.checkGuestUpdate = input => {
  const key = JSON.stringify([input.guest.packageRoot, input.guest.version, input.origin]);
  const existing = pending.get(key);
  if (existing) return existing;
  const check = inspect(input).finally(() => pending.delete(key));
  pending.set(key, check);
  return check;
};
export const clearGuestUpdateCache: typeof API.clearGuestUpdateCache = (file, id) => { cache.get(file)?.delete(id); };
export const getCachedGuestUpdate: typeof API.getCachedGuestUpdate = (file, guest) => {
  const info = cache.get(file)?.get(guest.id);
  return info?.result.available && info.installed === guest.version ? { version: info.result.version } : null;
};
export const withGuestUpdate: typeof API.withGuestUpdate = (guest, file) => {
  const update = getCachedGuestUpdate(file, guest);
  return update ? { ...guest, update } : guest;
};
async function unchanged(file: string, guest: Guest, origin: Check['origin']) {
  const state = await readExtensionStore(file);
  const root = guest.packageRoot;
  const saved = state.gitOrigins[root];
  if (saved?.url !== origin.url || saved.ref !== origin.ref || saved.gitIdentityId !== origin.gitIdentityId ||
    state.sources[root] !== 'git' || !state.paths.includes(root)) return false;
  const text = await fs.readFile(join(root, 'package.json'), 'utf8').catch(() => null);
  if (text === null) return false;
  const parsed = parseManifestJson(text);
  return parsed.ok && parsed.manifest.contributes.panel.id === guest.id && parsed.version === guest.version;
}
export const checkAllGuestUpdates: typeof API.checkAllGuestUpdates = async ({ persistPath, now = Date.now(), gitAccounts, gitBinary, force }) => {
  const guests = await listInstalledGuests({ persistPath });
  const entries = cache.get(persistPath) ?? new Map<string, { at: number; installed: string | undefined; result: Result }>();
  cache.set(persistPath, entries);
  await Promise.all(guests.map(async guest => {
    const { id, version: installed, gitOrigin: origin } = guest;
    if (guest.source !== 'git' || !origin) { entries.delete(id); return; }
    const old = entries.get(id);
    if (!force && old && old.installed === installed && now - old.at < UPDATE_CHECK_TTL_MS) return;
    const result = await checkGuestUpdate({ guest, origin, persistPath, gitBinary, gitAccounts });
    if (!await unchanged(persistPath, guest, origin)) return invalidateGuestCatalog(persistPath);
    if (result.available || result.error !== 'fetch-failed') entries.set(id, { at: now, installed, result });
  }));
  const updates: Record<string, { version: string }> = {};
  for (const guest of await listInstalledGuests({ persistPath })) {
    const update = getCachedGuestUpdate(persistPath, guest);
    if (update) updates[guest.id] = update;
  }
  return updates;
};
export const updateGuest: typeof API.updateGuest = async ({ guest, origin, persistPath, openchamberVersion, gitAccounts, gitBinary }) => {
  const { id, packageRoot } = guest;
  if (guest.source !== 'git' || !origin?.url || !isCopiedGuestRoot(packageRoot, persistPath)) return { ok: false, code: 'not-git' };
  const copies = guestCopiesDir(persistPath);
  await fs.mkdir(copies, { recursive: true });
  const staging = join(copies, `.tmp-${id}-${randomBytes(6).toString('hex')}`);
  const failed = { ok: false, code: 'swap-failed' } as const;
  let detached: string[] = [];
  let prepared = false;
  try {
    const cloned = await cloneGitRepository(origin.url, staging, { gitBinary, gitAccounts, ref: origin.ref, gitIdentityId: origin.gitIdentityId });
    if (!cloned.ok) return cloned;
    const root = await unwrapGuestRoot(staging);
    const inspection = await inspectGuestPackage(root, { openchamberVersion });
    if (!inspection.ok) return inspection;
    if (inspection.guest.id !== id) return { ok: false, code: 'invalid-manifest' };
    if (enterpriseBlockedCapabilities(inspection.guest, { source: 'git', gitUrl: origin.url }).length) return { ok: false, code: 'enterprise-mode' };
    prepared = true;
    return await withGuestCheckoutLock<Update>(persistPath, async () => {
      if (!await unchanged(persistPath, guest, origin)) return failed;
      const portable = await gitExtensionSource(root, origin.url, origin.ref, gitBinary);
      await updateExtensionStore(persistPath, state => {
        const prior = state.portableSources?.[packageRoot];
        if (!prior) return null;
        return { ...state, portableSources: { ...state.portableSources, [packageRoot]: { ...prior, pinPending: true } } };
      });
      await stopGuestService(id);
      const swapped = await swapGuestCheckout(guest, copies, root);
      detached = await detachedCheckouts(persistPath);
      invalidateGuestCatalog(persistPath);
      if (!swapped) {
        if (portable) await repairPendingGuestPins(persistPath, gitBinary);
        return failed;
      }
      if (portable) await updateExtensionStore(persistPath, state => withPinnedGuestSource(state, packageRoot, id, portable), 'user');
      clearGuestUpdateCache(persistPath, id);
      return { ok: true, id };
    });
  } catch { return prepared ? failed : { ok: false, code: 'clone-failed' }; }
  finally {
    if (prepared) await discardDetached([...detached, staging]);
    else await fs.rm(staging, { recursive: true, force: true });
  }
};
