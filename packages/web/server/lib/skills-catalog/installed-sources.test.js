import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { appendInstalledSources, isInstalledFromSource, readInstalledSources, removeInstalledSources } from './installed-sources.js';
import { markSkillInstallation, removeSkillDirectories, restoreInterruptedSkillDelete } from './installed-skill-files.js';

let dataDir;
let previousDataDir;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-installed-sources-'));
  previousDataDir = process.env.OPENCHAMBER_DATA_DIR;
  process.env.OPENCHAMBER_DATA_DIR = dataDir;
});

afterEach(() => {
  if (previousDataDir === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
  else process.env.OPENCHAMBER_DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const entry = (overrides = {}) => ({
  skillName: 'skill-creator',
  skillDir: 'skills/skill-creator',
  scope: 'user',
  source: 'opencode',
  sourceId: 'acme',
  sourceRef: 'acme/skills',
  ...overrides,
});

describe('installed skill provenance registry', () => {
  it('retains unchecked metadata and the original untrimmed identity fields', () => {
    const raw = entry({ skillName: ' skill-creator ', sourceId: ' acme ', scope: 42, source: null, sourceRef: { raw: true } });
    fs.writeFileSync(path.join(dataDir, 'skills-installed-sources.json'), JSON.stringify({ version: 1, entries: [raw] }));

    expect(readInstalledSources().get('skill-creator')).toEqual([raw]);
    appendInstalledSources([entry({ skillName: 'other', skillDir: 'other' })]);
    expect(readInstalledSources().get('skill-creator')).toEqual([raw]);
  });

  it('round-trips entries keyed by skill name', () => {
    appendInstalledSources([entry(), entry({ skillName: 'other', sourceId: 'other', skillDir: 'skills/other' })]);

    const byName = readInstalledSources();
    expect(byName.get('skill-creator')).toHaveLength(1);
    expect(byName.get('skill-creator')[0]).toMatchObject({ sourceId: 'acme', skillDir: 'skills/skill-creator' });
    expect(byName.get('other')[0]).toMatchObject({ sourceId: 'other' });
  });

  it('adds a second source for the same name and dedupes a reinstall', () => {
    appendInstalledSources([entry()]);
    appendInstalledSources([entry()]);
    appendInstalledSources([entry({ sourceId: 'other', sourceRef: 'other/skills' })]);

    const entries = readInstalledSources().get('skill-creator');
    expect(entries).toHaveLength(2);
    expect(entries.map((held) => held.sourceId)).toEqual(['acme', 'other']);
  });

  it('treats a missing or malformed file as no provenance', () => {
    expect(readInstalledSources().size).toBe(0);

    fs.writeFileSync(path.join(dataDir, 'skills-installed-sources.json'), '{broken');
    expect(readInstalledSources().size).toBe(0);

    fs.writeFileSync(path.join(dataDir, 'skills-installed-sources.json'), JSON.stringify({ version: 99, entries: [entry()] }));
    expect(readInstalledSources().size).toBe(0);
  });

  it('ignores entries that are missing their identity', () => {
    appendInstalledSources([entry({ sourceId: '' }), { skillName: '', skillDir: 'x', sourceId: 'a' }, entry({ skillDir: '' })]);

    expect(readInstalledSources().size).toBe(0);
  });

  it('appends nothing when every entry is invalid', () => {
    appendInstalledSources([{ nope: true }]);

    expect(fs.existsSync(path.join(dataDir, 'skills-installed-sources.json'))).toBe(false);
  });

  it('forgets every entry of a deleted skill and keeps the rest', () => {
    appendInstalledSources([entry(), entry({ sourceId: 'other' }), entry({ skillName: 'kept', skillDir: 'skills/kept' })]);

    removeInstalledSources('skill-creator');

    const byName = readInstalledSources();
    expect(byName.has('skill-creator')).toBe(false);
    expect(byName.get('kept')).toHaveLength(1);
    expect(fs.readdirSync(dataDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('restores a staged directory when removing its provenance fails', () => {
    const directory = path.join(dataDir, 'skill-creator');
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, 'SKILL.md'), 'original');
    const registry = path.join(dataDir, 'skills-installed-sources.json');
    fs.writeFileSync(registry, '{broken');
    expect(() => removeSkillDirectories([directory], () => removeInstalledSources('skill-creator', registry))).toThrow();
    expect(fs.readFileSync(path.join(directory, 'SKILL.md'), 'utf8')).toBe('original');
    expect(fs.readFileSync(registry, 'utf8')).toBe('{broken');
  });

  it('restores an interrupted delete while its installation record is still live', () => {
    const folder = path.join(dataDir, 'skill-creator');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'SKILL.md'), 'original');
    const { installationId } = markSkillInstallation(folder);
    const staged = `.skill-deleted-8fecbcc3-32cb-48da-8a4c-a59f4dadbc17-${Buffer.from('skill-creator').toString('base64url')}`;
    fs.renameSync(folder, path.join(dataDir, staged));
    expect(restoreInterruptedSkillDelete(dataDir, staged, new Set())).toBe(false);
    expect(restoreInterruptedSkillDelete(dataDir, staged, new Set([installationId]))).toBe(true);
    expect(fs.readFileSync(path.join(folder, 'SKILL.md'), 'utf8')).toBe('original');
  });

  it('narrows the badge to recorded sources and falls back to the name without records', () => {
    appendInstalledSources([entry()]);
    const byName = readInstalledSources();

    expect(isInstalledFromSource(byName, 'skill-creator', 'acme', 'skills/skill-creator')).toBe(true);
    expect(isInstalledFromSource(byName, 'skill-creator', 'other', 'skills/skill-creator')).toBe(false);
    expect(isInstalledFromSource(byName, 'unrecorded', 'any', 'skills/unrecorded')).toBe(true);
  });
});
