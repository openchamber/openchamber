import fs from 'node:fs/promises';
import { lstatSync } from 'node:fs';
import path from 'node:path';

import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';

import { serializeSkillWrite } from '../../opencode/skills.js';
import { installSkillsFromRepository } from '../../skills-catalog/install.js';
import { appendInstalledSources, readInstalledSources, removeInstalledSources } from '../../skills-catalog/installed-sources.js';
import { installedSkillDigest, readSkillInstallationId, removeSkillDirectories, restoreInterruptedSkillDelete } from '../../skills-catalog/installed-skill-files.js';
import type { ApplyResult, ItemBody, SyncAdapter } from '../contracts.js';
import { isPortableRepoSource } from './library-source.js';
import { globalListing, itemRevision, libraryDefaults, readLibraryItem, snapshotLibrary } from './library-store.js';
import type { AccountSyncServices } from './services.js';
import { createFileTreeAdapter, jsonItem, parseJsonItem, safeFileComponent, watchFolder } from './support.js';

const skillName = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const sourceText = z.string();
const installedSchema = z.strictObject({
  ref: z.string().refine((value) => !value.includes('#') && isPortableRepoSource(value)),
  sourceRef: z.string().regex(/^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]+$/).nullable(),
  skillDir: z.string().refine((value) => value.split('/').every((part) => safeFileComponent(part) && !part.startsWith('-'))),
  commit: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
});

const isMissing = (error: Error) => 'code' in error && error.code === 'ENOENT';

export const createSkillsAdapter = (
  { dataDir, homeDir, openCodeConfigDir }: Pick<AccountSyncServices, 'dataDir' | 'homeDir' | 'openCodeConfigDir'>,
  install = installSkillsFromRepository,
): SyncAdapter => {
  const root = path.join(openCodeConfigDir, 'skills');
  const legacy = path.join(openCodeConfigDir, 'skill');
  const agents = path.join(homeDir, '.agents', 'skills');
  const roots = [root, legacy, agents];
  const provenance = path.join(dataDir, 'skills-installed-sources.json');
  const readProvenance = () => readInstalledSources(provenance, true);
  const files = createFileTreeAdapter({
    namespace: 'skills',
    root,
    alternateRoots: [legacy, agents],
    include: (file) => {
      const [name, ...parts] = file.split('/');
      return name !== undefined && skillName.test(name) && parts.length > 0;
    },
  });
  const installed = async () => {
    const records = readProvenance();
    const items = new Map<string, ItemBody>();
    const targets = new Map<string, { folder: string; installationId: string; contentDigest: string; sourceId: string }>();
    const protectedNames = new Set<string>();
    const activeInstallations = new Set([...records.values()].flatMap((entries) => entries.flatMap((entry) => entry.installationId ? [entry.installationId] : [])));
    const folders = new Map<string, string>();
    for (const base of roots) {
      const stat = await fs.lstat(base).catch((error: Error) => { if (isMissing(error)) return null; throw error; });
      if (!stat) continue;
      if (!stat.isDirectory()) throw new Error('Skill root is not a directory');
      let entries = await fs.readdir(base, { withFileTypes: true });
      let restored = false;
      for (const entry of entries) {
        if (entry.isDirectory() && restoreInterruptedSkillDelete(base, entry.name, activeInstallations)) restored = true;
      }
      if (restored) entries = await fs.readdir(base, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || !skillName.test(entry.name)) continue;
        const folder = path.join(base, entry.name);
        const installationId = readSkillInstallationId(folder);
        if (!installationId) continue;
        protectedNames.add(entry.name);
        if (folders.has(installationId)) throw new Error('Two skill folders have the same installation marker');
        folders.set(installationId, folder);
      }
    }
    for (const [name, list] of records) {
      if (!skillName.test(name)) continue;
      const user = list.filter((entry) => entry.scope !== 'project');
      if (!user.length) continue;
      protectedNames.add(name);
      for (const entry of user) {
        const installationId = entry.installationId;
        const folder = installationId ? folders.get(installationId) : undefined;
        const contentDigest = sourceText.safeParse(entry.contentDigest);
        if (!folder || !installationId || !contentDigest.success) continue;
        if (targets.has(name) && targets.get(name)?.folder !== folder) throw new Error('Ambiguous installed skill directory');
        const source = sourceText.safeParse(entry.sourceRef);
        if (!source.success) continue;
        const [ref, sourceRef = null, ...rest] = source.data.split('#');
        if (rest.length) continue;
        const parsed = installedSchema.safeParse({ ref, sourceRef, skillDir: entry.skillDir, commit: entry.commit });
        if (parsed.success && path.posix.basename(parsed.data.skillDir) === name) {
          items.set(logicalKey(name), jsonItem(parsed.data));
          targets.set(name, { folder, installationId, contentDigest: contentDigest.data, sourceId: entry.sourceId });
        }
      }
    }
    return { items, protectedNames, targets };
  };
  const listUnlocked = async () => {
    const { items, protectedNames } = await installed();
    const listing = globalListing(items);
    const tree = await files.list();
    return {
      scopes: [{ id: 'global', complete: tree.scopes.every((scope) => scope.complete) }],
      items: [...listing.items, ...tree.items.filter((entry) => {
        const [name] = logicalKeyComponents(entry.key);
        return name !== undefined && !protectedNames.has(name);
      })],
    };
  };
  return {
    ...libraryDefaults,
    namespace: 'skills',
    list: () => serializeSkillWrite(listUnlocked),
    read: (key) => serializeSkillWrite(async () => {
      const { items, protectedNames } = await installed();
      const [name, part] = logicalKeyComponents(key);
      if (!part) return readLibraryItem(items, key);
      if (!name || protectedNames.has(name)) throw new Error('Installed skill files do not sync');
      return files.read(key);
    }),
    apply: (ops) => serializeSkillWrite(async () => {
      const results: ApplyResult[] = [];
      for (const op of ops) {
        const [name, part] = logicalKeyComponents(op.key);
        if (!name || !skillName.test(name) || op.scope !== 'global') {
          results.push({ key: op.key, result: 'rejected', reason: 'Invalid skill key' });
          continue;
        }
        const { items, targets, protectedNames } = await installed();
        if (part !== undefined) {
          if (protectedNames.has(name)) results.push({ key: op.key, result: 'deferred', reason: 'This machine has an installed skill with that name' });
          else results.push(...await files.apply([op]));
          continue;
        }
        const current = items.get(op.key);
        const target = targets.get(name);
        const occupied = roots.map((base) => lstatSync(path.join(base, name), { throwIfNoEntry: false }));
        if (protectedNames.has(name) && !current && occupied.some(Boolean)) {
          results.push({ key: op.key, result: 'deferred', reason: 'This installed skill has no portable commit record' });
          continue;
        }
        if ((current ? itemRevision(current) : null) !== op.expectedRevision) {
          results.push({ key: op.key, result: 'changed' });
          continue;
        }
        const unchanged = (directory: string) => {
          if (!target) return !lstatSync(directory, { throwIfNoEntry: false });
          if (directory !== target.folder || path.basename(directory) !== name) return false;
          try {
            return readSkillInstallationId(directory) === target.installationId && installedSkillDigest(directory) === target.contentDigest;
          } catch {
            return false;
          }
        };
        if (target && !unchanged(target.folder)) {
          results.push({ key: op.key, result: 'deferred', reason: 'Installed skill has local file edits' });
          continue;
        }
        if (op.type === 'delete') {
          if (target) {
            removeSkillDirectories([target.folder], () => removeInstalledSources(name, provenance, (entry) => entry.scope === 'project'));
          }
          results.push({ key: op.key, result: 'applied', revision: null });
          continue;
        }
        const ref = parseJsonItem(op.item, installedSchema);
        if (logicalKey(name) !== op.key || path.posix.basename(ref.skillDir) !== name) {
          results.push({ key: op.key, result: 'rejected', reason: 'Skill source does not match its key' });
          continue;
        }
        if (occupied.filter(Boolean).length > (current ? 1 : 0)) {
          results.push({ key: op.key, result: 'deferred', reason: 'A local skill already has that name' });
          continue;
        }
        const source = ref.sourceRef ? `${ref.ref}#${ref.sourceRef}` : ref.ref;
        const targetSource = target && path.dirname(target.folder) === agents ? 'agents' : 'opencode';
        const result = await install({
          source,
          scope: 'user',
          targetSource,
          userSkillDir: target && targetSource === 'opencode' ? path.dirname(target.folder) : root,
          commit: ref.commit,
          selections: [{ skillDir: ref.skillDir }],
          conflictPolicy: current ? 'overwriteAll' : 'skipAll',
          canPublish: unchanged,
          recordInstall: (entry) => appendInstalledSources([{
            ...entry, sourceId: target?.sourceId ?? 'direct', sourceRef: source,
          }], provenance),
        });
        results.push(result.ok && result.installed.some((entry) => entry.commit === ref.commit)
          ? { key: op.key, result: 'applied', revision: itemRevision(op.item) }
          : { key: op.key, result: 'deferred', reason: 'Could not install the synced skill commit' });
      }
      return results;
    }),
    watch(markDirty) {
      const stopFiles = files.watch(markDirty);
      const stopRecords = watchFolder(dataDir, markDirty, async () => JSON.stringify([...readProvenance()]));
      return () => { stopFiles(); stopRecords(); };
    },
    snapshot: (dir) => serializeSkillWrite(async () => {
      const { items, protectedNames } = await installed();
      for (const entry of (await files.list()).items) {
        const [name] = logicalKeyComponents(entry.key);
        if (name && !protectedNames.has(name)) items.set(entry.key, (await files.read(entry.key)).item);
      }
      await snapshotLibrary(dir, items);
    }),
  };
};
