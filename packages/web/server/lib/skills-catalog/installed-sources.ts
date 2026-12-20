import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const VERSION = 1;
const FILE_NAME = 'skills-installed-sources.json';

export interface InstalledSourceEntry {
  skillName: string;
  skillDir: string;
  sourceId: string;
  scope?: unknown;
  source?: unknown;
  sourceRef?: unknown;
  commit?: string;
  installationId?: string;
  directory?: string | undefined;
  contentDigest?: string;
}

const isInstalledSourceEntry = (value: unknown): value is InstalledSourceEntry =>
  value !== null && typeof value === 'object'
    && 'skillName' in value && typeof value.skillName === 'string' && Boolean(value.skillName.trim())
    && 'sourceId' in value && typeof value.sourceId === 'string' && Boolean(value.sourceId.trim())
    && 'skillDir' in value && typeof value.skillDir === 'string' && Boolean(value.skillDir.trim());

const isInstalledSourcesPayload = (value: unknown): value is { version: number; entries: unknown[] } =>
  value !== null && typeof value === 'object'
    && 'version' in value && value.version === VERSION
    && 'entries' in value && Array.isArray(value.entries);

const installedSourcesPath = () => path.join(
  process.env.OPENCHAMBER_DATA_DIR
    ? path.resolve(process.env.OPENCHAMBER_DATA_DIR)
    : path.join(os.homedir(), '.config', 'openchamber'),
  FILE_NAME,
);

const entryKey = (entry: InstalledSourceEntry) => JSON.stringify([entry.sourceId, entry.skillDir, entry.scope, entry.source, entry.directory]);

export const readInstalledSources = (target = installedSourcesPath(), strict = false) => {
  const byName = new Map<string, InstalledSourceEntry[]>();
  let payload: unknown;
  try {
    payload = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (error) {
    if (strict && !(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    return byName;
  }
  if (!isInstalledSourcesPayload(payload)) {
    if (strict) throw new Error('Invalid installed skill provenance');
    return byName;
  }
  for (const entry of payload.entries) {
    if (!isInstalledSourceEntry(entry)) {
      if (strict) throw new Error('Invalid installed skill provenance entry');
      continue;
    }
    const skillName = entry.skillName.trim();
    const list = byName.get(skillName) ?? [];
    list.push(entry);
    byName.set(skillName, list);
  }
  return byName;
};

export const appendInstalledSources = (entries: InstalledSourceEntry[], target = installedSourcesPath()) => {
  const valid = (Array.isArray(entries) ? entries : []).filter(isInstalledSourceEntry);
  if (valid.length === 0) return;

  const existing = readInstalledSources(target, true);
  const byName = new Map<string, InstalledSourceEntry[]>();
  for (const [name, list] of existing) byName.set(name, [...list]);

  for (const entry of valid) {
    const list = byName.get(entry.skillName) ?? [];
    const index = list.findIndex((held) => entryKey(held) === entryKey(entry)
      || (entry.commit && held.scope === entry.scope && held.source === entry.source
        && (entry.scope === 'user' || (entry.directory && held.directory === entry.directory))));
    if (index < 0) list.push(entry);
    else if (entry.commit) list[index] = entry;
    byName.set(entry.skillName, list);
  }

  writeEntries(target, [...byName.values()].flat());
};

export const removeInstalledSources = (skillName: string, target = installedSourcesPath(), keep?: (entry: InstalledSourceEntry) => boolean) => {
  const existing = readInstalledSources(target, true);
  const entries = existing.get(skillName);
  if (!entries) return;
  const kept = keep ? entries.filter(keep) : [];
  if (kept.length) existing.set(skillName, kept);
  else existing.delete(skillName);
  writeEntries(target, [...existing.values()].flat());
};

const writeEntries = (target: string, entries: InstalledSourceEntry[]) => {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify({ version: VERSION, entries }, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
};

export const isInstalledFromSource = <Directory>(provenanceByName: Map<string, InstalledSourceEntry[]>, skillName: string, sourceId: string, skillDir: Directory) => {
  const provenance = provenanceByName.get(skillName);
  return !provenance || provenance.length === 0
    || provenance.some((entry) => entry.sourceId === sourceId && entry.skillDir === skillDir);
};
