import { z } from 'zod';

import { normalizePath } from './pathNormalization';
import { runtimeFetch } from './runtime-fetch';

export class GitDirectoriesUnsupportedError extends Error {
  constructor() {
    super('Nested git repository discovery is not supported by this runtime');
    this.name = 'GitDirectoriesUnsupportedError';
  }
}

export type GitDirectoriesCompleteness = 'complete' | 'incomplete' | 'unknown';

export type GitRepositoryKind = 'repository' | 'nested' | 'submodule';

export type GitDirectoriesEntry = {
  path: string;
  kind: GitRepositoryKind;
  lastActivity: number | null;
};

export type GitDirectoriesListing = {
  repositories: string[];
  completeness: GitDirectoriesCompleteness;
  entries: ReadonlyMap<string, GitDirectoriesEntry>;
};

const listingSchema = z.object({
  repositories: z.array(z.object({
    path: z.string().nullable().optional(),
    kind: z.enum(['repository', 'nested', 'submodule']).catch('repository'),
    lastActivity: z.number().refine(Number.isFinite).nullable().catch(null),
  })),
  complete: z.boolean().optional().catch(undefined),
});

export async function listGitDirectories(root: string): Promise<GitDirectoriesListing> {
  const response = await runtimeFetch('/api/fs/git-dirs', { query: { path: root, directory: root } });
  if (response.status === 501) {
    throw new GitDirectoriesUnsupportedError();
  }
  if (!response.ok) {
    throw new Error(`Failed to list git directories: ${response.statusText}`);
  }
  const parsed = listingSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error('Unexpected git directories response');
  }
  const completeness = parsed.data.complete === true ? 'complete' : parsed.data.complete === false ? 'incomplete' : 'unknown';
  const entries = new Map<string, GitDirectoriesEntry>();
  const repositories: string[] = [];
  for (const entry of parsed.data.repositories) {
    const path = normalizePath(entry.path ?? null);
    if (path === null) continue;
    repositories.push(path);
    entries.set(path, { path, kind: entry.kind, lastActivity: entry.lastActivity });
  }
  return { repositories, completeness, entries };
}
