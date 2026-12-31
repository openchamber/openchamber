import type { GitHubEnvelope } from './contracts.js';
import type { GitHubResourceModules } from './resources.js';
export declare const createHostPause: (load: () => Promise<Pick<GitHubResourceModules, 'summaries' | 'rateLimit'>>, isAnswer: (error: GitHubEnvelope['data']) => boolean, rateLimitedAnswer: () => Error) => <Result>(host: string | null | undefined, operation: () => Promise<Result>) => Promise<Result>;
