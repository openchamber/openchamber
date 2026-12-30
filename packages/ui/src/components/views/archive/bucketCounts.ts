import type { Session } from '@/lib/opencode/model';
import { normalizePath } from '@/components/session/sidebar/utils';
import { resolveGlobalSessionDirectory } from '@/stores/useGlobalSessionsStore';
import type { SessionOwnershipIndex } from '@/components/session/sidebar/sessions/sessionOwnership';

type BucketEntry = {
  key: string;
  kind: 'project' | 'space' | 'other';
};

type OwnerSources = {
  ownership: Pick<SessionOwnershipIndex, 'bySessionId'>;
  ownershipCandidates: readonly Session[];
  projects: readonly { path: string }[];
  topologyWorktrees: readonly { path: string; projectRoot: string | null }[];
};

type BucketCountInput = {
  buckets: readonly BucketEntry[];
  counts: ReadonlyMap<string, number> | null;
  spaceArchives: ReadonlyMap<string, unknown> | null | undefined;
};

const createOwnerLookup = ({ ownership, ownershipCandidates, projects, topologyWorktrees }: OwnerSources) => {
  const sessionByDirectory = new Map<string, string>();
  for (const candidate of ownershipCandidates) {
    const directory = normalizePath(resolveGlobalSessionDirectory(candidate));
    if (directory && !sessionByDirectory.has(directory)) sessionByDirectory.set(directory, candidate.id);
  }
  const projectRoots = projects
    .map((project) => normalizePath(project.path))
    .filter((root): root is string => root !== null)
    .sort((a, b) => b.length - a.length);
  const rootByWorktree = new Map<string, string>();
  for (const worktree of topologyWorktrees) {
    const directory = normalizePath(worktree.path);
    if (!directory || !worktree.projectRoot) continue;
    const known = rootByWorktree.get(directory);
    if (!known || worktree.projectRoot.length > known.length) rootByWorktree.set(directory, worktree.projectRoot);
  }
  return (directory: string): string | undefined => {
    const topologyOwner = rootByWorktree.get(directory)
      ?? projectRoots.find((root) => directory === root || directory.startsWith(root + '/'));
    if (topologyOwner) return topologyOwner;
    const sessionId = sessionByDirectory.get(directory);
    return sessionId ? ownership.bySessionId.get(sessionId)?.projectRoot : undefined;
  };
};

export function createArchiveBucketCounter(sources: OwnerSources) {
  let ownerOf: ReturnType<typeof createOwnerLookup> | null = null;
  return ({ buckets, counts, spaceArchives }: BucketCountInput): Map<string, number> | null => {
    if (!counts) return null;
    const result = new Map<string, number>();
    if (counts.size === 0 || buckets.length === 0) return result;
    ownerOf ??= createOwnerLookup(sources);
    const bucketsByKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
    const otherBucket = buckets.find((bucket) => bucket.kind === 'other');
    const add = (key: string, count: number) => result.set(key, (result.get(key) ?? 0) + count);
    for (const [directory, count] of counts) {
      const ownerRoot = ownerOf(directory);
      if (bucketsByKey.get(directory)?.kind === 'space') add(directory, count);
      if (ownerRoot && bucketsByKey.get(ownerRoot)?.kind === 'project') add(ownerRoot, count);
      if (!ownerRoot && otherBucket && !spaceArchives?.has(directory)) add(otherBucket.key, count);
    }
    return result;
  };
}
