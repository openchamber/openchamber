import { randomBytes } from 'node:crypto';
import {
  SOURCE_CONTROL_OUTBOUND_RESPONSE_HEADERS, SOURCE_CONTROL_OUTBOUND_RESPONSE_HEADER_PREFIX,
  SOURCE_CONTROL_OUTBOUND_RESPONSE_MAX, SOURCE_CONTROL_OUTBOUND_TIMEOUT_MS,
} from '@openchamber/sdk';
import { sourceControlProviderSchemasV1 } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { joinGuestRequestUrl } from '../../guest-request-url.js';
import { readBoundedResponseText } from '../guests/response-body.js';
import { isProviderUsername } from './provider-id.js';
import type { OutboundAttempt, OutboundGrantInput } from '../../../contracts/lib/source-control/outbound-handles.js';
export type * from '../../../contracts/lib/source-control/outbound-handles.js';
type Create = typeof import('../../../contracts/lib/source-control/outbound-handles.js').createOutboundHandles;
type Api = ReturnType<Create>;
type Grants = Map<string, OutboundGrantInput & { outbound: OutboundAttempt[] }>;
type Refusal = ReturnType<Api['refusal']>;
type ResponseBody = Awaited<ReturnType<Api['serve']>>;
type Pending = { record: OutboundAttempt; url: URL; init: RequestInit; timeout: number };
const hooks = {
  schema: sourceControlProviderSchemasV1.outboundRequest, join: joinGuestRequestUrl,
  max: SOURCE_CONTROL_OUTBOUND_RESPONSE_MAX, timeout: SOURCE_CONTROL_OUTBOUND_TIMEOUT_MS,
  headers: SOURCE_CONTROL_OUTBOUND_RESPONSE_HEADERS, prefix: SOURCE_CONTROL_OUTBOUND_RESPONSE_HEADER_PREFIX,
};
const grant = binding<(input: OutboundGrantInput, valid: typeof isProviderUsername) =>
  OutboundGrantInput & { outbound: OutboundAttempt[] }>('forges.outboundGrant');
const revoke = binding<(grants: Grants, id: string) => void>('forges.revoke');
const refusal = binding<(grants: Grants, bearer: string, now: () => number) => Refusal>('forges.refusal');
const prepare = binding<(grants: Grants, bearer: string, now: () => number, body: Parameters<Api['serve']>[0]['body'], services: typeof hooks) =>
  Pending | NonNullable<Refusal>>('forges.outbound');
const answer = binding<(response: Response | null, text: Awaited<ReturnType<typeof readBoundedResponseText>> | null,
  services: typeof hooks) => ResponseBody>('forges.answer');
const defaultFetch: typeof fetch = (input, init) => fetch(input, init);
export const createOutboundHandles: Create = ({ fetch: send = defaultFetch, now = Date.now } = {}) => {
  const grants: Grants = new Map();
  return Object.freeze<Api>({
    mint(input) {
      const current = grant(input, isProviderUsername);
      const handle = randomBytes(32).toString('base64url');
      grants.set(handle, current);
      return Object.freeze({ handle, outbound: current.outbound, revoke: () => { grants.delete(handle); } });
    },
    revokeGuest: id => revoke(grants, id),
    refusal: bearer => refusal(grants, bearer, now),
    async serve({ bearer, body }) {
      const pending = prepare(grants, bearer, now, body, hooks);
      if ('status' in pending) return pending;
      const { record, url, init, timeout } = pending;
      let response;
      try { response = await send(url, { ...init, signal: AbortSignal.timeout(timeout) }); }
      catch {
        record.status = 0;
        return answer(null, null, hooks);
      }
      record.status = response.status;
      const text = await readBoundedResponseText(response, hooks.max).catch(() => null);
      return answer(response, text, hooks);
    },
  });
};
