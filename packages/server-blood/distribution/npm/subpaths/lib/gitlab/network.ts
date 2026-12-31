import { classify } from '../../forge-fetch.js';
import type { GitLabFailureKind } from '../../../contracts/lib/gitlab/network.js';
export type { GitLabFailureKind };
export class GitLabRequestError extends Error {
  constructor(public kind: GitLabFailureKind, cause: unknown, public status: number | null = null) {
    super(cause === undefined ? undefined : `${cause}`);
  }
}
export function classifyGitLabFailure(cause: unknown) {
  return cause instanceof GitLabRequestError ? cause.kind : classify(cause, true);
}
export async function fetchWithTimeout(fetchImpl: typeof fetch, url: string, init: RequestInit = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return await fetchImpl(url, { ...init, redirect: 'error', signal: controller.signal }); }
  finally { clearTimeout(timer); }
}
