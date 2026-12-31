import { OpenCode } from '@opencode/client';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { assertOpenCodeApiResponse } from '../opencode/prompt-response.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/opencode-client.js';
export type * from '../../../contracts/lib/openchamber-sessions/opencode-client.js';

function untrusted(directory: string) {
  return new OpenChamberControlError(
    `OpenCode is paused for ${directory}: its configuration runs plugins or commands the user has not trusted. Ask the user to open the folder in OpenChamber and trust it.`,
    403, { code: 'opencode_trust_required', directory },
  );
}
export const assertOpenCodeDirectoryTrusted: typeof API.assertOpenCodeDirectoryTrusted = async (directory, check) => {
  if (directory && check && !await check(directory)) throw untrusted(directory);
};
export const createOpenCodeClient: typeof API.createOpenCodeClient = ({ baseUrl, headers, directory, beforeRequest }) => {
  const extra: Record<string, string> = {};
  if (directory) extra['x-opencode-directory'] = encodeURIComponent(directory);
  return OpenCode.make({
    baseUrl, headers: { ...headers, ...extra },
    async fetch(...args) {
      const [input, init] = args;
      if (beforeRequest) {
        const url = new URL(input instanceof Request ? input.url : input);
        beforeRequest(url.pathname, init?.method ?? (input instanceof Request ? input.method : 'GET'));
      }
      const response = await globalThis.fetch(...args);
      if (response.status === 403) {
        const body: unknown = await response.clone().json().catch(() => null);
        if (isRecord(body) && body.code === 'opencode_trust_required') {
          const target = asNonEmptyString(body.directory);
          if (target) throw untrusted(target);
        }
      }
      assertOpenCodeApiResponse(response);
      return response;
    },
  });
};
