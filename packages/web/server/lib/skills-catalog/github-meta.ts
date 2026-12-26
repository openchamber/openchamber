import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import { createDiskBackedEntries } from './disk-cache.js';

interface GitHubRepoMeta {
  stars: number | null;
  repoUpdatedAt: string | null;
}

const isGitHubPayload = (value: unknown): value is { stargazers_count?: unknown; pushed_at?: unknown } =>
  value !== null && typeof value === 'object';

const isFiniteStars = (value: unknown): value is number => Number.isFinite(value);

const isPushedAt = (value: unknown): value is string => typeof value === 'string';

const GITHUB_API_BASE = 'https://api.github.com';
const CACHE_TTL_MS = 3 * 60 * 60 * 1000;
const FAILURE_CACHE_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 1500;
const DISK_CACHE_FILE = 'skills-github-meta.json';

const { entries: metaCache, load: loadDiskEntries, scheduleWrite: scheduleDiskWrite, ignoreDisk } = createDiskBackedEntries(DISK_CACHE_FILE);
const inFlight = new Map<string, Promise<GitHubRepoMeta | null>>();

const parseMeta = (payload: { stargazers_count?: unknown; pushed_at?: unknown }): GitHubRepoMeta => {
  const pushedAt = payload.pushed_at;
  return {
    stars: isFiniteStars(payload.stargazers_count) ? payload.stargazers_count : null,
    repoUpdatedAt: isPushedAt(pushedAt) && pushedAt ? pushedAt : null,
  };
};

const fetchRepoMeta = async (normalizedRepo: string) => {
  loadDiskEntries();
  const cached = metaCache.get(normalizedRepo);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  const existing = inFlight.get(normalizedRepo);
  if (existing) {
    return existing;
  }

  const run = (async () => {
    try {
      const response = await fetchWithOutboundProxy(`${GITHUB_API_BASE}/repos/${normalizedRepo}`, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        metaCache.set(normalizedRepo, {
          expiresAt: Date.now() + FAILURE_CACHE_TTL_MS,
          value: { stars: null, repoUpdatedAt: null },
        });
        scheduleDiskWrite();
        return null;
      }

      const payload: unknown = await response.json();
      const value = isGitHubPayload(payload) ? parseMeta(payload) : null;
      if (value) {
        metaCache.set(normalizedRepo, { expiresAt: Date.now() + CACHE_TTL_MS, value });
        scheduleDiskWrite();
      }
      return value;
    } catch {
      metaCache.set(normalizedRepo, {
        expiresAt: Date.now() + FAILURE_CACHE_TTL_MS,
        value: { stars: null, repoUpdatedAt: null },
      });
      scheduleDiskWrite();
      return null;
    } finally {
      inFlight.delete(normalizedRepo);
    }
  })();

  inFlight.set(normalizedRepo, run);
  return run;
};

export async function fetchGitHubRepoMetas(normalizedRepos: Array<string | null | undefined>) {
  const unique = [...new Set(normalizedRepos.filter((repo): repo is string => Boolean(repo)))];
  const entries = await Promise.all(unique.map(async (repo): Promise<[string, object | null]> => [repo, await fetchRepoMeta(repo)]));
  return Object.fromEntries(entries);
}

export function clearGitHubMetaCache() {
  metaCache.clear();
  inFlight.clear();
  ignoreDisk();
}
