import type { DiscoveryRepository } from '../contracts.js';
import type { GitHubRepository } from './index.js';
import type { NetworkRepository } from './fork-detection.js';
export declare const selectRequestedRepository: (repo: GitHubRepository, network: NetworkRepository[] | null, requestedRepo: DiscoveryRepository | null) => DiscoveryRepository | null;
