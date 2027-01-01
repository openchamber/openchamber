import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GUEST_BLOCK_RESERVED_NAMES, GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION, isGuestApproved, parseOpenChamberVersion, requestedGuestCapabilities, resolveOpenCodePluginEntry } from '@openchamber/sdk';

import { listInstalledGuests } from './catalog.js';
import { resolveOpenCodePluginFolder } from './opencode-plugin.js';
import {
  flushPendingGuestPluginSecretDeletions,
  guestPluginOptionsPersistPathFromExtensions,
  readGuestPluginOptionsStore,
  readGuestPluginSecretOptions,
  rememberGuestPluginSecretKeys,
  resolveEffectivePluginOptions,
} from './opencode-plugin-options.js';
import { writePluginSecretBindings, type PluginSecretBinding, type PluginSecretMarker } from './plugin-secret-vault.js';
import { withGuestCheckoutLock } from './persist.js';
import type { GuestBlockContribution, OpenCodePluginOptionsObject } from '@openchamber/sdk';
import type { ManagedPluginEntry } from '../opencode/managed-plugin-config.js';
import type { GuestRecord } from './contracts.js';
import type { PluginSecretVault } from './plugin-secret-vault.js';


const AUTHORING_SKILL_NAME = 'openchamber-extensions';
const AUTHORING_SKILL_SOURCE = fileURLToPath(new URL('./authoring/skill.txt', import.meta.url));

export const EXTENSION_AUTHORING_COMMAND = 'new-extension';

const isActive = (guest: GuestRecord) => guest.enabled !== false
  && isGuestApproved({ requested: requestedGuestCapabilities(guest), granted: guest.capabilityGrants ?? [] });

const blockSignature = (block: GuestBlockContribution) => `${block.name}(${block.args.map((arg) => `${arg}: ${block.jsonArgs?.includes(arg) ? 'json' : 'string'}`).join(', ')})`;

export const describeExtensionBlocks = (guests: GuestRecord[]) => {
  const blocks = new Map<string, GuestBlockContribution>();
  for (const block of guests.flatMap((guest) => guest.blocks ?? [])) {
    if (!GUEST_BLOCK_RESERVED_NAMES.includes(block.name) && !blocks.has(block.name)) blocks.set(block.name, block);
  }
  const lines = [...blocks.values()].map((block) => `${blockSignature(block)}: ${block.description}`);
  if (lines.length === 0) return '';
  const asking = [...blocks.values()].filter((block) => block.answers).map((block) => block.name);
  return [
    'More UI block components, from the user\'s extensions. An Item like any other, each draws itself:',
    ...lines,
    ...(asking.length > 0
      ? [`To ask the user, when its description fits, use ${asking.join(' or ')} in a reply block: it takes the answer itself, in place of Choice, the question tool or a page with awaitAnswer.`]
      : []),
  ].join('\n');
};

type AgentContextOptions = {
  instructions: { forDirectory: (directory: string | null, guestIds: Set<string>) => Promise<Array<{ guestId: string; text: string }>> };
  fsPromises?: Pick<typeof fs, 'realpath' | 'stat' | 'readFile'>;
  pluginSecretVault?: PluginSecretVault;
} & ({ persistPath: string; listGuests?: never } | { listGuests: () => Promise<GuestRecord[]>; persistPath?: never });

export const createGuestAgentContext = ({ listGuests, persistPath, instructions, fsPromises = fs, pluginSecretVault }: AgentContextOptions) => {
  const listCurrent = (underCheckoutLock: boolean): Promise<GuestRecord[]> => persistPath === undefined
    ? listGuests()
    : listInstalledGuests({ persistPath, underCheckoutLock });

  const optionsPath = persistPath ? guestPluginOptionsPersistPathFromExtensions(persistPath) : undefined;

  const readPluginOptions = async <T,>(read: (file: string) => Promise<T>, fallback: T): Promise<T> => {
    if (!optionsPath) return fallback;
    try {
      return await read(optionsPath);
    } catch (error) {
      console.warn('[guests] Could not read stored OpenCode plugin options:', error instanceof Error ? error.message : error);
      return fallback;
    }
  };

  const readContributions = async <T,>(read: (guests: GuestRecord[]) => Promise<T[]> | T[]): Promise<T[]> => {
    const collect = async (underCheckoutLock: boolean) => read(await listCurrent(underCheckoutLock).catch((): GuestRecord[] => []));
    if (persistPath === undefined) return collect(false);
    try {
      return await withGuestCheckoutLock(persistPath, () => collect(true));
    } catch {
      console.warn('[guests] Reading extensions without the checkout lock.');
      return collect(false);
    }
  };

  const instructionText = async (directory: string | null) => {
    let guests;
    try {
      guests = (await listCurrent(false)).filter(isActive);
    } catch {
      return null;
    }
    const allowed = new Set(guests.filter((guest) => guest.capabilityGrants?.includes('instructions')).map((guest) => guest.id));
    const texts = await instructions.forDirectory(directory, allowed).catch(() => null);
    if (texts === null) return null;
    const nameOf = new Map(guests.map((guest) => [guest.id, guest.name]));
    return [
      describeExtensionBlocks(guests),
      ...texts.map(({ guestId, text }) => `From the extension ${nameOf.get(guestId) ?? guestId}:\n${text}`),
    ].filter(Boolean).join('\n\n');
  };

  const skillDirectories = () => readContributions((guests) => guests
    .filter((guest): guest is GuestRecord & { skills: string } => !!(isActive(guest) && guest.skills && guest.capabilityGrants?.includes('skills')))
    .map((guest) => path.resolve(guest.packageRoot, guest.skills)));

  const pluginDirectories = () => readContributions(async (guests) => {
    const directories: string[] = [];
    for (const guest of guests) {
      if (!isActive(guest) || !guest.opencodePlugin || !guest.capabilityGrants?.includes('opencodePlugin')) continue;
      const entry = resolveOpenCodePluginEntry(guest.opencodePlugin);
      if (!entry) continue;
      const directory = await resolveOpenCodePluginFolder(fsPromises, guest.packageRoot, entry);
      if (directory) directories.push(directory);
    }
    return directories;
  });

  const pluginEntries = (revisions?: Map<string, string>) => readContributions<ManagedPluginEntry>(async (guests) => {
    const dataDir = optionsPath ? path.dirname(optionsPath) : null;
    const writeBindings = async (bindings: PluginSecretBinding[]): Promise<boolean> => {
      if (!dataDir) return bindings.length === 0;
      try {
        await writePluginSecretBindings(dataDir, bindings);
        return true;
      } catch (error) {
        console.warn('[guests] Could not write OpenCode plugin secret bindings:', error instanceof Error ? error.message : error);
        return false;
      }
    };
    if (optionsPath) {
      await flushPendingGuestPluginSecretDeletions(optionsPath, pluginSecretVault).catch((error) => {
        console.warn('[guests] Could not flush pending OpenCode plugin secret deletions:', error instanceof Error ? error.message : error);
      });
    }
    const activePlugins = guests.filter((guest) => (
      isActive(guest) && Boolean(guest.opencodePlugin) && guest.capabilityGrants?.includes('opencodePlugin')
    ));
    if (activePlugins.length === 0) {
      await writeBindings([]);
      return [];
    }
    const storedByGuest = await readPluginOptions<Record<string, OpenCodePluginOptionsObject>>(async (file) => (await readGuestPluginOptionsStore(file)).guests, {});
    const bindings: PluginSecretBinding[] = [];
    const pendingEntries: Array<{
      directory: string;
      options: OpenCodePluginOptionsObject;
      markers: Record<string, PluginSecretMarker>;
    }> = [];
    for (const guest of activePlugins) {
      const entry = resolveOpenCodePluginEntry(guest.opencodePlugin);
      if (!entry) continue;
      const directory = await resolveOpenCodePluginFolder(fsPromises, guest.packageRoot, entry);
      if (!directory) continue;
      const secretOptions = GUEST_OPENCODE_PLUGIN_OPTION_SUBSTITUTION.test(directory) || !optionsPath
        ? { markers: {}, binding: null }
        : await readPluginOptions(
          (file) => readGuestPluginSecretOptions(guest, directory, file, pluginSecretVault),
          { markers: {}, binding: null },
        );
      rememberGuestPluginSecretKeys(directory, Object.keys(secretOptions.markers));
      revisions?.set(guest.id, JSON.stringify([guest.revision ?? 0, secretOptions.binding?.fields]));
      if (secretOptions.binding) bindings.push(secretOptions.binding);
      pendingEntries.push({
        directory,
        options: resolveEffectivePluginOptions(guest, storedByGuest[guest.id]),
        markers: secretOptions.markers,
      });
    }
    const bindingsWritten = await writeBindings(bindings);
    return pendingEntries.map(({ directory, options, markers }): ManagedPluginEntry => {
      const effective = { ...options };
      if (bindingsWritten) Object.assign(effective, markers);
      return Object.keys(effective).length > 0 ? { package: directory, options: effective } : directory;
    });
  });

  return { instructionText, skillDirectories, pluginDirectories, pluginEntries };
};

const pinAuthoringSkill = (template: string, openchamberVersion = '') => {
  const core = parseOpenChamberVersion(openchamberVersion);
  return template
    .replaceAll('{{sdkVersion}}', core ? openchamberVersion : 'latest')
    .replaceAll('{{engineFloor}}', core ? `${core.major}.${core.minor}.${core.patch}` : '0.0.0');
};

export const materializeAuthoringSkill = async ({ fsPromises, instanceDir, openchamberVersion }: { fsPromises: typeof fs; instanceDir: string; openchamberVersion?: string | undefined }) => {
  const skillsRoot = path.join(instanceDir, 'skills');
  const directory = path.join(skillsRoot, AUTHORING_SKILL_NAME);
  const target = path.join(directory, 'SKILL.md');
  await fsPromises.mkdir(directory, { recursive: true });
  const template = await fsPromises.readFile(AUTHORING_SKILL_SOURCE, 'utf8');
  const skill = pinAuthoringSkill(template, openchamberVersion);
  const current = await fsPromises.readFile(target, 'utf8').catch(() => null);
  if (current !== skill) await fsPromises.writeFile(target, skill, 'utf8');
  return {
    skillsRoot,
    command: {
      description: 'Build an OpenChamber extension',
      template: `Read ${target} and follow it to build this extension:\n\n$ARGUMENTS`,
    },
  };
};
