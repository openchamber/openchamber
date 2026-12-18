import { OpenCode } from '@opencode/client';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { assertOpenCodeApiResponse } from '../opencode/prompt-response.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type { SessionClient } from './opencode-client-contract.js';

export type DirectoryTrustCheck = (directory: string) => boolean | Promise<boolean>;

const createOpenCodeTrustError = (directory: string) => new OpenChamberControlError(
  `OpenCode is paused for ${directory}: its configuration runs plugins or commands the user has not trusted. Ask the user to open the folder in OpenChamber and trust it.`,
  403,
  { code: 'opencode_trust_required', directory },
);

export const assertOpenCodeDirectoryTrusted = async (
  directory: string | null | undefined,
  isOpenCodeDirectoryTrusted: DirectoryTrustCheck | null | undefined,
) => {
  if (directory && isOpenCodeDirectoryTrusted && !(await isOpenCodeDirectoryTrusted(directory))) {
    throw createOpenCodeTrustError(directory);
  }
};

const buildDirectoryHeaders = (directory: string | undefined) => {
  const headers: Record<string, string> = {};
  if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
  return headers;
};

export interface OpenCodeClientOptions {
  baseUrl: string;
  headers?: Parameters<typeof OpenCode.make>[0]['headers'];
  directory?: string | undefined;
  beforeRequest?: (pathname: string, method: string) => void;
}

export function createOpenCodeClient(options: OpenCodeClientOptions): SessionClient;
export function createOpenCodeClient({ baseUrl, headers, directory, beforeRequest }: OpenCodeClientOptions) {
  return OpenCode.make({
    baseUrl,
    headers: { ...headers, ...buildDirectoryHeaders(directory) },
    fetch: async (...args) => {
      if (beforeRequest) {
        const [input, init] = args;
        const url = new URL(input instanceof Request ? input.url : input);
        beforeRequest(url.pathname, init?.method ?? (input instanceof Request ? input.method : 'GET'));
      }
      const response = await globalThis.fetch(...args);
      if (response.status === 403) {
        const body: unknown = await response.clone().json().catch(() => null);
        const untrustedDirectory = isRecord(body) && body.code === 'opencode_trust_required'
          ? asNonEmptyString(body.directory)
          : null;
        if (untrustedDirectory) {
          throw createOpenCodeTrustError(untrustedDirectory);
        }
      }
      assertOpenCodeApiResponse(response);
      return response;
    },
  });
}
