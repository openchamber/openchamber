import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { parseManifestJson } from '@openchamber/sdk/schemas';
import { requestedGuestCapabilities } from '@openchamber/sdk';

import { inspectGuestPackage, invalidateGuestCatalog, listInstalledGuests } from './catalog.js';
import { enterpriseBlockedCapabilities } from './enterprise.js';
import { cloneGitRepository, prepareGuestGitNetwork, runGit, runGitNetwork } from './clone.js';
import { unwrapGuestRoot } from './extract-zip.js';
import { guestCopiesDir, isCopiedGuestRoot, readExtensionStore, updateExtensionStore, withGuestCheckoutLock, withPinnedGuestSource } from './persist.js';
import { stopGuestService } from './service.js';
import { detachedCheckouts, discardDetached, repairPendingGuestPins, swapGuestCheckout } from './checkout-swap.js';
import type { GuestGitAccounts } from './clone.js';
import type { GitOrigin } from './persist.js';
import type { GuestRecord } from './contracts.js';
import { gitExtensionSource } from './sync-source.js';

export const UPDATE_CHECK_TTL_MS = 60 * 60 * 1000;
const CHECK_TIMEOUT_MS = 20_000;
const STALE_GIT_TEMP_MS = 60 * 60 * 1000;
const STALE_GIT_TEMP_AGE = '1.hour.ago';
const GC_TIMEOUT_MS = 3_000;
const SCRATCH_PREFIX = 'openchamber-update-check-';
const SCRATCH_NAME = /^openchamber-update-check-([1-9]\d*)-[A-Za-z0-9]{6}$/;
const scratchToRetry = new Set<string>();

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

const parseSemver = (value: string) => {
  const match = SEMVER.exec(value.trim());
  if (!match) {
    return null;
  }
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] ? match[4].split('.') : null,
  };
};

const compareIdentifier = (a: string, b: string) => {
  const aNumeric = /^\d+$/.test(a);
  const bNumeric = /^\d+$/.test(b);
  if (aNumeric && bNumeric) {
    return Math.sign(Number(a) - Number(b));
  }
  if (aNumeric) return -1;
  if (bNumeric) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

export const compareSemver = (a: string, b: string) => {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) {
    return null;
  }
  for (let index = 0; index < 3; index += 1) {
    if (left.core[index] !== right.core[index]) {
      return Number(left.core[index]) < Number(right.core[index]) ? -1 : 1;
    }
  }
  if (!left.pre && !right.pre) return 0;
  if (!left.pre) return 1;
  if (!right.pre) return -1;
  const length = Math.min(left.pre.length, right.pre.length);
  for (let index = 0; index < length; index += 1) {
    const order = compareIdentifier(left.pre[index] ?? '', right.pre[index] ?? '');
    if (order !== 0) {
      return order;
    }
  }
  return Math.sign(left.pre.length - right.pre.length);
};

type CheckInput = {
  guest: { version?: string; packageRoot: string };
  origin: GitOrigin;
  gitBinary?: string | undefined;
  gitAccounts?: GuestGitAccounts | undefined;
  timeoutMs?: number;
  persistPath?: string;
};
type CheckResult = { available: true; version: string; requested: string[] } | { available: false; version?: string; error?: string };
const inFlightChecks = new Map<string, Promise<CheckResult>>();

export const checkGuestUpdate = (input: CheckInput) => {
  const key = JSON.stringify([input.guest.packageRoot, input.guest.version, input.origin]);
  const running = inFlightChecks.get(key);
  if (running) {
    return running;
  }
  const check = runGuestUpdateCheck(input).finally(() => inFlightChecks.delete(key));
  inFlightChecks.set(key, check);
  return check;
};

const isStale = async (file: string) => Date.now() - (await fs.stat(file)).mtimeMs >= STALE_GIT_TEMP_MS;
const isTemporaryPack = (name: string) => name.startsWith('tmp_');
const isPackMarker = (name: string) => name.startsWith('pack-') && name.endsWith('.keep');

const removeKilledFetchLeftovers = async (packageRoot: string, gitBinary: string | undefined, persistPath?: string) => {
  const gitDir = path.join(packageRoot, '.git');
  const packDir = path.join(gitDir, 'objects', 'pack');
  const names = await fs.readdir(packDir).catch(() => []);
  if (!names.some((name) => isTemporaryPack(name) || isPackMarker(name))) return;
  if (!persistPath) {
    await collectKilledFetchLeftovers(gitDir, packDir, names, gitBinary);
  } else if (isCopiedGuestRoot(packageRoot, persistPath)) {
    await withGuestCheckoutLock(persistPath, async () => {
      if (isCopiedGuestRoot(packageRoot, persistPath)) {
        await collectKilledFetchLeftovers(gitDir, packDir, names, gitBinary);
      }
    }, { waitMs: 0 }).catch(() => undefined);
  }
};

const collectKilledFetchLeftovers = async (gitDir: string, packDir: string, names: string[], gitBinary: string | undefined) => {
  const releasedMarkers: Array<{ file: string; content: string; mtime: Date }> = [];
  for (const name of names) {
    const isTemp = isTemporaryPack(name);
    const isMarker = isPackMarker(name);
    if (!isTemp && !isMarker) {
      continue;
    }
    const file = path.join(packDir, name);
    try {
      if (!await isStale(file)) {
        continue;
      }
      if (isTemp) {
        await fs.rm(file, { force: true });
        continue;
      }
      const content = await fs.readFile(file, 'utf8');
      if (!content.startsWith('fetch-pack ')) {
        continue;
      }
      const { mtime } = await fs.stat(file);
      await fs.rm(file, { force: true });
      releasedMarkers.push({ file, content, mtime });
    } catch {
      continue;
    }
  }
  if (releasedMarkers.length === 0) {
    return;
  }
  const collected = await runGit(['--git-dir', gitDir, 'gc', '--quiet', `--prune=${STALE_GIT_TEMP_AGE}`], { gitBinary, timeoutMs: GC_TIMEOUT_MS });
  if (collected.ok) {
    return;
  }
  await Promise.allSettled(releasedMarkers.map(async ({ file, content, mtime }) => {
    await fs.writeFile(file, content);
    await fs.utimes(file, mtime, mtime);
  }));
};

const removeAbandonedScratch = async () => {
  await Promise.all([...scratchToRetry].map(removeScratch));
  const tmp = os.tmpdir();
  const uid = process.getuid?.();
  for (const name of await fs.readdir(tmp).catch(() => [])) {
    const owner = SCRATCH_NAME.exec(name)?.[1];
    if (!owner) continue;
    try {
      process.kill(Number(owner), 0);
      continue;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) continue;
    }
    const dir = path.join(tmp, name);
    const stat = await fs.lstat(dir).catch(() => null);
    if (stat?.isDirectory() && (uid === undefined || stat.uid === uid) && Date.now() - stat.mtimeMs >= STALE_GIT_TEMP_MS) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
};

const removeScratch = async (scratch: string) => {
  try {
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    scratchToRetry.delete(scratch);
  } catch {
    if (!scratchToRetry.has(scratch)) console.warn(`[guests] Could not remove ${path.basename(scratch)}`);
    scratchToRetry.add(scratch);
  }
};

type RemoteManifest = { ok: true; text: string } | { ok: false; error: 'fetch-failed' | 'invalid-manifest' };

const MANIFEST_ENTRY = /^\d+ blob ([0-9a-f]+)\tpackage\.json$/;

const readRemoteManifest = async (
  origin: GitOrigin,
  { gitBinary, gitAccounts, timeoutMs }: { gitBinary: string | undefined; gitAccounts: GuestGitAccounts | undefined; timeoutMs: number },
): Promise<RemoteManifest> => {
  await removeAbandonedScratch();
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), `${SCRATCH_PREFIX}${process.pid}-`)).catch(() => null);
  if (!scratch) {
    return { ok: false, error: 'fetch-failed' };
  }
  const repo = ['--git-dir', scratch];
  const remoteName = `update-${crypto.randomUUID()}`;
  const local = { gitBinary, cwd: scratch, timeoutMs };
  const remoteGit = async (args: string[], capture = false) => {
    const network = await prepareGuestGitNetwork(origin.url, { gitIdentityId: origin.gitIdentityId, gitAccounts, timeoutMs }).catch(() => null);
    if (!network) return null;
    try {
      return await runGitNetwork([...network.args, '-c', 'protocol.version=2', ...repo, ...args], {
        ...local, capture, env: network.env, baseEnv: network.baseEnv,
      });
    } finally {
      await network.release?.();
    }
  };
  try {
    const created = await runGit([...repo, 'init', '--quiet', '--bare', '--template='], local);
    if (!created.ok || !(await runGit([...repo, 'remote', 'add', '--', remoteName, origin.url], local)).ok) {
      return { ok: false, error: 'fetch-failed' };
    }
    const fetched = await remoteGit(
      ['fetch', '--quiet', '--no-tags', '--depth', '1', '--filter=blob:none', '--', remoteName, origin.ref ?? 'HEAD'],
    );
    if (!fetched?.ok) {
      return { ok: false, error: 'fetch-failed' };
    }
    const entry = await runGit([...repo, 'ls-tree', 'FETCH_HEAD', '--', 'package.json'], { ...local, capture: true });
    const blob = entry.ok ? MANIFEST_ENTRY.exec(entry.stdout.trim())?.[1] : undefined;
    if (!blob) {
      return { ok: false, error: 'invalid-manifest' };
    }
    const shown = await remoteGit(['cat-file', 'blob', blob], true);
    return shown?.ok ? { ok: true, text: shown.stdout } : { ok: false, error: 'fetch-failed' };
  } finally {
    await removeScratch(scratch);
  }
};

const runGuestUpdateCheck = async ({ guest, origin, gitBinary, gitAccounts, timeoutMs = CHECK_TIMEOUT_MS, persistPath }: CheckInput): Promise<CheckResult> => {
  if (!origin?.url) {
    return { available: false, error: 'not-git' };
  }
  if (!guest.version) {
    return { available: false, error: 'invalid-manifest' };
  }
  await removeKilledFetchLeftovers(guest.packageRoot, gitBinary, persistPath);
  const remote = await readRemoteManifest(origin, { gitBinary, gitAccounts, timeoutMs });
  if (!remote.ok) {
    return { available: false, error: remote.error };
  }
  const parsed = parseManifestJson(remote.text);
  if (!parsed.ok || !parsed.version) {
    return { available: false, error: 'invalid-manifest' };
  }
  const order = compareSemver(guest.version, parsed.version);
  if (order === null) {
    return { available: false, error: 'invalid-manifest' };
  }
  if (order >= 0) {
    return { available: false, version: parsed.version };
  }
  return {
    available: true,
    version: parsed.version,
    requested: requestedGuestCapabilities(parsed.manifest.contributes),
  };
};

const updateCache = new Map<string, Map<string, { checkedAt: number; version: string | undefined; result: CheckResult }>>();

const cacheFor = (persistPath: string) => {
  let byGuest = updateCache.get(persistPath);
  if (!byGuest) {
    byGuest = new Map();
    updateCache.set(persistPath, byGuest);
  }
  return byGuest;
};

export const clearGuestUpdateCache = (persistPath?: string, guestId?: string) => {
  if (!persistPath) {
    updateCache.clear();
    return;
  }
  if (guestId === undefined) {
    updateCache.delete(persistPath);
    return;
  }
  updateCache.get(persistPath)?.delete(guestId);
};

export const getCachedGuestUpdate = (persistPath: string, guest: Pick<GuestRecord, 'id' | 'version'>) => {
  const entry = updateCache.get(persistPath)?.get(guest.id);
  return entry?.result.available && entry.version === guest.version ? { version: entry.result.version } : null;
};

export const withGuestUpdate = <T extends GuestRecord>(guest: T, persistPath: string) => {
  const update = getCachedGuestUpdate(persistPath, guest);
  return update ? { ...guest, update } : guest;
};

const isCheckoutUnchanged = async (guest: GuestRecord, origin: GitOrigin, persistPath: string) => {
  const store = await readExtensionStore(persistPath);
  const root = guest.packageRoot;
  const saved = store.gitOrigins[root];
  if (!store.paths.includes(root) || store.sources[root] !== 'git'
    || saved?.url !== origin.url || saved.ref !== origin.ref || saved.gitIdentityId !== origin.gitIdentityId) {
    return false;
  }
  const raw = await fs.readFile(path.join(root, 'package.json'), 'utf8').catch(() => null);
  const current = raw === null ? null : parseManifestJson(raw);
  return !!current?.ok && current.manifest.contributes.panel.id === guest.id && current.version === guest.version;
};

export const checkAllGuestUpdates = async ({ persistPath, force = false, gitBinary, gitAccounts, now = Date.now() }: { persistPath: string; force?: boolean; gitBinary?: string; gitAccounts?: GuestGitAccounts | undefined; now?: number }) => {
  const guests = await listInstalledGuests({ persistPath });
  const byGuest = cacheFor(persistPath);
  await Promise.all(guests.map(async (guest) => {
    if (guest.source !== 'git' || !guest.gitOrigin) {
      byGuest.delete(guest.id);
      return;
    }
    const cached = byGuest.get(guest.id);
    if (!force && cached && cached.version === guest.version && now - cached.checkedAt < UPDATE_CHECK_TTL_MS) {
      return;
    }
    const result = await checkGuestUpdate({ guest, origin: guest.gitOrigin, gitBinary, gitAccounts, persistPath });
    if (!await isCheckoutUnchanged(guest, guest.gitOrigin, persistPath)) {
      invalidateGuestCatalog(persistPath);
      return;
    }
    if (result.available || result.error !== 'fetch-failed') {
      byGuest.set(guest.id, { checkedAt: now, version: guest.version, result });
    }
  }));
  const updates: Record<string, { version: string }> = {};
  for (const guest of await listInstalledGuests({ persistPath })) {
    const update = getCachedGuestUpdate(persistPath, guest);
    if (update) {
      updates[guest.id] = update;
    }
  }
  return updates;
};

const removeDir = async (dir: string) => {
  await fs.rm(dir, { recursive: true, force: true });
};

type UpdateResult =
  | { ok: true; id: string }
  | { ok: false; code: string; required?: string };

export const updateGuest = async ({ guest, origin, persistPath, openchamberVersion, gitBinary, gitAccounts }: { guest: GuestRecord; origin: GitOrigin | undefined; persistPath: string; openchamberVersion?: string | undefined; gitBinary?: string; gitAccounts?: GuestGitAccounts | undefined }): Promise<UpdateResult> => {
  if (guest.source !== 'git' || !origin?.url || !isCopiedGuestRoot(guest.packageRoot, persistPath)) {
    return { ok: false, code: 'not-git' };
  }
  const copies = guestCopiesDir(persistPath);
  await fs.mkdir(copies, { recursive: true });
  const staging = path.join(copies, `.tmp-${guest.id}-${crypto.randomBytes(6).toString('hex')}`);
  let packageRoot;
  try {
    const cloned = await cloneGitRepository(origin.url, staging, { gitBinary, ref: origin.ref, gitIdentityId: origin.gitIdentityId, gitAccounts });
    if (!cloned.ok) {
      await removeDir(staging);
      return cloned;
    }
    packageRoot = await unwrapGuestRoot(staging);
    const inspected = await inspectGuestPackage(packageRoot, { openchamberVersion });
    if (!inspected.ok) {
      await removeDir(staging);
      return inspected;
    }
    if (inspected.guest.id !== guest.id) {
      await removeDir(staging);
      return { ok: false, code: 'invalid-manifest' };
    }
    if (enterpriseBlockedCapabilities(inspected.guest, { source: 'git', gitUrl: origin.url }).length > 0) {
      await removeDir(staging);
      return { ok: false, code: 'enterprise-mode' };
    }
  } catch {
    await removeDir(staging);
    return { ok: false, code: 'clone-failed' };
  }

  let detached: string[] = [];
  try {
    return await withGuestCheckoutLock<UpdateResult>(persistPath, async () => {
      if (!await isCheckoutUnchanged(guest, origin, persistPath)) return { ok: false, code: 'swap-failed' };
      const portable = await gitExtensionSource(packageRoot, origin.url, origin.ref, gitBinary);
      await updateExtensionStore(persistPath, (current) => {
        const saved = current.portableSources?.[guest.packageRoot];
        if (!saved) return null;
        const portableSources = { ...current.portableSources, [guest.packageRoot]: { ...saved, pinPending: true as const } };
        return { ...current, portableSources };
      });
      await stopGuestService(guest.id);
      const swapped = await swapGuestCheckout(guest, copies, packageRoot);
      detached = await detachedCheckouts(persistPath);
      invalidateGuestCatalog(persistPath);
      if (!swapped) {
        if (portable) await repairPendingGuestPins(persistPath, gitBinary);
        return { ok: false, code: 'swap-failed' };
      }
      if (portable) await updateExtensionStore(persistPath, (current) => withPinnedGuestSource(current, guest.packageRoot, guest.id, portable), 'user');
      clearGuestUpdateCache(persistPath, guest.id);
      return { ok: true, id: guest.id };
    });
  } catch {
    return { ok: false, code: 'swap-failed' };
  } finally {
    await discardDetached([...detached, staging]);
  }
};
