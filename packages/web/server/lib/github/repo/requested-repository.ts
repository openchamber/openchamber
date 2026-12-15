import { isNetworkRepository, sameRepositoryName } from '../mappers.js';
import type { DiscoveryRepository } from '../contracts.js';
import type { GitHubRepository } from './index.js';
import type { NetworkRepository } from './fork-detection.js';

export const selectRequestedRepository = (
  repo: GitHubRepository,
  network: NetworkRepository[] | null,
  requestedRepo: DiscoveryRepository | null,
): DiscoveryRepository | null => {
  const origin = Array.isArray(network) ? network.find((entry) => entry.source === 'origin') ?? null : null;
  const canonical = origin ?? repo;
  if (!requestedRepo) return canonical;
  if (isNetworkRepository(canonical, requestedRepo)) {
    return sameRepositoryName(canonical, requestedRepo) ? requestedRepo : canonical;
  }
  return Array.isArray(network) && network.some((entry) => isNetworkRepository(entry, requestedRepo))
    ? requestedRepo
    : null;
};
