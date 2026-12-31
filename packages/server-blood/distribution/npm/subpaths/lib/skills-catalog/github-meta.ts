import { binding } from '../../native.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import { createDiskBackedEntries } from './disk-cache.js';

const disk = createDiskBackedEntries('skills-github-meta.json');
type Metadata = { stars: number | null; repoUpdatedAt: string | null };
const requests = new Map<string, Promise<Metadata | null>>();
const parse = binding<(payload: unknown) => Metadata | null>('catalog.meta');
const save = binding<(entries: typeof disk.entries, repo: string, value: Metadata, ttl: number | undefined, now: number) => void>('catalog.save');

async function request(repo: string) {
  try {
    const response = await fetchWithOutboundProxy(`https://api.github.com/repos/${repo}`, {
      headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(1500),
    });
    if (response.ok) {
      const meta = parse(await response.json());
      if (meta) {
        save(disk.entries, repo, meta, undefined, Date.now());
        disk.scheduleWrite();
      }
      return meta;
    }
  } catch {
  } finally {
    requests.delete(repo);
  }
  save(disk.entries, repo, { stars: null, repoUpdatedAt: null }, 300_000, Date.now());
  disk.scheduleWrite();
  return null;
}

function metadata(repo: string) {
  disk.load();
  const cached = disk.entries.get(repo);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const current = requests.get(repo);
  if (current) return current;
  const result = request(repo);
  requests.set(repo, result);
  return result;
}

export async function fetchGitHubRepoMetas(repos: Array<string | null | undefined>) {
  const unique = new Set(repos.filter((name): name is string => !!name));
  const pairs = await Promise.all(Array.from(unique, async name => [name, await metadata(name)] as const));
  return Object.fromEntries(pairs);
}

export function clearGitHubMetaCache() {
  disk.entries.clear();
  requests.clear();
  disk.ignoreDisk();
}
