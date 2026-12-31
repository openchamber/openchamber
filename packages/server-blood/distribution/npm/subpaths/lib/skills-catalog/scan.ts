import { mkdtemp, readFile, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import yaml from 'yaml';
import { binding } from '../../native.js';
import { literalPathspec } from '../git/directory-entry.js';
import { assertGitAvailable, cloneRepo, looksLikeAuthError, runGit } from './git.js';
import { parseSkillRepoSource } from './source.js';
import { isInstallableSkillDir, listedEntries, skillDirRefusals, sparseFolderPattern } from './skill-dirs.js';
import { removeDirectory, removeStaleCatalogFolders } from './remove-directory.js';
import type { SkillsCatalogItem, SkillsScanOptions, SkillsScanResult } from '../../../contracts/lib/skills-catalog/scan.js';

type ScanDetails = ReturnType<typeof frontmatter> & {
  repoSource: string; repoSubpath: string | undefined; skillDir: string; skillName: string;
  missing: boolean; refusal: string | undefined;
};
const item = binding<(details: ScanDetails) => SkillsCatalogItem>('catalog.scanItem');

function frontmatter(text: string | null) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text ?? '');
  if (!header) return { issue: 'delimiter' };
  try {
    const fields: unknown = yaml.parse(header[1] ?? '');
    return { fields };
  } catch {
    return { issue: 'yaml' };
  }
}

export async function scanSkillsRepository({
  source = '', subpath, defaultSubpath, identity, credentialResolver,
}: SkillsScanOptions = {}): Promise<SkillsScanResult> {
  const available = await assertGitAvailable();
  if (!available.ok) return available;
  const repo = parseSkillRepoSource(source, { subpath });
  if (!repo.ok) return repo;
  const repoSubpath = repo.effectiveSubpath || defaultSubpath || undefined;
  const remote = { identity, credentialResolver };
  const cloneUrl = identity?.transport === 'ssh' ? repo.cloneUrlSsh : repo.cloneUrlHttps;
  void removeStaleCatalogFolders();
  const tempDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'openchamber-skills-scan-')));
  const git = (args: string[], timeoutMs: number, network = false, maxBuffer?: number) =>
    runGit(['-C', tempDir, ...args], { timeoutMs, maxBuffer, ...(network ? remote : {}) });
  try {
    const clone = await cloneRepo({ cloneUrl, tempDir, ref: repo.ref, timeoutMs: 60000, ...remote });
    if (!clone.ok) {
      const message = `${clone.error.stderr}\n${clone.error.message || ''}`.trim();
      return { ok: false, error: looksLikeAuthError(message)
        ? { kind: 'authRequired', message: 'Authentication required to access this repository' }
        : { kind: 'networkError', message: message || 'Failed to clone repository' } };
    }
    const folder = path.posix.normalize((repoSubpath ?? '').split(path.sep).join('/')).replace(/\/+$/, '').replace(/^\.$/, '');
    const prefix = folder ? sparseFolderPattern(folder) : '';
    let listing: string | undefined;
    if (!/[\r\n]/.test(folder)
        && (await git(['sparse-checkout', 'init', '--no-cone'], 15000)).ok
        && (await git(['sparse-checkout', 'set', `${prefix}SKILL.md`, `${prefix}**/SKILL.md`], 30000)).ok
        && (await git(['checkout', '--force', 'HEAD'], 60000, true)).ok) {
      const index = await git(['ls-files', '-s', '-z', '--', ':(glob)**/SKILL.md'], 15000);
      if (index.ok) listing = index.stdout;
    }
    let tree: { listing: string; subpath: string } | undefined;
    if (listing === undefined) {
      const filter = folder ? ['--', literalPathspec(folder)] : [];
      const result = await git(['ls-tree', '-r', '-z', 'HEAD', ...filter], 30000, false, 64 * 1024 * 1024);
      if (!result.ok) return { ok: true, items: [] };
      listing = result.stdout;
      tree = { listing, subpath: folder };
    }
    const regular = new Set<string>();
    const folders = new Set<string>();
    for (const entry of listedEntries(listing)) {
      if (!entry.path.endsWith('/SKILL.md') || (folder && !entry.path.startsWith(`${folder}/`))) continue;
      if (path.sep !== '/' && entry.path.includes('\\')) continue;
      if (entry.mode === '100644' || entry.mode === '100755') regular.add(entry.path);
      folders.add(path.posix.dirname(entry.path));
    }
    const eligible = [...folders].filter(dir => isInstallableSkillDir(dir));
    const reasons = await skillDirRefusals(runGit, tempDir, eligible, tree);
    const items: SkillsCatalogItem[] = [];
    const pending = folders.values();
    async function worker() {
      for (const skillDir of pending) {
        const relative = path.posix.join(skillDir, 'SKILL.md');
        const file = path.join(tempDir, relative);
        let text: string | null = null;
        if (regular.has(relative)) {
          if (!tree && isInstallableSkillDir(skillDir, path.sep === '\\') && await realpath(file).catch(() => null) === file) {
            text = await readFile(file, 'utf8').catch(() => null);
          }
          if (text === null) {
            const blob = await git(['show', `HEAD:${relative}`], 15000, true);
            if (blob.ok) text = blob.stdout;
          }
        }
        items.push(item({
          repoSource: source, repoSubpath, skillDir, skillName: path.posix.basename(skillDir),
          missing: text === null, ...frontmatter(text),
          refusal: isInstallableSkillDir(skillDir) ? reasons.get(skillDir) : 'Invalid skill repository path',
        }));
      }
    }
    await Promise.all(Array.from({ length: Math.min(folders.size, 10) }, worker));
    items.sort((a, b) => a.skillName.localeCompare(b.skillName));
    return { ok: true, items };
  } finally {
    await removeDirectory(tempDir);
  }
}
