import { processFile } from '@pierre/diffs';
import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import type { SourceControlReadContext } from '@/lib/source-control/types';
import { buildTargetQuery } from '@/lib/walkthrough/api';
import type { WalkthroughSource } from '@/lib/walkthrough/types';

export type PullRequestSource = Extract<WalkthroughSource, { kind: 'pr' }>;

export const revisionSuffix = (source: PullRequestSource): string => (source.revision ? ` @${source.revision.slice(0, 7)}` : '');

export function parsePullRequestDiff(patch: string) {
  if (!patch.trim()) return [];
  if (!patch.startsWith('diff --git ')) throw new Error('Invalid pull request diff');
  return patch.split(/(?=^diff --git )/m).filter(Boolean).map((filePatch) => {
    const file = processFile(filePatch);
    if (!file) throw new Error('Invalid pull request file diff');
    return {
      path: file.name,
      previousPath: file.prevName,
      status: /^new file mode /m.test(filePatch) ? 'A'
        : /^deleted file mode /m.test(filePatch) ? 'D'
        : /^rename from /m.test(filePatch) ? 'R'
        : /^copy from /m.test(filePatch) ? 'C' : 'M',
      insertions: file.hunks.reduce((sum, hunk) => sum + hunk.additionLines, 0),
      deletions: file.hunks.reduce((sum, hunk) => sum + hunk.deletionLines, 0),
      patch: filePatch,
    };
  });
}

async function throwPullRequestError(response: Response, fallback: string): Promise<never> {
  const error = z.object({ error: z.string() }).safeParse(await response.json().catch(() => null));
  throw new Error(error.success ? error.data.error : `${fallback} (${response.status})`);
}

export async function fetchPullRequestDiff(directory: string, source: PullRequestSource, context: Readonly<SourceControlReadContext>) {
  const response = await runtimeFetch('/api/walkthrough/pr-diff', {
    query: buildTargetQuery(directory, { source, context }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) await throwPullRequestError(response, 'Failed to load pull request diff');
  if (!response.headers.get('content-type')?.includes('text/plain')) throw new Error('Pull request comparison is unavailable on this server');
  return parsePullRequestDiff(await response.text());
}

const pullRequestFileSchema = z.object({
  original: z.string(),
  modified: z.string(),
  originalBlob: z.string().nullish(),
  modifiedBlob: z.string().nullish(),
});

export function isPatchOfVersions(patch: string, versions: { originalBlob?: string | null; modifiedBlob?: string | null }): boolean {
  const index = /^index ([0-9a-f]{7,64})\.\.([0-9a-f]{7,64})(?: [0-7]+)?$/m.exec(patch);
  if (!index) return false;
  const matches = (id: string, blob: string | null | undefined) => (/^0+$/.test(id) ? blob === null : blob?.startsWith(id) === true);
  return matches(index[1], versions.originalBlob) && matches(index[2], versions.modifiedBlob);
}

export async function fetchPullRequestFile(
  directory: string,
  source: PullRequestSource,
  context: Readonly<SourceControlReadContext>,
  file: { path: string; previousPath?: string; status: string; binary?: boolean },
) {
  const response = await runtimeFetch('/api/walkthrough/pr-file', {
    query: {
      ...buildTargetQuery(directory, { source, context }),
      path: file.path,
      previousPath: file.previousPath ?? '',
      status: file.status,
      binary: file.binary ? 'true' : undefined,
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) await throwPullRequestError(response, 'Failed to load pull request file');
  const parsed = pullRequestFileSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error('Pull request file contents are unavailable on this server');
  return parsed.data;
}
