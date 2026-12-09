import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isString } from '../shared/object-guards.js';

export const SKILL_ENTRY_FILENAME = 'SKILL.md';

export type SkillsInstallStatus = 'missing-source' | 'skipped' | 'installed' | 'partial';

export interface SkillsInstallResult {
  status: SkillsInstallStatus;
  installed: string[];
  skipped: string[];
  conflicts: string[];
  failed: string[];
  signature: string;
  complete: boolean;
  reason?: string;
}

export interface SkillsInstallOptions {
  sourceRoot: string;
  targetRoot?: string;
  installedSignature?: unknown;
  logger?: Pick<Console, 'warn'>;
}

interface SkillDirectory {
  name: string;
  path: string;
}

export const resolveSkillsInstallRoot = (home: string = os.homedir()): string => path.join(home, '.agents', 'skills');

export const resolveBundledSkillsRoot = (resourcesPath: string): string => path.join(resourcesPath, 'maduoduo-runtime', 'skills');

const listSkillDirectories = (root: string): SkillDirectory[] => {
  if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, path: path.join(root, entry.name) }))
    .filter((skill) => fs.existsSync(path.join(skill.path, SKILL_ENTRY_FILENAME)))
    .sort((left, right) => left.name.localeCompare(right.name));
};

const hashTree = (root: string): string => {
  const hash = createHash('sha256');
  const visit = (directory: string, prefix: string) => {
    const entries = fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath, relative);
      } else if (entry.isFile()) {
        hash.update(`f:${relative}:`);
        hash.update(fs.readFileSync(fullPath));
      } else if (entry.isSymbolicLink()) {
        hash.update(`l:${relative}:${fs.readlinkSync(fullPath)}`);
      }
    }
  };
  visit(root, '');
  return hash.digest('hex');
};

export const computeSkillsSignature = (sourceRoot: string): string => (
  listSkillDirectories(sourceRoot)
    .map((skill) => `${skill.name}=${hashTree(skill.path)}`)
    .join('|')
);

const copyTree = (sourcePath: string, targetPath: string) => {
  fs.mkdirSync(targetPath, { recursive: true });
  for (const entry of fs.readdirSync(sourcePath, { withFileTypes: true })) {
    const source = path.join(sourcePath, entry.name);
    const target = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      copyTree(source, target);
    } else if (entry.isFile()) {
      fs.copyFileSync(source, target);
      try {
        fs.chmodSync(target, fs.statSync(source).mode);
      } catch {
        void 0;
      }
    } else if (entry.isSymbolicLink()) {
      fs.symlinkSync(fs.readlinkSync(source), target, fs.statSync(source).isDirectory() ? 'dir' : 'file');
    }
  }
};

const removeStaleEntries = (parentDir: string, skillName: string) => {
  let entries;
  try {
    entries = fs.readdirSync(parentDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!entry.name.startsWith(`.${skillName}.tmp-`) && !entry.name.startsWith(`.${skillName}.bak-`)) continue;
    try {
      fs.rmSync(path.join(parentDir, entry.name), { recursive: true, force: true });
    } catch {
      void 0;
    }
  }
};

type SkillInstallOutcome = 'installed' | 'skip' | 'conflict' | 'failed';

const installSkill = (skill: SkillDirectory, targetRoot: string): SkillInstallOutcome => {
  const targetPath = path.join(targetRoot, skill.name);
  const existing = fs.statSync(targetPath, { throwIfNoEntry: false });
  if (existing) {
    if (!existing.isDirectory()) return 'conflict';
    try {
      return hashTree(targetPath) === hashTree(skill.path) ? 'skip' : 'conflict';
    } catch {
      return 'failed';
    }
  }

  const parentDir = path.dirname(targetRoot);
  removeStaleEntries(parentDir, skill.name);
  fs.mkdirSync(targetRoot, { recursive: true });
  const stagingPath = path.join(parentDir, `.${skill.name}.tmp-${process.pid}-${Date.now()}`);
  try {
    copyTree(skill.path, stagingPath);
    fs.renameSync(stagingPath, targetPath);
    return 'installed';
  } catch {
    try {
      fs.rmSync(stagingPath, { recursive: true, force: true });
    } catch {
      void 0;
    }
    return 'failed';
  }
};

export const installMaduoduoSkills = ({
  sourceRoot,
  targetRoot = resolveSkillsInstallRoot(),
  installedSignature,
  logger = console,
}: SkillsInstallOptions): SkillsInstallResult => {
  const skills = listSkillDirectories(sourceRoot);
  const signature = computeSkillsSignature(sourceRoot);
  if (skills.length === 0) {
    return { status: 'missing-source', installed: [], skipped: [], conflicts: [], failed: [], signature, complete: false, reason: 'no-skills' };
  }

  if (isString(installedSignature) && installedSignature === signature) {
    return {
      status: 'skipped',
      installed: [],
      skipped: skills.map((skill) => skill.name),
      conflicts: [],
      failed: [],
      signature,
      complete: true,
      reason: 'signature-match',
    };
  }

  const installed: string[] = [];
  const skipped: string[] = [];
  const conflicts: string[] = [];
  const failed: string[] = [];
  for (const skill of skills) {
    const outcome = installSkill(skill, targetRoot);
    if (outcome === 'installed') installed.push(skill.name);
    else if (outcome === 'skip') skipped.push(skill.name);
    else if (outcome === 'conflict') conflicts.push(skill.name);
    else failed.push(skill.name);
  }

  for (const name of conflicts) {
    logger.warn(`[maduoduo] Skill "${name}" already exists with different content; left untouched`);
  }
  for (const name of failed) {
    logger.warn(`[maduoduo] Skill "${name}" could not be installed`);
  }

  const complete = conflicts.length === 0 && failed.length === 0;
  return {
    status: complete ? (installed.length > 0 ? 'installed' : 'skipped') : 'partial',
    installed,
    skipped,
    conflicts,
    failed,
    signature,
    complete,
  };
};
