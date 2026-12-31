import { binding } from '../../native.js';
import { gitHubInstanceOfApiHost } from './api-host.js';

type Contract = typeof import('../../../contracts/lib/github/rate-limit.js');
const limits = new Map<string, number>();
type RateCall<T> = T extends (...args: infer Args) => infer Result ? (
  limits: Map<string, number>, normalize: typeof gitHubInstanceOfApiHost, ...args: Args
) => Result : never;

export const hostFromError = binding<RateCall<Contract['hostFromError']>>('github.errorHost').bind(null, limits, gitHubInstanceOfApiHost);
export const isGitHubRateLimitError = binding<Contract['isGitHubRateLimitError']>('github.rateError');
export const noteGitHubRateLimit = binding<RateCall<Contract['noteGitHubRateLimit']>>('github.noteRate').bind(null, limits, gitHubInstanceOfApiHost);
export const noteIfGitHubRateLimit = binding<RateCall<Contract['noteIfGitHubRateLimit']>>('github.noteIfRate').bind(null, limits, gitHubInstanceOfApiHost);
export const isGitHubRateLimited = binding<RateCall<Contract['isGitHubRateLimited']>>('github.limited').bind(null, limits, gitHubInstanceOfApiHost);
