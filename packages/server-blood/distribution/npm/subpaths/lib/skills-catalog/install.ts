import fs from 'node:fs';
import { chmod, copyFile, lstat, mkdir, mkdtemp, readdir, realpath } from 'node:fs/promises';
import os from 'node:os';
import { join, posix, sep } from 'node:path';
import { binding } from '../../native.js';
import { OPENCODE_CONFIG_DIR } from '../opencode/config-files.js';
import { assertGitAvailable, cloneRepo, looksLikeAuthError, runGit } from './git.js';
import { parseSkillRepoSource } from './source.js';
import { isInstallableSkillDir, repeatedNames, retrySkillCheckouts, selectedSkillDir, skillDirRefusals, sparseFolderPattern } from './skill-dirs.js';
import { removeDirectory, removeStaleCatalogFolders } from './remove-directory.js';
import { markSkillInstallation, SKILL_INSTALLATION_MARKER } from './installed-skill-files.js';
import type { InstalledSkill, SkillsInstallOptions, SkillsInstallResult, SkippedSkill, SkillInstallConflict } from '../../../contracts/lib/skills-catalog/install.js';

type Decision = 'new' | 'overwrite' | 'skip' | 'conflict';
const validName = binding<(name: string) => boolean>('catalog.validName');
const validCommit = binding<(commit: string) => boolean>('catalog.commit');
const checkScope = binding<(options: SkillsInstallOptions) => string | null>('catalog.installError');
const decide = binding<(exists: boolean, explicit: unknown, policy: unknown) => Decision>('catalog.decision');
const invalid = (message: string): SkillsInstallResult => ({ ok: false, error: { kind: 'invalidSource', message } });
const failed = (message: string): SkillsInstallResult => ({ ok: false, error: { kind: 'unknown', message } });

async function stage(source: string, dest: string, root = ''): Promise<void> {
  const resolved = await realpath(source);
  if (root && !resolved.startsWith(root + sep)) throw new Error('Invalid source path traversal detected');
  await mkdir(dest);
  for (const name of await readdir(source)) {
    if (!root && name === SKILL_INSTALLATION_MARKER) continue;
    const from = join(source, name);
    const to = join(dest, name);
    const info = await lstat(from);
    if (info.isSymbolicLink()) throw new Error('Symlinks are not supported in skills');
    if (await realpath(source) !== resolved) throw new Error('Invalid source path traversal detected');
    if (info.isDirectory()) await stage(from, to, root || resolved);
    if (info.isFile()) {
      await copyFile(from, to, fs.constants.COPYFILE_EXCL);
      await chmod(to, info.mode & 0o777).catch(() => undefined);
    }
  }
}

async function publish(
  root: string, directory: string, entry: InstalledSkill, options: SkillsInstallOptions,
  installed: InstalledSkill[], skipped: SkippedSkill[],
) {
  const { skillName } = entry;
  const path = join(root, skillName);
  const exists = fs.existsSync(path);
  const action = decide(exists, options.conflictDecisions?.[skillName], options.conflictPolicy);
  if (action === 'skip') {
    skipped.push({ skillName, reason: 'Already installed (skipped)' });
    return;
  }
  await mkdir(root, { recursive: true });
  const staging = await mkdtemp(join(root, '.skill-install-'));
  const ready = join(staging, 'next');
  const backup = join(staging, 'previous');
  let saved = false;
  let visible = false;
  let committed = false;
  try {
    await stage(directory, ready);
    Object.assign(entry, markSkillInstallation(ready));
    const { canPublish, recordInstall } = options;
    if (canPublish && !canPublish(path)) throw new Error('Installed skill changed during checkout');
    if (action === 'overwrite') {
      fs.renameSync(path, backup);
      saved = true;
    }
    if (!exists && fs.lstatSync(path, { throwIfNoEntry: false })) throw new Error('Skill directory appeared during checkout');
    fs.renameSync(ready, path);
    visible = true;
    recordInstall?.(entry);
    installed.push(entry);
    committed = true;
  } catch (error) {
    let reason = error instanceof Error ? error.message : 'Failed to copy skill files';
    try {
      if (visible) fs.renameSync(path, ready);
      visible = false;
      if (saved) fs.renameSync(backup, path);
      saved = false;
    } catch {
      reason += visible
        ? `. The new copy could not be taken back; it stays in ${path}${saved ? `, and the installed skill is kept in ${backup}` : ''}`
        : `. The installed skill could not be put back; it is kept in ${backup}`;
    }
    skipped.push({ skillName, reason });
  } finally {
    if (!saved || committed) await removeDirectory(staging);
  }
}

export async function installSkillsFromRepository(options: SkillsInstallOptions = {}): Promise<SkillsInstallResult> {
  const { scope, workingDirectory, identity, credentialResolver, commit, selections } = options;
  if (commit !== undefined && !validCommit(String(commit))) return invalid('Invalid skill commit');
  const available = await assertGitAvailable();
  if (!available.ok) return available;
  let root = options.userSkillDir;
  if (!root) return failed('userSkillDir is required');
  const issue = checkScope(options);
  if (issue) return invalid(issue);
  const source = options.targetSource === 'agents' ? 'agents' : 'opencode';
  const target: Pick<SkillInstallConflict, 'source' | 'scope'> = { source, scope: scope === 'project' ? 'project' : 'user' };
  if (scope === 'project' && workingDirectory) root = join(workingDirectory, `.${source}`, 'skills');
  else if (source === 'agents') root = join(os.homedir(), '.agents', 'skills');
  else if (!commit && root === join(OPENCODE_CONFIG_DIR, 'skill')) {
    const plural = join(OPENCODE_CONFIG_DIR, 'skills');
    if (!fs.existsSync(root) || fs.existsSync(plural)) root = plural;
  }
  const repo = parseSkillRepoSource(options.source, { subpath: options.subpath });
  if (!repo.ok) return repo;
  const dirs = [...new Set(Array.isArray(selections) ? selections.map(s => String(s?.skillDir || '')).filter(Boolean) : [])];
  if (!dirs.length) return invalid('No skills selected for installation');
  if (dirs.some(dir => !isInstallableSkillDir(dir))) return invalid('Invalid skill repository path');
  const plans = dirs.map(skillDir => ({ skillDir, skillName: posix.basename(skillDir) }));
  const repeated = repeatedNames(plans.map(plan => plan.skillName));
  const selected = plans.filter(plan => validName(plan.skillName));
  const eligible: string[] = [];
  const conflicts: SkillInstallConflict[] = [];
  for (const { skillName, skillDir } of selected) {
    if (repeated.has(skillName)) continue;
    eligible.push(skillDir);
    if (decide(fs.existsSync(join(root, skillName)), options.conflictDecisions?.[skillName], options.conflictPolicy) === 'conflict') {
      conflicts.push({ skillName, ...target });
    }
  }
  if (conflicts.length) return { ok: false, error: { kind: 'conflicts', message: 'Some skills already exist in the selected scope', conflicts } };
  void removeStaleCatalogFolders();
  const tempDir = await mkdtemp(join(os.tmpdir(), 'openchamber-skills-install-'));
  const cloneUrl = identity?.transport === 'ssh' ? repo.cloneUrlSsh : repo.cloneUrlHttps;
  const remote = { identity, credentialResolver };
  const git = (args: string[], timeoutMs = 15000, network = false) =>
    runGit(['-C', tempDir, ...args], { timeoutMs, ...(network ? remote : {}) });
  try {
    let failure;
    if (commit) {
      const init = await git(['init', ...(commit.length === 64 ? ['--object-format=sha256'] : [])]);
      const fetched = init.ok ? await git(['fetch', '--depth=1', '--', cloneUrl, commit], 90000, true) : init;
      if (!fetched.ok) failure = fetched;
    } else {
      const clone = await cloneRepo({ cloneUrl, tempDir, ref: repo.ref, ...remote, timeoutMs: 90000 });
      if (!clone.ok) failure = clone.error;
    }
    if (failure) {
      const message = `${failure.stderr}\n${failure.message || ''}`.trim();
      return { ok: false, error: looksLikeAuthError(message)
        ? { kind: 'authRequired', message: 'Authentication required to access this repository' }
        : { kind: 'networkError', message: message || 'Failed to clone repository' } };
    }
    const patterns = eligible.some(dir => /^[!\s]|\s$|[*?[\]]/.test(dir));
    await git(['sparse-checkout', 'init', patterns ? '--no-cone' : '--cone']);
    const sparse = await git(['sparse-checkout', 'set', ...(patterns ? eligible.map(sparseFolderPattern) : eligible)], 30000);
    if (!sparse.ok) return failed(sparse.stderr || sparse.message || 'Failed to configure sparse checkout');
    const checkout = await git(['checkout', '--force', commit ?? 'HEAD'], 60000, true);
    const revision = await git(['rev-parse', checkout.ok ? 'HEAD' : commit ?? 'HEAD']);
    const hash = revision.stdout.trim();
    if (!revision.ok || !validCommit(hash) || (commit !== undefined && hash !== commit)) return failed('Could not verify the skill commit');
    const folders = selected.map(plan => plan.skillDir);
    const refused = checkout.ok ? await skillDirRefusals(runGit, tempDir, folders)
      : await retrySkillCheckouts((args, opts) => runGit(args, { ...opts, ...remote }), tempDir, hash, folders, eligible);
    const installed: InstalledSkill[] = [];
    const skipped: SkippedSkill[] = [];
    for (const { skillDir, skillName } of plans) {
      const refusal = refused.get(skillDir);
      if (!validName(skillName)) skipped.push({ skillName, reason: 'Invalid skill name (directory basename)' });
      else if (repeated.has(skillName) || (!checkout.ok && refusal)) {
        skipped.push({ skillName, reason: refusal ?? 'Multiple selected folders have this skill name' });
      } else {
        const checked = await selectedSkillDir(tempDir, skillDir);
        if ('reason' in checked) skipped.push({ skillName, reason: checked.reason });
        else if (refusal) skipped.push({ skillName, reason: refusal });
        else await publish(root, checked.dir, { skillName, skillDir, ...target, commit: hash }, options, installed, skipped);
      }
    }
    return { ok: true, installed, skipped };
  } finally {
    await removeDirectory(tempDir);
  }
}
