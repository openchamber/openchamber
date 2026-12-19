import fs from 'fs';
import os from 'os';
import path from 'path';
import yaml from 'yaml';

import { assertGitAvailable, looksLikeAuthError, runGit } from './git.js';
import { literalPathspec } from '../git/directory-entry.js';
import { parseSkillRepoSource } from './source.js';
import { isInstallableSkillDir, listedEntries, skillDirRefusals, sparseFolderPattern } from './skill-dirs.js';
import { removeDirectory, removeStaleCatalogFolders } from './remove-directory.js';
import type { CatalogGitOptions, GitResult } from './git.js';
import type { JsonValue } from '../shared/json-values.js';

interface CatalogCloneOptions extends Pick<CatalogGitOptions, 'identity' | 'credentialResolver'> {
  cloneUrl: string;
  tempDir: string;
  ref?: string | null;
}

type CatalogCloneResult = { ok: true } | { ok: false; error: GitResult };

export interface SkillsScanOptions extends Pick<CatalogGitOptions, 'identity' | 'credentialResolver'> {
  source?: string | undefined;
  subpath?: JsonValue | undefined;
  defaultSubpath?: string | undefined;
}

export interface SkillsCatalogItem {
  repoSource: string;
  repoSubpath: string | undefined;
  skillDir: string;
  skillName: string;
  frontmatterName: string | undefined;
  description: string | undefined;
  installable: boolean;
  warnings: string[] | undefined;
}

export type SkillsScanResult = {
  ok: true;
  normalizedRepo: string;
  effectiveSubpath: string | null;
  items: SkillsCatalogItem[];
} | {
  ok: false;
  error: { kind: 'gitUnavailable' | 'invalidSource' | 'authRequired' | 'networkError'; message: string };
};

const hasDescription = (value: unknown): value is { description: string } =>
  value !== null && typeof value === 'object' && 'description' in value && typeof value.description === 'string';

const hasName = (value: unknown): value is { name: string } =>
  value !== null && typeof value === 'object' && 'name' in value && typeof value.name === 'string';

const SKILL_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/;

function validateSkillName(skillName: string) {
  if (skillName.length < 1 || skillName.length > 64) return false;
  return SKILL_NAME_PATTERN.test(skillName);
}

function parseSkillMd(content: string) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    return {
      ok: true,
      frontmatter: {},
      warnings: ['Invalid SKILL.md: missing YAML frontmatter delimiter'],
    };
  }

  try {
    const frontmatter: unknown = yaml.parse(match[1] ?? '') || {};
    return { ok: true, frontmatter, warnings: [] };
  } catch {
    return {
      ok: true,
      frontmatter: {},
      warnings: ['Invalid SKILL.md: failed to parse YAML frontmatter'],
    };
  }
}

async function cloneRepo({ cloneUrl, identity, credentialResolver, tempDir, ref = null }: CatalogCloneOptions): Promise<CatalogCloneResult> {
  const branch = ref ? ['--branch', ref] : [];
  const preferred = ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', ...branch, cloneUrl, tempDir];
  const fallback = ['clone', '--depth', '1', '--no-checkout', ...branch, cloneUrl, tempDir];

  const options = { identity, credentialResolver, timeoutMs: 60_000 };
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

export async function scanSkillsRepository({
  source = '',
  subpath,
  defaultSubpath,
  identity,
  credentialResolver,
}: SkillsScanOptions = {}): Promise<SkillsScanResult> {
  const gitCheck = await assertGitAvailable();
  if (!gitCheck.ok) {
    return { ok: false, error: gitCheck.error };
  }

  const parsed = parseSkillRepoSource(source, { subpath });
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  const effectiveSubpath = parsed.effectiveSubpath || defaultSubpath || null;
  const cloneUrl = identity?.transport === 'ssh' ? parsed.cloneUrlSsh : parsed.cloneUrlHttps;
  const remoteGitOptions = { identity, credentialResolver };

  void removeStaleCatalogFolders();
  const tempBase = await fs.promises.realpath(await fs.promises.mkdtemp(path.join(os.tmpdir(), 'openchamber-skills-scan-')));

  try {
    const cloned = await cloneRepo({ cloneUrl, identity, credentialResolver, tempDir: tempBase, ref: parsed.ref });
    if (!cloned.ok) {
      const msg = `${cloned.error?.stderr || ''}\n${cloned.error?.message || ''}`.trim();
      if (looksLikeAuthError(msg)) {
        return { ok: false, error: { kind: 'authRequired', message: 'Authentication required to access this repository' } };
      }
      return { ok: false, error: { kind: 'networkError', message: msg || 'Failed to clone repository' } };
    }

    const toFsPath = (posixPath: string) => path.join(tempBase, ...String(posixPath || '').split('/').filter(Boolean));

    const subpath = effectiveSubpath ? path.posix.normalize(effectiveSubpath.split(path.sep).join('/')).replace(/\/+$/, '').replace(/^\.$/, '') : '';
    const patterns = subpath
      ? [`${sparseFolderPattern(subpath)}SKILL.md`, `${sparseFolderPattern(subpath)}**/SKILL.md`]
      : ['SKILL.md', '**/SKILL.md'];

    const skillMdEntries = (listing: string) => listedEntries(listing)
      .filter((entry) => (entry.path.endsWith('/SKILL.md') || entry.path === 'SKILL.md') && (!subpath || `${entry.path}/`.startsWith(`${subpath}/`)));
    let skillMds: ReturnType<typeof skillMdEntries> | null = null;

    const sparseInit = /[\r\n]/.test(subpath)
      ? null
      : await runGit(['-C', tempBase, 'sparse-checkout', 'init', '--no-cone'], { timeoutMs: 15_000 });
    if (sparseInit?.ok) {
      const sparseSet = await runGit(['-C', tempBase, 'sparse-checkout', 'set', ...patterns], { timeoutMs: 30_000 });
      if (sparseSet.ok) {
        const checkout = await runGit(['-C', tempBase, 'checkout', '--force', 'HEAD'], { ...remoteGitOptions, timeoutMs: 60_000 });
        if (checkout.ok) {
          const lsFiles = await runGit(['-C', tempBase, 'ls-files', '-s', '-z', '--', ':(glob)**/SKILL.md'], { timeoutMs: 15_000 });
          if (lsFiles.ok) {
            skillMds = skillMdEntries(lsFiles.stdout);
          }
        }
      }
    }

    const checkedOut = Array.isArray(skillMds);
    let tree: { listing: string; subpath: string } | undefined;
    if (!Array.isArray(skillMds)) {
      const listArgs = ['-C', tempBase, 'ls-tree', '-r', '-z', 'HEAD'];
      if (subpath) {
        listArgs.push('--', literalPathspec(subpath));
      }

      const listResult = await runGit(listArgs, { timeoutMs: 30_000, maxBuffer: 64 * 1024 * 1024 });
      if (!listResult.ok) {
        return {
          ok: true,
          normalizedRepo: parsed.normalizedRepo,
          effectiveSubpath,
          items: [],
        };
      }

      tree = { listing: listResult.stdout, subpath };
      skillMds = skillMdEntries(tree.listing);
    }

    const regularSkillMds = new Set(skillMds.filter((entry) => /^100(?:644|755)$/.test(entry.mode)).map((entry) => entry.path));
    const uniqueSkillDirs = Array.from(
      new Set(
        skillMds
          .map((entry) => entry.path)
          .filter((p) => p !== 'SKILL.md' && (path.sep === '/' || !p.includes('\\')))
          .map((p) => path.posix.dirname(p))
      )
    );
    const refusals = await skillDirRefusals(runGit, tempBase, uniqueSkillDirs.filter((dir) => isInstallableSkillDir(dir)), tree);

    const items: SkillsCatalogItem[] = [];
    const maxParallel = 10;
    let idx = 0;

    const worker = async () => {
      while (idx < uniqueSkillDirs.length) {
        const skillDir = uniqueSkillDirs[idx++];
        if (skillDir === undefined) throw new Error('Missing skill directory');
        const skillName = path.posix.basename(skillDir);
        const skillMdPath = path.posix.join(skillDir, 'SKILL.md');

        const warnings: string[] = [];
        let skillMdContent = '';

        const filePath = toFsPath(skillMdPath);
        const regular = regularSkillMds.has(skillMdPath);
        const real = regular && checkedOut && isInstallableSkillDir(skillDir, path.sep === '\\')
          ? await fs.promises.realpath(filePath).catch(() => null)
          : null;
        const onDisk = real === filePath ? await fs.promises.readFile(filePath, 'utf8').catch(() => null) : null;
        const shown = !regular || onDisk !== null ? null : await runGit(['-C', tempBase, 'show', `HEAD:${skillMdPath}`], { ...remoteGitOptions, timeoutMs: 15_000 });
        if (onDisk !== null) skillMdContent = onDisk;
        else if (shown?.ok) skillMdContent = shown.stdout;
        else warnings.push('Failed to read SKILL.md');

        const parsedMd = parseSkillMd(skillMdContent);
        warnings.push(...(parsedMd.warnings || []));

        const description = hasDescription(parsedMd.frontmatter) ? parsedMd.frontmatter.description : undefined;
        const frontmatterName = hasName(parsedMd.frontmatter) ? parsedMd.frontmatter.name : undefined;

        const validName = validateSkillName(skillName);
        if (!validName) {
          warnings.push('Skill directory name is not a valid OpenCode skill name');
        }
        const refusal = isInstallableSkillDir(skillDir) ? refusals.get(skillDir) : 'Invalid skill repository path';
        if (refusal) warnings.push(refusal);
        const installable = validName && !refusal;

        items.push({
          repoSource: source,
          repoSubpath: effectiveSubpath || undefined,
          skillDir,
          skillName,
          frontmatterName,
          description,
          installable,
          warnings: warnings.length ? warnings : undefined,
        });
      }
    };

    await Promise.all(Array.from({ length: Math.min(maxParallel, uniqueSkillDirs.length || 1) }, () => worker()));

    items.sort((a, b) => a.skillName.localeCompare(b.skillName));

    return {
      ok: true,
      normalizedRepo: parsed.normalizedRepo,
      effectiveSubpath,
      items,
    };
  } finally {
    await removeDirectory(tempBase);
  }
}
