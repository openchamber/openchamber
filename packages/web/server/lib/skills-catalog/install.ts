import fs from 'fs';
import os from 'os';
import path from 'path';

import { assertGitAvailable, looksLikeAuthError, runGit, sparseFolderPattern } from './git.js';
import { isInstallableSkillDir, skillDirRefusals } from './skill-dirs.js';
import { parseSkillRepoSource } from './source.js';
import { removeDirectory, removeStaleCatalogFolders } from './remove-directory.js';
import { markSkillInstallation, SKILL_INSTALLATION_MARKER } from './installed-skill-files.js';
import { OPENCODE_CONFIG_DIR } from '../opencode/config-files.js';
import type { CatalogGitOptions, GitResult } from './git.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';

interface CatalogCloneOptions extends Pick<CatalogGitOptions, 'identity' | 'credentialResolver'> {
  cloneUrl: string;
  tempDir: string;
  ref?: string | null;
}

type CatalogCloneResult = { ok: true } | { ok: false; error: GitResult };

export interface SkillsInstallOptions extends Pick<CatalogGitOptions, 'identity' | 'credentialResolver'> {
  source?: JsonValue | undefined;
  subpath?: JsonValue | undefined;
  defaultSubpath?: string;
  scope?: JsonValue | undefined;
  targetSource?: JsonValue | undefined;
  workingDirectory?: string | null;
  userSkillDir?: string | null;
  selections?: { skillDir?: JsonValue }[] | null | undefined;
  conflictPolicy?: JsonValue | undefined;
  conflictDecisions?: JsonObject | null | undefined;
  commit?: string;
  recordInstall?: (skill: InstalledSkill) => void;
  canPublish?: (target: string) => boolean;
}

export interface SkillInstallConflict {
  skillName: string;
  scope: 'user' | 'project';
  source: 'agents' | 'opencode';
}

export interface InstalledSkill extends SkillInstallConflict {
  skillDir: string;
  commit?: string;
  installationId?: string;
  contentDigest?: string;
}

export interface SkippedSkill {
  skillName: string;
  reason: string;
}

export type SkillsInstallResult = {
  ok: true;
  installed: InstalledSkill[];
  skipped: SkippedSkill[];
} | {
  ok: false;
  error: {
    kind: 'gitUnavailable' | 'unknown' | 'invalidSource' | 'conflicts' | 'authRequired' | 'networkError';
    message: string;
    conflicts?: SkillInstallConflict[];
  };
};

interface TargetSkillOptions {
  scope: 'user' | 'project';
  targetSource: string | undefined;
  workingDirectory: string | null | undefined;
  userSkillDir: string;
  skillName: string;
}

const isDefaultSubpath = (value: unknown): value is string => typeof value === 'string';

const SKILL_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/;

function normalizeUserSkillDir(userSkillDir: string | null | undefined) {
  if (!userSkillDir) return null;
  const legacySkillDir = path.join(OPENCODE_CONFIG_DIR, 'skill');
  const pluralSkillDir = path.join(OPENCODE_CONFIG_DIR, 'skills');
  if (userSkillDir === legacySkillDir) {
    if (fs.existsSync(legacySkillDir) && !fs.existsSync(pluralSkillDir)) return legacySkillDir;
    return pluralSkillDir;
  }
  return userSkillDir;
}

function validateSkillName(skillName: string) {
  if (skillName.length < 1 || skillName.length > 64) return false;
  return SKILL_NAME_PATTERN.test(skillName);
}

async function selectedSkillDir(repoDir: string, repoRelPosixPath: string) {
  let current = repoDir;
  for (const part of repoRelPosixPath.split('/')) {
    current = path.join(current, part);
    const stat = await fs.promises.lstat(current).catch(() => null);
    if (!stat) return { reason: 'SKILL.md not found in selected directory' };
    if (!stat.isDirectory()) return { reason: 'Selected skill path is not a plain directory' };
  }
  const [root, resolved] = await Promise.all([fs.promises.realpath(repoDir), fs.promises.realpath(current)]);
  const relative = path.relative(root, resolved);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return { reason: 'Selected skill path leaves the repository' };
  return { dir: resolved };
}

async function ensureDir(dirPath: string) {
  await fs.promises.mkdir(dirPath, { recursive: true });
}

async function copyDirectoryNoSymlinks(srcDir: string, dstDir: string) {
  const srcReal = await fs.promises.realpath(srcDir);
  await ensureDir(dstDir);

  const walk = async (currentSrc: string, currentDst: string): Promise<void> => {
    const entries = await fs.promises.readdir(currentSrc, { withFileTypes: true });
    for (const entry of entries) {
      if (currentSrc === srcDir && entry.name === SKILL_INSTALLATION_MARKER) continue;
      const nextSrc = path.join(currentSrc, entry.name);
      const nextDst = path.join(currentDst, entry.name);

      const stat = await fs.promises.lstat(nextSrc);
      if (stat.isSymbolicLink()) {
        throw new Error('Symlinks are not supported in skills');
      }

      const nextRealParent = await fs.promises.realpath(path.dirname(nextSrc));
      if (!nextRealParent.startsWith(srcReal)) {
        throw new Error('Invalid source path traversal detected');
      }

      if (stat.isDirectory()) {
        await fs.promises.mkdir(nextDst);
        await walk(nextSrc, nextDst);
        continue;
      }

      if (stat.isFile()) {
        await fs.promises.copyFile(nextSrc, nextDst, fs.constants.COPYFILE_EXCL);
        try {
          await fs.promises.chmod(nextDst, stat.mode & 0o777);
        } catch {
          continue;
        }
        continue;
      }
    }
  };

  await walk(srcDir, dstDir);
}

async function cloneRepo({ cloneUrl, identity, credentialResolver, tempDir, ref = null }: CatalogCloneOptions): Promise<CatalogCloneResult> {
  const branch = ref ? ['--branch', ref] : [];
  const preferred = ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', ...branch, cloneUrl, tempDir];
  const fallback = ['clone', '--depth', '1', '--no-checkout', ...branch, cloneUrl, tempDir];

  const options = { identity, credentialResolver, timeoutMs: 90_000 };
  const result = await runGit(preferred, options);
  if (result.ok) return { ok: true };
  if (looksLikeAuthError(`${result.stderr || ''}\n${result.message || ''}`)) {
    return { ok: false, error: result };
  }

  const fallbackResult = await runGit(fallback, options);
  if (fallbackResult.ok) return { ok: true };

  return {
    ok: false,
    error: fallbackResult,
  };
}

function getTargetSkillDir({ scope, targetSource, workingDirectory, userSkillDir, skillName }: TargetSkillOptions) {
  const source = targetSource === 'agents' ? 'agents' : 'opencode';

  if (scope === 'user') {
    if (source === 'agents') {
      return path.join(os.homedir(), '.agents', 'skills', skillName);
    }
    return path.join(userSkillDir, skillName);
  }

  if (!workingDirectory) {
    throw new Error('workingDirectory is required for project installs');
  }

  if (source === 'agents') {
    return path.join(workingDirectory, '.agents', 'skills', skillName);
  }

  return path.join(workingDirectory, '.opencode', 'skills', skillName);
}

export async function installSkillsFromRepository({
  source,
  subpath,
  defaultSubpath,
  identity,
  credentialResolver,
  scope,
  targetSource,
  workingDirectory,
  userSkillDir,
  selections,
  conflictPolicy,
  conflictDecisions,
  commit,
  recordInstall,
  canPublish,
}: SkillsInstallOptions = {}): Promise<SkillsInstallResult> {
  if (commit !== undefined && !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit)) {
    return { ok: false, error: { kind: 'invalidSource', message: 'Invalid skill commit' } };
  }
  const gitCheck = await assertGitAvailable();
  if (!gitCheck.ok) {
    return { ok: false, error: gitCheck.error };
  }

  const normalizedUserSkillDir = commit ? userSkillDir : normalizeUserSkillDir(userSkillDir);
  if (normalizedUserSkillDir) {
    userSkillDir = normalizedUserSkillDir;
  }

  if (!userSkillDir) {
    return { ok: false, error: { kind: 'unknown', message: 'userSkillDir is required' } };
  }

  if (scope !== 'user' && scope !== 'project') {
    return { ok: false, error: { kind: 'invalidSource', message: 'Invalid scope' } };
  }

  if (targetSource !== undefined && targetSource !== 'opencode' && targetSource !== 'agents') {
    return { ok: false, error: { kind: 'invalidSource', message: 'Invalid target source' } };
  }

  if (scope === 'project' && !workingDirectory) {
    return { ok: false, error: { kind: 'invalidSource', message: 'Project installs require a directory parameter' } };
  }

  const parsed = parseSkillRepoSource(source, { subpath });
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  const effectiveSubpath = parsed.effectiveSubpath || (isDefaultSubpath(defaultSubpath) && defaultSubpath.trim() ? defaultSubpath.trim() : null);
  void effectiveSubpath;

  const cloneUrl = identity?.transport === 'ssh' ? parsed.cloneUrlSsh : parsed.cloneUrlHttps;

  const requestedDirs = Array.isArray(selections)
    ? [...new Set(selections.map((s) => String(s?.skillDir || '')).filter(Boolean))]
    : [];
  if (requestedDirs.length === 0) {
    return { ok: false, error: { kind: 'invalidSource', message: 'No skills selected for installation' } };
  }
  if (!requestedDirs.every((dir) => isInstallableSkillDir(dir))) {
    return { ok: false, error: { kind: 'invalidSource', message: 'Invalid skill repository path' } };
  }

  const skillPlans = requestedDirs.map((skillDirPosix) => {
    const skillName = path.posix.basename(skillDirPosix);
    return { skillDirPosix, skillName, installable: validateSkillName(skillName) };
  });
  const selectedNames = new Map<string, number>();
  for (const { skillName } of skillPlans) {
    selectedNames.set(skillName, (selectedNames.get(skillName) ?? 0) + 1);
  }

  const conflicts: SkillInstallConflict[] = [];
  for (const plan of skillPlans) {
    if (!plan.installable || (selectedNames.get(plan.skillName) ?? 0) > 1) {
      continue;
    }

    const targetDir = getTargetSkillDir({ scope, targetSource, workingDirectory, userSkillDir, skillName: plan.skillName });
    if (fs.existsSync(targetDir)) {
      const decision = conflictDecisions?.[plan.skillName];
      const hasAutoPolicy = conflictPolicy === 'skipAll' || conflictPolicy === 'overwriteAll';
      if (!decision && !hasAutoPolicy) {
        conflicts.push({ skillName: plan.skillName, scope, source: targetSource === 'agents' ? 'agents' : 'opencode' });
      }
    }
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      error: {
        kind: 'conflicts',
        message: 'Some skills already exist in the selected scope',
        conflicts,
      },
    };
  }

  void removeStaleCatalogFolders();
  const tempBase = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'openchamber-skills-install-'));

  try {
    const cloned = commit
      ? await (async (): Promise<CatalogCloneResult> => {
        const initialized = await runGit(['-C', tempBase, 'init', ...(commit.length === 64 ? ['--object-format=sha256'] : [])], { timeoutMs: 15_000 });
        if (!initialized.ok) return { ok: false, error: initialized };
        const fetched = await runGit(['-C', tempBase, 'fetch', '--depth=1', '--', cloneUrl, commit], { identity, credentialResolver, timeoutMs: 90_000 });
        return fetched.ok ? { ok: true } : { ok: false, error: fetched };
      })()
      : await cloneRepo({ cloneUrl, identity, credentialResolver, tempDir: tempBase, ref: parsed.ref });
    if (!cloned.ok) {
      const msg = `${cloned.error?.stderr || ''}\n${cloned.error?.message || ''}`.trim();
      if (looksLikeAuthError(msg)) {
        return { ok: false, error: { kind: 'authRequired', message: 'Authentication required to access this repository' } };
      }
      return { ok: false, error: { kind: 'networkError', message: msg || 'Failed to clone repository' } };
    }

    const asPatterns = requestedDirs.some((dir) => /^[!\s]|\s$|[*?[\]]/.test(dir));
    await runGit(['-C', tempBase, 'sparse-checkout', 'init', asPatterns ? '--no-cone' : '--cone'], { timeoutMs: 15_000 });
    const setResult = await runGit(['-C', tempBase, 'sparse-checkout', 'set', ...(asPatterns ? requestedDirs.map(sparseFolderPattern) : requestedDirs)], { timeoutMs: 30_000 });
    if (!setResult.ok) {
      return { ok: false, error: { kind: 'unknown', message: setResult.stderr || setResult.message || 'Failed to configure sparse checkout' } };
    }

    const checkoutResult = await runGit(['-C', tempBase, 'checkout', '--force', commit ?? 'HEAD'], { identity, credentialResolver, timeoutMs: 60_000 });
    if (!checkoutResult.ok) {
      return { ok: false, error: { kind: 'unknown', message: checkoutResult.stderr || checkoutResult.message || 'Failed to checkout repository' } };
    }
    const head = await runGit(['-C', tempBase, 'rev-parse', 'HEAD'], { timeoutMs: 15_000 });
    const resolvedCommit = head.stdout?.trim();
    if (!head.ok || !resolvedCommit || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(resolvedCommit) || (commit !== undefined && commit !== resolvedCommit)) {
      return { ok: false, error: { kind: 'unknown', message: 'Could not verify the skill commit' } };
    }

    const refusals = await skillDirRefusals(runGit, tempBase, skillPlans.filter((plan) => plan.installable).map((plan) => plan.skillDirPosix));
    const installed: InstalledSkill[] = [];
    const skipped: SkippedSkill[] = [];

    for (const plan of skillPlans) {
      if (!plan.installable) {
        skipped.push({ skillName: plan.skillName, reason: 'Invalid skill name (directory basename)' });
        continue;
      }

      const selected = await selectedSkillDir(tempBase, plan.skillDirPosix);
      if (!('dir' in selected)) {
        skipped.push({ skillName: plan.skillName, reason: selected.reason });
        continue;
      }
      const refusal = refusals.get(plan.skillDirPosix);
      if (refusal) {
        skipped.push({ skillName: plan.skillName, reason: refusal });
        continue;
      }
      if ((selectedNames.get(plan.skillName) ?? 0) > 1) {
        skipped.push({ skillName: plan.skillName, reason: 'Multiple selected folders have this skill name' });
        continue;
      }
      const srcDir = selected.dir;

      const targetDir = getTargetSkillDir({ scope, targetSource, workingDirectory, userSkillDir, skillName: plan.skillName });
      const exists = fs.existsSync(targetDir);

      let decision = conflictDecisions?.[plan.skillName] || null;
      if (!decision) {
        if (exists && conflictPolicy === 'skipAll') decision = 'skip';
        if (exists && conflictPolicy === 'overwriteAll') decision = 'overwrite';
        if (!exists) decision = 'overwrite';
      }

      if (exists && decision === 'skip') {
        skipped.push({ skillName: plan.skillName, reason: 'Already installed (skipped)' });
        continue;
      }

      await ensureDir(path.dirname(targetDir));
      const staging = await fs.promises.mkdtemp(path.join(path.dirname(targetDir), '.skill-install-'));
      const staged = path.join(staging, 'next');
      const saved = path.join(staging, 'previous');
      let savedPrevious = false;
      let published = false;
      let committed = false;

      try {
        await copyDirectoryNoSymlinks(srcDir, staged);
        const entry: InstalledSkill = { skillName: plan.skillName, skillDir: plan.skillDirPosix, scope, source: targetSource === 'agents' ? 'agents' : 'opencode', commit: resolvedCommit };
        Object.assign(entry, markSkillInstallation(staged));
        if (canPublish && !canPublish(targetDir)) throw new Error('Installed skill changed during checkout');
        if (exists && decision === 'overwrite') {
          fs.renameSync(targetDir, saved);
          savedPrevious = true;
        }
        if (!exists && fs.lstatSync(targetDir, { throwIfNoEntry: false })) throw new Error('Skill directory appeared during checkout');
        fs.renameSync(staged, targetDir);
        published = true;
        recordInstall?.(entry);
        installed.push(entry);
        committed = true;
      } catch (error) {
        let reason = error instanceof Error ? error.message : 'Failed to copy skill files';
        try {
          if (published) {
            fs.renameSync(targetDir, staged);
            published = false;
          }
          if (savedPrevious) {
            fs.renameSync(saved, targetDir);
            savedPrevious = false;
          }
        } catch {
          reason = published
            ? `${reason}. The new copy could not be taken back; it stays in ${targetDir}${savedPrevious ? `, and the installed skill is kept in ${saved}` : ''}`
            : `${reason}. The installed skill could not be put back; it is kept in ${saved}`;
        }
        skipped.push({ skillName: plan.skillName, reason });
      } finally {
        if (!savedPrevious || committed) await removeDirectory(staging);
      }
    }

    return { ok: true, installed, skipped };
  } finally {
    await removeDirectory(tempBase);
  }
}
