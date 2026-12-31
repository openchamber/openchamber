import type { Octokit } from '@octokit/rest';
import type { DiscoveryRepository } from './contracts.js';
export declare const readAssignablePeople: (octokit: Octokit, repo: DiscoveryRepository, everyPage: boolean) => Promise<({
    id: any;
    login: any;
    avatarUrl: any;
} | {
    avatarUrl?: undefined;
    id: any;
    login: any;
})[]>;
