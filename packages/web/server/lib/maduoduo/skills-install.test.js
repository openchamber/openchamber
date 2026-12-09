import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import {
  computeSkillsSignature,
  installMaduoduoSkills,
} from './skills-install.js';

const roots = [];
const warnings = [];
const logger = { warn: (message) => warnings.push(message) };

const makeRoot = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-skills-install-'));
  roots.push(root);
  return root;
};

const writeSkill = (root, name, content = name) => {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `# ${content}\n`, 'utf8');
  fs.writeFileSync(path.join(dir, 'data.txt'), `${content}-data`, 'utf8');
  return dir;
};

const listBackups = (skillsRoot) => {
  const parent = path.dirname(skillsRoot);
  return fs.readdirSync(parent).filter((name) => name.startsWith('.'));
};

afterEach(() => {
  warnings.length = 0;
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('Maduoduo skills install', () => {
  test('installs every bundled skill on a fresh profile', () => {
    const root = makeRoot();
    const sourceRoot = path.join(root, 'source');
    writeSkill(sourceRoot, 'git');
    writeSkill(sourceRoot, 'dd-bridge');
    const targetRoot = path.join(root, 'home', '.agents', 'skills');

    const result = installMaduoduoSkills({ sourceRoot, targetRoot, logger });

    expect(result).toMatchObject({ status: 'installed', installed: ['dd-bridge', 'git'], conflicts: [], failed: [], complete: true });
    expect(result.signature).toBe(computeSkillsSignature(sourceRoot));
    expect(fs.readFileSync(path.join(targetRoot, 'git', 'SKILL.md'), 'utf8')).toBe('# git\n');
    expect(listBackups(targetRoot)).toEqual([]);
  });

  test('skips the whole install when the stored signature matches', () => {
    const root = makeRoot();
    const sourceRoot = path.join(root, 'source');
    writeSkill(sourceRoot, 'git');
    const targetRoot = path.join(root, 'home', '.agents', 'skills');
    const signature = computeSkillsSignature(sourceRoot);

    const result = installMaduoduoSkills({ sourceRoot, targetRoot, installedSignature: signature, logger });

    expect(result).toMatchObject({ status: 'skipped', installed: [], skipped: ['git'], reason: 'signature-match', complete: true });
    expect(fs.existsSync(targetRoot)).toBe(false);
  });

  test('treats identical existing skills as installed without rewriting them', () => {
    const root = makeRoot();
    const sourceRoot = path.join(root, 'source');
    writeSkill(sourceRoot, 'git');
    const targetRoot = path.join(root, 'home', '.agents', 'skills');
    writeSkill(targetRoot, 'git');
    const oldTime = new Date(2020, 0, 1);
    fs.utimesSync(path.join(targetRoot, 'git'), oldTime, oldTime);

    const result = installMaduoduoSkills({ sourceRoot, targetRoot, logger });

    expect(result).toMatchObject({ status: 'skipped', installed: [], skipped: ['git'], conflicts: [], complete: true });
    expect(fs.statSync(path.join(targetRoot, 'git')).mtime.getFullYear()).toBe(2020);
  });

  test('fails explicitly on a conflicting skill and keeps installing the rest', () => {
    const root = makeRoot();
    const sourceRoot = path.join(root, 'source');
    writeSkill(sourceRoot, 'git');
    writeSkill(sourceRoot, 'dd-bridge', 'bundled');
    const targetRoot = path.join(root, 'home', '.agents', 'skills');
    writeSkill(targetRoot, 'dd-bridge', 'user-modified');

    const result = installMaduoduoSkills({ sourceRoot, targetRoot, logger });

    expect(result).toMatchObject({ status: 'partial', installed: ['git'], conflicts: ['dd-bridge'], failed: [], complete: false });
    expect(fs.readFileSync(path.join(targetRoot, 'dd-bridge', 'SKILL.md'), 'utf8')).toBe('# user-modified\n');
    expect(warnings).toEqual(['[maduoduo] Skill "dd-bridge" already exists with different content; left untouched']);
  });

  test('reports a missing source tree without writing a success signature', () => {
    const root = makeRoot();
    const result = installMaduoduoSkills({ sourceRoot: path.join(root, 'missing'), targetRoot: path.join(root, 'skills'), logger });

    expect(result).toMatchObject({ status: 'missing-source', complete: false, reason: 'no-skills' });
  });

  test('removes stale staging entries left by earlier runs', () => {
    const root = makeRoot();
    const sourceRoot = path.join(root, 'source');
    writeSkill(sourceRoot, 'git');
    const targetRoot = path.join(root, 'home', '.agents', 'skills');
    const parent = path.dirname(targetRoot);
    fs.mkdirSync(parent, { recursive: true });
    fs.mkdirSync(path.join(parent, '.git.tmp-1-1'), { recursive: true });
    fs.mkdirSync(path.join(parent, '.git.bak-1-1'), { recursive: true });

    const result = installMaduoduoSkills({ sourceRoot, targetRoot, logger });

    expect(result).toMatchObject({ status: 'installed', installed: ['git'] });
    expect(fs.existsSync(path.join(parent, '.git.tmp-1-1'))).toBe(false);
    expect(fs.existsSync(path.join(parent, '.git.bak-1-1'))).toBe(false);
  });

  test('changes the signature when a skill file changes', () => {
    const root = makeRoot();
    const sourceRoot = path.join(root, 'source');
    writeSkill(sourceRoot, 'git', 'v1');
    const first = computeSkillsSignature(sourceRoot);
    expect(computeSkillsSignature(sourceRoot)).toBe(first);

    writeSkill(sourceRoot, 'git', 'v2');
    expect(computeSkillsSignature(sourceRoot)).not.toBe(first);
  });
});
