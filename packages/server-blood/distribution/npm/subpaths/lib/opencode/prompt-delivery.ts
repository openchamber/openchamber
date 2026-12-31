import type { ServerResponse } from 'node:http';
import type { Socket } from 'node:net';

interface PromptRequest {
  method: string;
  originalUrl: string;
}

export function markHeldPrompt<T extends ServerResponse>(request: PromptRequest, response: T): T {
  if (request.method === 'POST' && /^\/api\/session\/[^/?]+\/prompt(?:\?|$)/.test(request.originalUrl)
    && 'setHeader' in response && !response.headersSent) {
    response.setHeader('x-openchamber-error', 'opencode-unreachable');
  }
  return response;
}

export function markRefusedPrompt(request: PromptRequest, target: ServerResponse | Socket, failure?: string) {
  if ((failure === 'dns_failed' || failure === 'connection_refused') && 'setHeader' in target) {
    markHeldPrompt(request, target);
  }
  return target;
}
