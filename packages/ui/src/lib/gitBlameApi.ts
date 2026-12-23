import { z } from 'zod';

import { runtimeFetch } from './runtime-fetch';

const gitBlameCommitSchema = z.object({
  hash: z.string(),
  author: z.string(),
  authorTime: z.number(),
  summary: z.string(),
});

const gitBlameSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('blame'), commits: z.array(gitBlameCommitSchema), lines: z.array(z.number().int()), text: z.string() }),
  z.object({ kind: z.literal('untracked') }),
  z.object({ kind: z.literal('too-large') }),
  z.object({ kind: z.literal('converted') }),
]);

export type GitBlameCommit = z.infer<typeof gitBlameCommitSchema>;
export type GitBlameResult = z.infer<typeof gitBlameSchema>;

export async function getGitBlame(directory: string, path: string): Promise<GitBlameResult> {
  const response = await runtimeFetch('/api/git/blame', { query: { directory, path }, cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Failed to get git blame: ${response.statusText}`);
  }
  return gitBlameSchema.parse(await response.json());
}
