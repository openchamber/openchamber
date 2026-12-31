import * as fs from 'node:fs/promises';
import { isAbsolute, join, resolve, sep } from 'node:path';
import * as sdk from '@openchamber/sdk';
import { parseManifestJson } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { readEnterprisePolicy } from '../enterprise-mode.js';
import { isReservedBuiltInId, readBuiltInRegistry } from './builtins.js';
import { recoverGuestCheckouts, recoverIdleGuestCheckouts } from './checkout-swap.js';
import { enterpriseBlockedCapabilities } from './enterprise.js';
import { effectiveGrants, guestGrantScope } from './grant-scope.js';
import { listRelativeGuestScriptHrefs, resolveGuestHtmlRelativePath } from './html-tokens.js';
import { hasErrorCode, hasErrorMessage, isString } from './input-guards.js';
import { pinLegacyInstallations } from './installation-owners.js';
import { toPublicInlineWidgets, toPublicLinks } from './links.js';
import { resolveOpenCodePluginFolder } from './opencode-plugin.js';
import { inspectGuestIconPacks, resolveGuestAssetPath } from './package-assets.js';
import { ensureGuestStorageIds, onExtensionStoreWrite, readExtensionStore, type ExtensionStore } from './persist.js';
import { buildPublicSocketBindings } from './sockets.js';
import type { GuestPackage, GuestRecord } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/catalog.js';
import type { InstalledGuest, PublicGuest } from '../../../contracts/lib/guests/catalog.js';
export type { InstalledGuest, PublicGuest };
export { resolveGuestServedFile } from './package-assets.js';

const copy = <T extends object>(value: T) => ({ ...value });
const populate = binding<(guest: GuestPackage, contributions: sdk.OpenChamberManifest['contributes'],
  clone: typeof copy, icons?: GuestPackage['iconPacks']) => GuestPackage>('spaces.catalogPackage');
const project = binding<(guest: GuestRecord, links: Parameters<typeof API.toPublicGuest>[1], clone: typeof copy,
  attach: ReturnType<typeof sdk.resolveAttachMode>, integration?: ReturnType<typeof sdk.toPublicIntegration>) =>
  PublicGuest>('spaces.catalogPublic');
export const hasGuestFrame = binding<typeof API.hasGuestFrame>('spaces.hasGuestFrame');
export function isGuestPanelId(value: Parameters<typeof API.isGuestPanelId>[0]): value is string {
  return isString(value) && /^[a-z][a-z0-9-]*$/.test(value);
}
export const resolveGuestPackageRoot: typeof API.resolveGuestPackageRoot = async input => {
  const path = `${input ?? ''}`;
  if (!isAbsolute(path) || path.includes('\0')) return null;
  try {
    const root = await fs.realpath(path);
    return (await fs.stat(root)).isDirectory() ? root : null;
  } catch { return null; }
};
async function scriptsReady(root: string, entry: string) {
  const file = await resolveGuestAssetPath(root, entry);
  if (!file) return false;
  for (const href of listRelativeGuestScriptHrefs(await fs.readFile(file, 'utf8'))) {
    const asset = resolveGuestHtmlRelativePath(entry, href);
    if (!asset?.endsWith('.js') || !await resolveGuestAssetPath(root, asset)) return false;
  }
  return true;
}
export const inspectGuestPackage: typeof API.inspectGuestPackage = async (root, { openchamberVersion, skipEngineCheck } = {}) => {
  const invalid = { ok: false, code: 'invalid-manifest' } as const;
  const missing = { ok: false, code: 'missing-build' } as const;
  const raw = await fs.readFile(join(root, 'package.json'), 'utf8').catch(() => null);
  if (raw === null) return invalid;
  const parsed = skipEngineCheck ? parseManifestJson(raw) : parseManifestJson(raw, { hostVersion: openchamberVersion ?? '' });
  if (!parsed.ok) return parsed.code === 'host-too-old' ? parsed : { ...invalid, reason: parsed.message };
  if (!skipEngineCheck && !parsed.version) return invalid;
  const { contributes: data, engines } = parsed.manifest;
  const { panel } = data;
  if (sdk.hasGuestPage(data) && !await resolveGuestAssetPath(root, panel.entry)) return invalid;
  if (panel.icon.toLowerCase().endsWith('.svg') && !await resolveGuestAssetPath(root, panel.icon)) return invalid;
  if (panel.entry && !await scriptsReady(root, panel.entry)) return missing;
  const guest: GuestPackage = { id: panel.id, name: panel.name, icon: panel.icon, packageRoot: root };
  if (panel.entry) guest.entry = panel.entry;
  if (panel.dock !== undefined) guest.entryDock = panel.dock;
  if (panel.size !== undefined) guest.entrySize = panel.size;
  if (panel.entry && panel.mobile === true) guest.entryMobile = true;
  const background = data.background?.entry;
  const attach = sdk.resolveAttachMode(data.attach);
  const attachEntry = sdk.resolveAttachEntry(data);
  const page = sdk.resolvePageEntry(data);
  const status = sdk.resolveStatusSectionEntry(data);
  const source = sdk.resolveStatusSectionSource(data);
  for (const entry of [background, attachEntry, page, status, ...(data.fileEditors ?? []).map(item => item.entry), ...(data.blocks ?? []).map(item => item.entry)]) {
    if (!entry) continue;
    if (!await resolveGuestAssetPath(root, entry)) return invalid;
    if (!await scriptsReady(root, entry)) return missing;
  }
  if (background) guest.backgroundEntry = background;
  if (parsed.version) guest.version = parsed.version;
  if (engines) guest.engines = engines;
  if (attach) guest.attach = attach;
  if (attachEntry) guest.attachEntry = attachEntry;
  if (page) {
    guest.pageEntry = page;
    if (data.page !== true && data.page?.title) guest.pageTitle = data.page.title;
    if (sdk.resolvePageMobile(data)) guest.pageMobile = true;
  }
  if (status) guest.statusEntry = status;
  if (source) guest.statusSource = source;
  const section = data.statusSection;
  if ((source || status) && section && section !== true) {
    if (section.title) guest.statusTitle = section.title;
    if (section.height !== undefined) guest.statusHeight = section.height;
    if (section.defaultExpanded !== undefined) guest.statusDefaultExpanded = section.defaultExpanded;
    if (section.requiresProject !== undefined) guest.statusRequiresProject = section.requiresProject;
  }
  for (const logo of new Set(Object.values(data.providerLogos ?? {}))) {
    const file = await resolveGuestAssetPath(root, logo);
    if (!file) return invalid;
    const { size } = await fs.stat(file);
    if (!size || size > sdk.GUEST_PROVIDER_LOGO_BYTES_MAX) return invalid;
  }
  const icons = data.iconPacks ? await inspectGuestIconPacks(root, data.iconPacks) : null;
  if (icons && !icons.ok) return icons;
  if (data.service && !await resolveGuestAssetPath(root, data.service.entry)) return missing;
  if (data.skills) {
    const base = await fs.realpath(root).catch(() => null);
    if (!base || !(await resolveGuestPackageRoot(resolve(base, data.skills)))?.startsWith(base + sep)) return invalid;
  }
  if (data.opencodePlugin) {
    const entry = sdk.resolveOpenCodePluginEntry(data.opencodePlugin);
    if (!entry || !await resolveOpenCodePluginFolder(fs, root, entry)) return { ok: false, code: 'invalid-opencode-plugin' };
  }
  return { ok: true, guest: populate(guest, data, copy, icons?.packs) };
};

const notes = new Map<string, string>();
export const setGuestConfigurationNote: typeof API.setGuestConfigurationNote = (id, message) => {
  if ((notes.get(id) ?? null) === message) return false;
  if (message === null) notes.delete(id);
  else notes.set(id, message);
  return true;
};
export const toPublicGuest: typeof API.toPublicGuest = (guest, settings = null) => {
  const row = project(guest, settings, copy, sdk.resolveAttachMode(guest.attach),
    guest.integration ? sdk.toPublicIntegration(guest.integration) : undefined);
  const granted = Array.isArray(guest.capabilityGrants) ? guest.capabilityGrants : [];
  const requested = sdk.requestedGuestCapabilities(guest);
  row.capabilities = { requested, granted };
  if (guest.storageId && requested.every(key => granted.includes(key))) row.storageId = guest.storageId;
  const service = sdk.toPublicService(guest.service, granted.includes('service'), guest.socketBindings);
  if (service) row.service = service;
  if (guest.sourceControl) row.sourceControl = sdk.toPublicSourceControl(guest.sourceControl);
  if (guest.sessionEvents) row.sessionEvents = sdk.toPublicSessionEvents(guest.sessionEvents);
  if (guest.waits) row.waits = sdk.toPublicWaits(guest.waits);
  if (guest.notifications) row.notifications = sdk.toPublicNotifications(guest.notifications);
  if (guest.tracker) row.tracker = sdk.toPublicTracker(guest.tracker);
  if (guest.quota) row.quota = sdk.toPublicQuota(guest.quota);
  if (guest.sessionControl) row.sessionControl = { content: guest.sessionControl.content === true };
  if (guest.instructions) row.instructions = true;
  if (guest.marks) row.marks = true;
  if (guest.skills) row.skills = true;
  if (guest.opencodePlugin) {
    row.opencodePlugin = true;
    const fields = sdk.resolveOpenCodePluginOptionFields(guest.opencodePlugin);
    if (fields.length) row.opencodePluginOptions = fields.map(field =>
      ({ ...field, ...(field.choices && { choices: field.choices.map(copy) }) }));
  }
  if (guest.mentions) row.mentions = { label: guest.mentions.label };
  if (guest.links) {
    try { row.links = toPublicLinks(guest.links); }
    catch (error) { console.warn(`[guests] links of ${guest.id} left out: ${hasErrorMessage(error) ? error.message ?? error : error}`); }
  }
  if (guest.inlineWidgets) {
    try { row.inlineWidgets = toPublicInlineWidgets(guest.inlineWidgets); }
    catch (error) { console.warn(`[guests] inline widgets of ${guest.id} left out: ${hasErrorMessage(error) ? error.message ?? error : error}`); }
  }
  const note = notes.get(guest.id);
  if (note) row.needsConfiguration = note;
  return row;
};

const builtIns = new Map<string, Awaited<ReturnType<typeof readBuiltInRegistry>>>();
const caches = new Map<string, { publication: string | null; expires: number; guests: InstalledGuest[] }>();
const versions = new Map<string, number>();
const revisions = new Map<string, Map<string, number>>();
const history = new Map<string, { guest: GuestPackage; unloaded: boolean }>();
const listeners = new Map<string, (id: string) => void>();
const remember = binding<(memory: typeof history, root: string, guest: GuestPackage | null, id: string) =>
  GuestPackage | null>('spaces.catalogRemember');
const version = (file: string) => versions.get(file) ?? 0;
export const invalidateGuestCatalog: typeof API.invalidateGuestCatalog = file => {
  for (const key of file ? [file] : caches.keys()) {
    versions.set(key, version(key) + 1);
    caches.delete(key);
  }
};
onExtensionStoreWrite(invalidateGuestCatalog);
export const registerBuiltInGuests: typeof API.registerBuiltInGuests = async ({ persistPath, root }) => {
  const registry = await readBuiltInRegistry(root);
  builtIns.set(persistPath, registry);
  invalidateGuestCatalog(persistPath);
  return () => {
    if (builtIns.get(persistPath) !== registry) return;
    builtIns.delete(persistPath);
    invalidateGuestCatalog(persistPath);
  };
};
export const lastLoadedGuestAt = (root: string) => history.get(root)?.guest ?? null;
export const isGuestPackageUnloaded = (root: string) => history.get(root)?.unloaded === true;
export const noteGuestPackageChanged: typeof API.noteGuestPackageChanged = (file, id) => {
  const current = revisions.get(file) ?? new Map<string, number>();
  current.set(id, (current.get(id) ?? 0) + 1);
  revisions.set(file, current);
  invalidateGuestCatalog(file);
};
export const onGuestCheckoutRecovered: typeof API.onGuestCheckoutRecovered = (file, listener) => {
  listeners.set(file, listener);
};

async function load(root: string) {
  const result = await inspectGuestPackage(root, { skipEngineCheck: true });
  return result.ok ? result.guest : null;
}
async function runtimeFields(guest: GuestPackage, store: ExtensionStore) {
  const sockets = guest.service?.permissions?.sockets;
  return {
    enabled: !store.disabledGuests[guest.id],
    notifyEnabled: store.notifyEnabledGuests?.[guest.id] === true,
    folders: store.guestFolders[guest.id],
    socketBindings: sockets?.length ? await buildPublicSocketBindings(sockets, store.serviceSocketOverrides[guest.id]) : undefined,
  };
}
async function readGuests(file: string, store: ExtensionStore) {
  const list: InstalledGuest[] = [];
  const descriptors: Parameters<typeof ensureGuestStorageIds>[1] = [];
  const seen = new Set<string>();
  const registry = builtIns.get(file);
  if (registry) {
    for (const entry of registry.extensions) {
      seen.add(entry.id);
      const root = await fs.realpath(join(registry.root, entry.directory)).catch(() => null);
      if (!root?.startsWith(registry.root + sep)) {
        console.warn(`Built-in extension is unavailable: ${entry.id}`);
        continue;
      }
      const guest = await load(root).catch(() => null);
      if (!guest || guest.id !== entry.id) {
        console.warn(`Built-in extension is invalid: ${entry.id}`);
        continue;
      }
      list.push({ ...guest, source: 'bundled', path: null, capabilityGrants: sdk.requestedGuestCapabilities(guest),
        ...await runtimeFields(guest, store) });
      descriptors.push({ id: guest.id, storedPath: null, builtIn: true });
    }
  }
  for (const storedPath of store.paths) {
    const id = store.installedIds?.[storedPath];
    if (!id) continue;
    const root = await resolveGuestPackageRoot(storedPath);
    if (!root) continue;
    const guest = remember(history, root, await load(root), id);
    if (!guest || seen.has(id) || isReservedBuiltInId(id)) continue;
    seen.add(id);
    const source = store.sources[root] ?? store.sources[storedPath] ?? 'path';
    const gitOrigin = source === 'git' ? store.gitOrigins[root] ?? store.gitOrigins[storedPath] : undefined;
    const pending = store.importedApprovals?.[id] && store.portableSources?.[storedPath]?.pinPending;
    const grants = pending ? [] : store.capabilityGrants[id] ?? [];
    list.push({ ...guest, source, path: root, gitOrigin,
      capabilityGrants: effectiveGrants(grants, store.capabilityScopes[id], guestGrantScope(guest)),
      ...await runtimeFields(guest, store), revision: revisions.get(file)?.get(id) ?? 0 });
    descriptors.push({ id, storedPath, builtIn: false });
  }
  try {
    const ids = descriptors.some(item => !store.storageIds?.[item.id])
      ? await ensureGuestStorageIds(file, descriptors) : store.storageIds;
    for (const guest of list) guest.storageId = ids?.[guest.id];
  } catch { console.warn('Guest storage identities are temporarily unavailable.'); }
  return list;
}
function applyPolicy(guests: InstalledGuest[]) {
  const policy = readEnterprisePolicy();
  if (!policy.enterpriseMode) return guests;
  return guests.map(guest => {
    const blocked = enterpriseBlockedCapabilities(guest, { source: guest.source, gitUrl: guest.gitOrigin?.url }, policy);
    if (!blocked.length) return guest;
    return { ...guest, capabilityGrants: guest.capabilityGrants.filter(cap => !blocked.includes(cap)), enterpriseBlocked: blocked };
  });
}
async function publicationOf(file: string) {
  try {
    const { ino, mtimeNs, ctimeNs, size } = await fs.stat(file, { bigint: true });
    return `${ino}:${mtimeNs}:${ctimeNs}:${size}`;
  } catch (error) {
    if (hasErrorCode(error) && error.code === 'ENOENT') return null;
    throw error;
  }
}
export async function listInstalledGuests({ persistPath: file, underCheckoutLock = false }: Parameters<typeof API.listInstalledGuests>[0]) {
  const cache = file && !underCheckoutLock ? caches.get(file) : undefined;
  const publication = await publicationOf(file);
  if (cache && cache.expires > Date.now() && cache.publication === publication && cache === caches.get(file)) {
    return applyPolicy(cache.guests);
  }
  let store = await readExtensionStore(file);
  const repair = Object.values(store.portableSources ?? {}).some(item => item.pinPending);
  const recover = underCheckoutLock ? recoverGuestCheckouts : recoverIdleGuestCheckouts;
  const recovered = await recover(file, repair);
  if (recovered.length) {
    store = await readExtensionStore(file);
    invalidateGuestCatalog(file);
    for (const id of recovered) listeners.get(file)?.(id);
  }
  const start = version(file);
  if (store.paths.some(root => !store.installedIds?.[root])) {
    await pinLegacyInstallations(file);
    store = await readExtensionStore(file);
  }
  const guests = await readGuests(file, store);
  if (!repair && file && version(file) === start) caches.set(file, { publication, guests, expires: Date.now() + 5000 });
  return applyPolicy(guests);
}
export async function findInstalledGuest(id: string, persistPath: string) {
  if (!isGuestPanelId(id)) return null;
  return (await listInstalledGuests({ persistPath })).find(guest => guest.id === id) ?? null;
}
export const hasAvailableGuestIcon: typeof API.hasAvailableGuestIcon = async (persistPath, id, pack, icon) => {
  const guest = (await listInstalledGuests({ persistPath })).find(item => item.id === id);
  if (!guest || guest.enabled === false || !sdk.isGuestApproved({
    requested: sdk.requestedGuestCapabilities(guest), granted: guest.capabilityGrants,
  })) return false;
  const icons = guest.iconPacks?.find(item => item.id === pack)?.icons;
  return !!icons && Object.hasOwn(icons, icon);
};
