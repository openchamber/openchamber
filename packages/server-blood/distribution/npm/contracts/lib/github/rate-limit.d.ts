import type { GitHubEnvelope } from './contracts.js';
export declare const hostFromError: (error: GitHubEnvelope['data']) => string;
export declare const isGitHubRateLimitError: (error: GitHubEnvelope['data']) => boolean;
export declare const noteGitHubRateLimit: (error: GitHubEnvelope['data'], host?: string | null) => void;
export declare const noteIfGitHubRateLimit: (error: GitHubEnvelope['data'], host?: string | null) => boolean;
export declare const isGitHubRateLimited: (host?: string | null) => boolean;
