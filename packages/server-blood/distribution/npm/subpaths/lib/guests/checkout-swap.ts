import { randomBytes } from 'node:crypto';
import { access, lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { hasErrorCode } from './input-guards.js';
import { guestCopiesDir, readExtensionStore, updateExtensionStore, withGuestCheckoutLock, withPinnedGuestSource } from './persist.js';
import { gitExtensionSource } from './sync-source.js';
import type * as API from '../../../contracts/lib/guests/checkout-swap.js';

const name = z.string().min(1);
const journalSchema = z.object({ root: name, identity: name, parked: z.array(name) });
type Journal = z.output<typeof journalSchema>;
const pendingName = /^\.swap-([A-Za-z0-9._-]+)\.json$/;
const detachedName = /^\.(?:old|parked)-([a-z][a-z0-9-]*-[0-9a-f]{12})$/;
const guestName = /^(.+)-[0-9a-f]{12}$/;
const names = (dir: string) => readdir(dir).catch((): string[] => []);
const tokens = (files: string[]) => files.flatMap(file => pendingName.exec(file)?.[1] ?? []);
const artifacts = (dir: string, token: string) => ({
  file: join(dir, `.swap-${token}.json`), old: join(dir, `.old-${token}`), parked: join(dir, `.parked-${token}`),
});
type Artifacts = ReturnType<typeof artifacts>;
async function identity(path: string) {
  try {
    const info = await lstat(path, { bigint: true });
    return `${info.dev}:${info.ino}`;
  } catch (error) {
    if (hasErrorCode(error) && error.code === 'ENOENT') return null;
    throw error;
  }
}
async function load(file: string) {
  try { return journalSchema.parse(JSON.parse(await readFile(file, 'utf8'))); }
  catch { return null; }
}
async function save(file: string, journal: Journal) {
  const tmp = `${file}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(journal), 'utf8');
    await rename(tmp, file);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw error;
  }
}
async function park(from: string, to: string, paths: Artifacts, journal: Journal): Promise<void> {
  try { await rename(from, to); }
  catch (error) {
    if (process.platform !== 'win32' || !hasErrorCode(error) ||
      (error.code !== 'EPERM' && error.code !== 'EACCES' && error.code !== 'EBUSY')) throw error;
    const contents = await readdir(from, { withFileTypes: true });
    const dirs = contents.filter(item => item.isDirectory()).map(item => join(from, item.name));
    if (!dirs.length) throw error;
    const start = journal.parked.length;
    journal.parked.push(...dirs.map(path => relative(journal.root, path)));
    await save(paths.file, journal);
    await mkdir(paths.parked, { recursive: true });
    for (const [i, dir] of dirs.entries()) await park(dir, join(paths.parked, String(start + i)), paths, journal);
    await rename(from, to);
  }
}
async function finish(paths: Artifacts, journal: Journal) {
  const { root } = journal;
  let current = await identity(root);
  if (current === null && await identity(paths.old) !== null) {
    await rename(paths.old, root);
    current = await identity(root);
  }
  if (current === journal.identity) {
    const occupied: string[] = [];
    for (const [i, folder] of journal.parked.entries()) {
      const original = resolve(root, folder);
      const held = join(paths.parked, String(i));
      if (!original.startsWith(root + sep) || await identity(held) === null) continue;
      if (occupied.some(parent => original.startsWith(parent + sep))) continue;
      if (await identity(original) === null) await rename(held, original);
      else occupied.push(original);
    }
    if (occupied.length) throw new Error('A parked folder was recreated');
  } else if (current !== null && await identity(paths.old) !== null) {
    await access(join(root, 'package.json'));
  }
  await rm(paths.file, { force: true });
}
export const swapGuestCheckout: typeof API.swapGuestCheckout = async ({ packageRoot: root, id }, copies, staged) => {
  const paths = artifacts(copies, `${id}-${randomBytes(6).toString('hex')}`);
  const previous = await identity(root);
  if (previous === null) return false;
  const journal: Journal = { root, identity: previous, parked: [] };
  await save(paths.file, journal);
  try {
    await park(root, paths.old, paths, journal);
    await rename(staged, root);
  } catch {
    await finish(paths, journal).catch(() => console.warn(`[guests] Could not restore the previous checkout for ${id}; the next catalog read retries`));
    return false;
  }
  await rm(paths.file, { force: true }).catch(() => console.warn(`[guests] Could not remove the swap record for ${id}`));
  return true;
};
export const hasPendingSwap: typeof API.hasPendingSwap = async (file, id, root) => {
  const dir = guestCopiesDir(file);
  for (const token of tokens(await names(dir))) {
    const item = await load(artifacts(dir, token).file);
    if (item ? item.root === root : guestName.exec(token)?.[1] === id) return true;
  }
  return false;
};
export const isRestoredGuestCheckout: typeof API.isRestoredGuestCheckout = async (file, id, root) => {
  const dir = guestCopiesDir(file);
  for (const token of tokens(await names(dir))) {
    if (guestName.exec(token)?.[1] !== id) continue;
    const item = await load(artifacts(dir, token).file);
    if (item?.root === root && item.parked.length && item.identity === await identity(root).catch(() => null)) return true;
  }
  return false;
};
export const repairPendingGuestPins: typeof API.repairPendingGuestPins = async (file, gitBinary) => {
  const repaired: string[] = [];
  if (tokens(await names(guestCopiesDir(file))).length) return repaired;
  await updateExtensionStore(file, async current => {
    let updated = current;
    for (const [root, entry] of Object.entries(current.portableSources ?? {})) {
      const origin = current.gitOrigins[root];
      if (!entry.pinPending || !origin) continue;
      const source = await gitExtensionSource(root, origin.url, origin.ref, gitBinary);
      if (!source) continue;
      updated = await withPinnedGuestSource(updated, root, entry.id, source);
      repaired.push(entry.id);
    }
    return updated === current ? null : updated;
  });
  return repaired;
};
function within(parent: string, child: string) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`);
}
export const isGuestSwapArtifactPath: typeof API.isGuestSwapArtifactPath = async (file, root) => {
  const dir = await realpath(guestCopiesDir(file)).catch(() => null);
  return dir !== null && within(dir, root) && detachedName.test(relative(dir, root).split(sep)[0] ?? '');
};
export const detachedCheckouts: typeof API.detachedCheckouts = async file => {
  const dir = guestCopiesDir(file);
  const children = await names(dir);
  const active = new Set(tokens(children));
  const candidates = children.filter(child => {
    const token = detachedName.exec(child)?.[1];
    return token !== undefined && !active.has(token);
  });
  if (!candidates.length) return [];
  const base = await realpath(dir).catch(() => null);
  if (!base) return [];
  const store = await readExtensionStore(file).catch(() => null);
  if (!store) return [];
  const entries = await Promise.all(store.paths.map(async original => ({
    original, actual: await realpath(original).catch(() => original),
  })));
  return candidates.flatMap(child => {
    const root = join(dir, child);
    const canonical = join(base, child);
    return entries.some(({ original, actual }) => within(root, original) || within(canonical, actual)) ? [] : [root];
  });
};
export const discardDetached: typeof API.discardDetached = async paths => {
  for (const path of paths) {
    await rm(path, { force: true, recursive: true }).catch(() => console.warn(`[guests] Could not remove ${basename(path)}`));
  }
};
export const recoverGuestCheckouts: typeof API.recoverGuestCheckouts = async (file, repair = false) => {
  const dir = guestCopiesDir(file);
  const pending = tokens(await names(dir));
  const registered = new Set(pending.length ? (await readExtensionStore(file)).paths : []);
  const restored: string[] = [];
  for (const token of pending) {
    const paths = artifacts(dir, token);
    const journal = await load(paths.file);
    if (!journal) continue;
    try {
      if (!registered.has(journal.root)) await rm(paths.file, { force: true });
      else {
        await finish(paths, journal);
        restored.push(basename(journal.root));
      }
    } catch { console.warn(`[guests] Could not restore the previous checkout in ${basename(journal.root)}`); }
  }
  void discardDetached(await detachedCheckouts(file));
  return repair ? [...new Set([...restored, ...await repairPendingGuestPins(file)])] : restored;
};
export const recoverIdleGuestCheckouts: typeof API.recoverIdleGuestCheckouts = async (file, repair = false) => {
  if (!repair && !(await names(guestCopiesDir(file))).some(child => pendingName.test(child) || detachedName.test(child))) return [];
  return withGuestCheckoutLock(file, () => recoverGuestCheckouts(file, repair), { waitMs: 0 }).catch(() => []);
};
