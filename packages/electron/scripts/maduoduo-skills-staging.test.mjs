import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  collectSkills,
  mergeSkills,
  readBuildProfileId,
  resolveV1SkillsRoot,
  stageSkills,
} from './maduoduo-skills-staging.mjs';

const makeRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-skills-staging-'));

const writeSkill = (root, name, marker = name) => {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `# ${marker}\n`, 'utf8');
  return dir;
};

test('collectSkills lists skill directories sorted and rejects invalid entries', () => {
  const root = makeRoot();
  writeSkill(root, 'beta');
  writeSkill(root, 'alpha');

  assert.deepEqual(
    collectSkills(root, 'test').map((skill) => skill.name),
    ['alpha', 'beta'],
  );
  assert.deepEqual(collectSkills(path.join(root, 'missing'), 'test'), []);
  fs.mkdirSync(path.join(root, 'no-entry'), { recursive: true });
  assert.throws(() => collectSkills(root, 'test'), /Invalid test skill directory: no-entry/);
});

test('mergeSkills appends internal skills and rejects name collisions', () => {
  const root = makeRoot();
  const v1 = [{ name: 'git', source: writeSkill(root, 'git') }];
  const internal = [{ name: 'dd-bridge', source: writeSkill(root, 'dd-bridge') }];

  assert.deepEqual(mergeSkills([...v1], internal).map((skill) => skill.name), ['git', 'dd-bridge']);
  assert.throws(
    () => mergeSkills([...v1], [{ name: 'git', source: writeSkill(root, 'git-internal', 'git') }]),
    /Internal skill "git" collides with a Maduoduo 1.0 skill/,
  );
});

test('resolveV1SkillsRoot supports flat and legacy package layouts', () => {
  const flat = makeRoot();
  fs.mkdirSync(path.join(flat, 'skills'), { recursive: true });
  assert.equal(resolveV1SkillsRoot(flat), path.join(flat, 'skills'));

  const legacy = makeRoot();
  fs.mkdirSync(path.join(legacy, 'maduoduo', 'darwin', 'skills'), { recursive: true });
  assert.equal(resolveV1SkillsRoot(legacy), path.join(legacy, 'maduoduo', 'darwin', 'skills'));

  assert.equal(resolveV1SkillsRoot(makeRoot()), null);
});

test('stageSkills replaces the output directory with the merged skill tree', () => {
  const root = makeRoot();
  const outputRoot = path.join(root, 'out');
  fs.mkdirSync(outputRoot, { recursive: true });
  fs.writeFileSync(path.join(outputRoot, 'stale.txt'), 'stale', 'utf8');
  const skills = [
    { name: 'git', source: writeSkill(root, 'git') },
    { name: 'dd-bridge', source: writeSkill(root, 'dd-bridge') },
  ];

  assert.equal(stageSkills(skills, outputRoot), 2);
  assert.equal(fs.existsSync(path.join(outputRoot, 'stale.txt')), false);
  assert.equal(fs.existsSync(path.join(outputRoot, 'git', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(outputRoot, 'dd-bridge', 'SKILL.md')), true);
});

test('readBuildProfileId reads the configured profile relative to the repo root', () => {
  const repoRoot = makeRoot();
  const electronRoot = path.join(repoRoot, 'packages', 'electron');
  fs.mkdirSync(path.join(electronRoot, 'build-profiles'), { recursive: true });
  fs.writeFileSync(path.join(electronRoot, 'build-profiles', 'internal.json'), '{"id":"internal"}', 'utf8');
  fs.writeFileSync(path.join(electronRoot, 'build-profiles', 'customer.json'), '{"id":"customer"}', 'utf8');

  assert.equal(readBuildProfileId({ electronRoot, environment: {} }), 'internal');
  assert.equal(
    readBuildProfileId({ electronRoot, environment: { MADUODUO_BUILD_CONFIG: 'packages/electron/build-profiles/customer.json' } }),
    'customer',
  );
  assert.equal(
    readBuildProfileId({ electronRoot, environment: { MADUODUO_BUILD_CONFIG: path.join(electronRoot, 'build-profiles', 'customer.json') } }),
    'customer',
  );
});
