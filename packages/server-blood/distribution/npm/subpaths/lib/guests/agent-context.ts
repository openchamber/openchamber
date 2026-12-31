import fs from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GUEST_BLOCK_RESERVED_NAMES, GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION, isGuestApproved, parseOpenChamberVersion,
  requestedGuestCapabilities, resolveOpenCodePluginEntry, type OpenCodePluginOptionsObject,
} from '@openchamber/sdk';
import { binding } from '../../native.js';
import { listInstalledGuests } from './catalog.js';
import { resolveOpenCodePluginFolder } from './opencode-plugin.js';
import {
  flushPendingGuestPluginSecretDeletions, guestPluginOptionsPersistPathFromExtensions, readGuestPluginOptionsStore,
  readGuestPluginSecretOptions, rememberGuestPluginSecretKeys, resolveEffectivePluginOptions,
} from './opencode-plugin-options.js';
import { writePluginSecretBindings, type PluginSecretBinding } from './plugin-secret-vault.js';
import { withGuestCheckoutLock } from './persist.js';
import type { GuestRecord } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/agent-context.js';

export const EXTENSION_AUTHORING_COMMAND = 'new-extension';
const describe = binding<(guests: GuestRecord[], names: Set<string>) => string>('spaces.describeBlocks');
export const describeExtensionBlocks: typeof API.describeExtensionBlocks = guests => describe(guests, new Set(GUEST_BLOCK_RESERVED_NAMES));
const active = (guest: GuestRecord) => guest.enabled !== false && isGuestApproved({
  requested: requestedGuestCapabilities(guest), granted: guest.capabilityGrants ?? [],
});
const source = fileURLToPath(new URL('./authoring/skill.txt', import.meta.url));
export const materializeAuthoringSkill: typeof API.materializeAuthoringSkill = async ({
  fsPromises, instanceDir, openchamberVersion = '',
}) => {
  const skillsRoot = join(instanceDir, 'skills');
  const folder = join(skillsRoot, 'openchamber-extensions');
  const path = join(folder, 'SKILL.md');
  await fsPromises.mkdir(folder, { recursive: true });
  const template = await fsPromises.readFile(source, 'utf8');
  const version = parseOpenChamberVersion(openchamberVersion);
  const floor = version ? `${version.major}.${version.minor}.${version.patch}` : '0.0.0';
  const contents = template.replaceAll('{{sdkVersion}}', version ? openchamberVersion : 'latest').replaceAll('{{engineFloor}}', floor);
  if (contents !== await fsPromises.readFile(path, 'utf8').catch(() => null)) await fsPromises.writeFile(path, contents, 'utf8');
  return { skillsRoot, command: { description: 'Build an OpenChamber extension',
    template: `Read ${path} and follow it to build this extension:\n\n$ARGUMENTS` } };
};
async function attempt<T>(task: () => Promise<T>, fallback: T, action = 'read stored OpenCode plugin options') {
  try { return await task(); }
  catch (error) {
    console.warn(`[guests] Could not ${action}:`, error instanceof Error ? error.message : error);
    return fallback;
  }
}
export const createGuestAgentContext: typeof API.createGuestAgentContext = ({
  listGuests, persistPath, instructions, fsPromises = fs, pluginSecretVault,
}) => {
  const file = persistPath ? guestPluginOptionsPersistPathFromExtensions(persistPath) : null;
  const list = (underCheckoutLock: boolean) => persistPath === undefined ? listGuests()
    : listInstalledGuests({ persistPath, underCheckoutLock });
  async function collect<T>(read: (guests: GuestRecord[]) => Promise<T[]> | T[]) {
    const run = async (locked: boolean) => read(await list(locked).catch(() => []));
    if (persistPath === undefined) return run(false);
    try { return await withGuestCheckoutLock(persistPath, () => run(true)); }
    catch {
      console.warn('[guests] Reading extensions without the checkout lock.');
      return run(false);
    }
  }
  async function instructionText(directory: string | null) {
    let guests: GuestRecord[];
    try { guests = (await list(false)).filter(active); }
    catch { return null; }
    const ids = new Set(guests.filter(item => item.capabilityGrants?.includes('instructions')).map(item => item.id));
    const rows = await instructions.forDirectory(directory, ids).catch(() => null);
    if (!rows) return null;
    const names = new Map(guests.map(item => [item.id, item.name]));
    return [describeExtensionBlocks(guests), ...rows.map(({ guestId, text }) =>
      `From the extension ${names.get(guestId) ?? guestId}:\n${text}`)].filter(Boolean).join('\n\n');
  }
  const plugins = (guests: GuestRecord[]) => guests.filter(item => active(item) && item.opencodePlugin &&
    item.capabilityGrants?.includes('opencodePlugin'));
  function folder(guest: GuestRecord) {
    const entry = resolveOpenCodePluginEntry(guest.opencodePlugin);
    return entry ? resolveOpenCodePluginFolder(fsPromises, guest.packageRoot, entry) : null;
  }
  const pluginEntries = () => collect(async guests => {
    if (file) await attempt(() => flushPendingGuestPluginSecretDeletions(file, pluginSecretVault), undefined,
      'flush pending OpenCode plugin secret deletions');
    const selected = plugins(guests);
    const saved: Record<string, OpenCodePluginOptionsObject> = file && selected.length
      ? await attempt(async () => (await readGuestPluginOptionsStore(file)).guests, {}) : {};
    const bindings: PluginSecretBinding[] = [];
    const entries = [];
    for (const guest of selected) {
      const directory = await folder(guest);
      if (!directory) continue;
      const secret = file && !GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION.test(directory)
        ? await attempt(() => readGuestPluginSecretOptions(guest, directory, file, pluginSecretVault), null) : null;
      const markers = secret?.markers ?? {};
      rememberGuestPluginSecretKeys(directory, Object.keys(markers));
      if (secret?.binding) bindings.push(secret.binding);
      entries.push({ directory, markers, options: resolveEffectivePluginOptions(guest, saved[guest.id]) });
    }
    const written = file ? await attempt(async () => {
      await writePluginSecretBindings(dirname(file), bindings);
      return true;
    }, false, 'write OpenCode plugin secret bindings') : !bindings.length;
    return entries.map(({ directory, markers, options }) => {
      const effective = { ...options };
      if (written) Object.assign(effective, markers);
      return Object.keys(effective).length ? { package: directory, options: effective } : directory;
    });
  });
  return {
    instructionText, pluginEntries,
    skillDirectories: () => collect(guests => guests.flatMap(item => active(item) && item.skills && item.capabilityGrants?.includes('skills')
      ? [resolve(item.packageRoot, item.skills)] : [])),
    pluginDirectories: () => collect(async guests => {
      const directories = [];
      for (const guest of plugins(guests)) {
        const directory = await folder(guest);
        if (directory) directories.push(directory);
      }
      return directories;
    }),
  };
};
