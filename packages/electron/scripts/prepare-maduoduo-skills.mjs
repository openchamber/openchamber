import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  collectSkills,
  mergeSkills,
  readBuildProfileId,
  resolveV1SkillsRoot,
  stageSkills,
} from './maduoduo-skills-staging.mjs';

const electronRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(electronRoot, '..', '..');
const outputRoot = path.join(electronRoot, 'resources', 'maduoduo-runtime', 'skills');
const internalSkillsRoot = path.join(electronRoot, 'resources', 'maduoduo-internal-skills');
const defaultPackagePath = path.resolve(repoRoot, '..', 'maduoduo-installer', 'setup', 'maduoduo-darwin.tgz');
const packagePath = process.env.MADUODUO_V1_PACKAGE
  ? path.resolve(process.env.MADUODUO_V1_PACKAGE)
  : defaultPackagePath;

const REQUIRED_PROFILES = new Set(['customer', 'channel']);

const extractPackage = (archivePath, extractRoot) => {
  const isZip = archivePath.toLowerCase().endsWith('.zip');
  const command = isZip ? 'unzip' : 'tar';
  const args = isZip ? ['-qo', archivePath, '-d', extractRoot] : ['-xzf', archivePath, '-C', extractRoot];
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`[electron] Failed to extract Maduoduo 1.0 skill package: ${String(result.stderr || '').trim()}`);
  }
};

const internalSkills = collectSkills(internalSkillsRoot, 'internal');
const packageExists = fs.statSync(packagePath, { throwIfNoEntry: false })?.isFile() === true;

if (!packageExists) {
  const profileId = readBuildProfileId({ electronRoot });
  if (REQUIRED_PROFILES.has(profileId)) {
    throw new Error(
      `[electron] Maduoduo 1.0 skill package is required for the ${profileId} build: ${packagePath}. `
      + 'Place it there or set MADUODUO_V1_PACKAGE to a tgz/zip package.',
    );
  }
  stageSkills(internalSkills, outputRoot);
  console.log(`[electron] Maduoduo 1.0 package not found (${packagePath}); staged ${internalSkills.length} internal skills only`);
  process.exit(0);
}

const extractRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-v1-skills-'));
try {
  extractPackage(packagePath, extractRoot);
  const v1SkillsRoot = resolveV1SkillsRoot(extractRoot);
  if (!v1SkillsRoot) {
    throw new Error(`[electron] Maduoduo 1.0 package has no skills directory: ${packagePath}`);
  }
  const v1Skills = collectSkills(v1SkillsRoot, 'Maduoduo 1.0');
  if (v1Skills.length === 0) {
    throw new Error(`[electron] No Maduoduo 1.0 skills found in package: ${packagePath}`);
  }
  const v1Count = v1Skills.length;
  const merged = mergeSkills(v1Skills, internalSkills);
  stageSkills(merged, outputRoot);
  console.log(`[electron] staged ${merged.length} Maduoduo skills (${v1Count} from 1.0 package, ${internalSkills.length} internal): ${outputRoot}`);
} finally {
  fs.rmSync(extractRoot, { recursive: true, force: true });
}
