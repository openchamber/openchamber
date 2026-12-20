import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import { isGitRef, parseGitInstallUrl, runGit } from './clone.js';

export const extensionDigest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
export const extensionDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const gitCommitSchema = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);

const isPortableGitUrl = (url: string) => !/[\s?#\0]/.test(url) && parseGitInstallUrl(url)?.url === url;

export const extensionSourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('git'), url: z.string().max(2048).refine(isPortableGitUrl), ref: z.string().refine(isGitRef).nullable(), commit: gitCommitSchema }),
  z.object({ type: z.literal('zip'), digest: extensionDigestSchema, archive: z.base64() }),
]);
export type ExtensionSource = z.infer<typeof extensionSourceSchema>;

export const extensionSourceId = (source: ExtensionSource) => source.type === 'zip'
  ? `zip_${source.digest}`
  : `git_${extensionDigest(JSON.stringify([source.url, source.ref]))}`;

export const gitExtensionSource = async (root: string, url: string, ref: string | undefined, gitBinary: string | undefined) => {
  if (!isPortableGitUrl(url)) return null;
  const checkout = await fs.lstat(path.join(root, '.git')).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!checkout?.isDirectory()) return null;
  const head = await runGit(['-C', root, 'rev-parse', '--verify', 'HEAD'], { gitBinary, capture: true });
  const parsed = extensionSourceSchema.safeParse({ type: 'git', url, ref: ref ?? null, commit: head.ok ? head.stdout.trim() : null });
  return parsed.success ? parsed.data : null;
};

export const guestPackageDigest = async (root: string): Promise<string | null> => {
  const digest = createHash('sha256');
  const walk = async (relative: string): Promise<boolean> => {
    const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      if (!relative && entry.name === '.git') continue;
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        if (!await walk(child)) return false;
        continue;
      }
      if (!entry.isFile()) return false;
      const file = createHash('sha256');
      for await (const chunk of createReadStream(path.join(root, child))) file.update(chunk);
      digest.update(JSON.stringify([child.split(path.sep).join('/'), file.digest('hex')]));
    }
    return true;
  };
  return await walk('') ? digest.digest('hex') : null;
};
