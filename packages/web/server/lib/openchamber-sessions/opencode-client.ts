import { OpenCode } from '@opencode/client';
import { assertOpenCodeApiResponse } from '../opencode/prompt-response.js';
import type { SessionClient } from './opencode-client-contract.js';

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
      assertOpenCodeApiResponse(response);
      return response;
    },
  });
}
