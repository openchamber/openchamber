import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { z } from 'zod';
import { isGitRef, parseGitInstallUrl, runGit } from './clone.js';
import { hasErrorCode } from './input-guards.js';
import type * as API from '../../../contracts/lib/guests/sync-source.js';

const portable = (url: string) => !/[\s?#\0]/.test(url) && parseGitInstallUrl(url)?.url === url;
export const extensionDigest: typeof API.extensionDigest = bytes => createHash('sha256').update(bytes).digest('hex');
export const extensionDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const gitCommitSchema = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
export const extensionSourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('git'), url: z.string().max(2048).refine(portable), ref: z.string().refine(isGitRef).nullable(), commit: gitCommitSchema }),
  z.object({ type: z.literal('zip'), digest: extensionDigestSchema, archive: z.base64() }),
]);
export type ExtensionSource = z.infer<typeof extensionSourceSchema>;
export const extensionSourceId = (source: ExtensionSource) => source.type === 'git'
  ? `git_${extensionDigest(JSON.stringify([source.url, source.ref]))}` : `zip_${source.digest}`;
export const gitExtensionSource: typeof API.gitExtensionSource = async (root, url, ref, gitBinary) => {
  if (!portable(url)) return null;
  try {
    if (!(await lstat(join(root, '.git'))).isDirectory()) return null;
  } catch (error) {
    if (hasErrorCode(error) && error.code === 'ENOENT') return null;
    throw error;
  }
  const head = await runGit(['-C', root, 'rev-parse', '--verify', 'HEAD'], { gitBinary, capture: true });
  if (!head.ok) return null;
  const result = extensionSourceSchema.safeParse({ type: 'git', url, ref: ref ?? null, commit: head.stdout.trim() });
  return result.success ? result.data : null;
};
export const guestPackageDigest: typeof API.guestPackageDigest = async root => {
  const tree = createHash('sha256');
  async function visit(dir: string): Promise<boolean> {
    const items = await readdir(join(root, dir), { withFileTypes: true });
    items.sort((a, b) => a.name === b.name ? 0 : a.name < b.name ? -1 : 1);
    for (const item of items) {
      if (!dir && item.name === '.git') continue;
      const path = join(dir, item.name);
      if (item.isDirectory()) {
        if (!await visit(path)) return false;
      } else {
        if (!item.isFile()) return false;
        const digest = createHash('sha256');
        for await (const bytes of createReadStream(join(root, path))) digest.update(bytes);
        tree.update(JSON.stringify([path.replaceAll(sep, '/'), digest.digest('hex')]));
      }
    }
    return true;
  }
  return await visit('') ? tree.digest('hex') : null;
};
